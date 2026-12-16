//! Sauvegarde et restauration de la base SQLite.
//!
//! Les copies sont créées avec `VACUUM INTO` : SQLite produit un fichier
//! cohérent même lorsque l'application est en cours d'utilisation (WAL actif).
//! La restauration utilise l'API de sauvegarde en ligne de SQLite : elle
//! remplace le contenu de la base ouverte sans arrêter le serveur HTTP.
//!
//! Toutes les opérations sont réservées aux administrateurs et journalisées.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Duration;

use chrono::{DateTime, Months, SecondsFormat, TimeDelta, Utc};
use rusqlite::backup::Backup;
use rusqlite::{params, Connection};
use serde::Serialize;
use tauri::{Manager, State};

use crate::audit;
use crate::auth;
use crate::error::AppError;
use crate::models::{
    AuthUser, BackupFrequency, BackupInfo, BackupSchedule, ExportResult,
    UpdateBackupSchedulePayload,
};
use crate::AppState;

const BACKUP_DIR: &str = "backups";
const BACKUP_PREFIX: &str = "atelierpro-";
const BACKUP_SUFFIX: &str = ".db";

fn backups_dir(data_dir: &Path) -> PathBuf {
    data_dir.join(BACKUP_DIR)
}

fn ensure_backups_dir(data_dir: &Path) -> Result<PathBuf, AppError> {
    let dir = backups_dir(data_dir);
    fs::create_dir_all(&dir)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&dir, fs::Permissions::from_mode(0o700));
    }
    Ok(dir)
}

/// Valide strictement un nom de fichier de sauvegarde : pas de chemin, pas de
/// séparateur, uniquement le format produit par l'application.
pub(crate) fn validate_filename(filename: &str) -> Result<(), AppError> {
    let valid = filename.starts_with(BACKUP_PREFIX)
        && filename.ends_with(BACKUP_SUFFIX)
        && filename.len() <= 200
        && !filename.contains('/')
        && !filename.contains('\\')
        && !filename.contains('\0')
        && !filename.contains("..")
        && filename.chars().all(|character| {
            character.is_ascii_alphanumeric() || matches!(character, '.' | '-' | '_')
        });
    if !valid {
        return Err(AppError::validation("Nom de sauvegarde invalide."));
    }
    Ok(())
}

fn unique_filename() -> String {
    format!(
        "{BACKUP_PREFIX}{}{BACKUP_SUFFIX}",
        chrono::Local::now().format("%Y%m%d-%H%M%S-%3f")
    )
}

fn set_backup_permissions(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(path, fs::Permissions::from_mode(0o600));
    }
}

fn metadata_to_info(filename: String, metadata: &fs::Metadata) -> BackupInfo {
    let created_at = metadata
        .modified()
        .ok()
        .map(|time| DateTime::<Utc>::from(time).to_rfc3339())
        .unwrap_or_else(audit::now_iso);
    BackupInfo {
        filename,
        size_bytes: metadata.len(),
        created_at,
    }
}

/// Crée une copie cohérente et renvoie ses métadonnées, sans journalisation.
/// Utilisée aussi pour la copie de sécurité avant une restauration.
fn write_backup_file(conn: &Connection, data_dir: &Path) -> Result<BackupInfo, AppError> {
    let dir = ensure_backups_dir(data_dir)?;
    let filename = unique_filename();
    let path = dir.join(&filename);

    conn.execute(
        "VACUUM INTO ?1",
        params![path.to_string_lossy().to_string()],
    )?;
    set_backup_permissions(&path);

    let metadata = fs::metadata(&path)?;
    Ok(metadata_to_info(filename, &metadata))
}

pub(crate) fn create_backup(
    conn: &Connection,
    data_dir: &Path,
    user: &AuthUser,
) -> Result<BackupInfo, AppError> {
    let info = write_backup_file(conn, data_dir)?;
    audit::record(
        conn,
        Some(user.id),
        "BACKUP_DATABASE",
        None,
        format!(
            "Sauvegarde SQLite créée : « {} » ({} octets)",
            info.filename, info.size_bytes
        ),
    )?;
    Ok(info)
}

pub(crate) fn list_backups(data_dir: &Path) -> Result<Vec<BackupInfo>, AppError> {
    let dir = backups_dir(data_dir);
    if !dir.exists() {
        return Ok(Vec::new());
    }

    let mut backups = Vec::new();
    for entry in fs::read_dir(&dir)? {
        let entry = entry?;
        if !entry.file_type()?.is_file() {
            continue;
        }
        let filename = entry.file_name().to_string_lossy().to_string();
        if validate_filename(&filename).is_err() {
            continue;
        }
        let metadata = entry.metadata()?;
        backups.push(metadata_to_info(filename, &metadata));
    }

    backups.sort_by(|a, b| b.filename.cmp(&a.filename));
    Ok(backups)
}

pub(crate) fn read_backup(data_dir: &Path, filename: &str) -> Result<Vec<u8>, AppError> {
    validate_filename(filename)?;
    let path = backups_dir(data_dir).join(filename);
    if !path.is_file() {
        return Err(AppError::not_found("Sauvegarde introuvable."));
    }
    Ok(fs::read(path)?)
}

fn validate_backup_database(conn: &Connection) -> Result<(), AppError> {
    let integrity: String = conn.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
    if integrity != "ok" {
        return Err(AppError::validation(
            "La sauvegarde est corrompue : le contrôle d'intégrité SQLite a échoué.",
        ));
    }

    for table in ["users", "services", "equipements", "audit_logs"] {
        let exists: i64 = conn.query_row(
            "SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = ?1",
            params![table],
            |row| row.get(0),
        )?;
        if exists == 0 {
            return Err(AppError::validation(format!(
                "La sauvegarde ne contient pas la table « {table} »."
            )));
        }
    }

    let active_admins: i64 = conn.query_row(
        "SELECT COUNT(*) FROM users WHERE role = 'ADMIN' AND actif = 1",
        [],
        |row| row.get(0),
    )?;
    if active_admins == 0 {
        return Err(AppError::validation(
            "La sauvegarde ne contient aucun administrateur actif : restauration refusée.",
        ));
    }

    Ok(())
}

/// Remplace le contenu de la base ouverte par celui d'une sauvegarde.
/// Une copie de sécurité de l'état courant est créée au préalable.
pub(crate) fn restore_backup(
    conn: &mut Connection,
    data_dir: &Path,
    filename: &str,
    user: &AuthUser,
) -> Result<(), AppError> {
    validate_filename(filename)?;
    let path = backups_dir(data_dir).join(filename);
    if !path.is_file() {
        return Err(AppError::not_found("Sauvegarde introuvable."));
    }

    let source = Connection::open(&path)?;
    validate_backup_database(&source)?;

    // Filet de sécurité : l'état actuel reste récupérable si la restauration
    // est interrompue ou si l'administrateur souhaite revenir en arrière.
    let safety = write_backup_file(conn, data_dir)?;

    {
        let backup = Backup::new(&source, conn)?;
        backup.run_to_completion(100, Duration::from_millis(0), None)?;
    }
    drop(source);

    // Une sauvegarde peut dater d'une version antérieure du schéma.
    crate::db::migrate_schema(conn)?;
    crate::db::seed(conn)?;

    audit::record(
        conn,
        Some(user.id),
        "RESTORE_DATABASE",
        None,
        format!(
            "Restauration de la base depuis « {filename} » (sauvegarde de sécurité : « {} »)",
            safety.filename
        ),
    )?;

    Ok(())
}

pub(crate) fn delete_backup(
    conn: &Connection,
    data_dir: &Path,
    filename: &str,
    user: &AuthUser,
) -> Result<(), AppError> {
    validate_filename(filename)?;
    let path = backups_dir(data_dir).join(filename);
    if !path.is_file() {
        return Err(AppError::not_found("Sauvegarde introuvable."));
    }
    fs::remove_file(&path)?;
    audit::record(
        conn,
        Some(user.id),
        "DELETE_BACKUP",
        None,
        format!("Suppression de la sauvegarde « {filename} »"),
    )?;
    Ok(())
}

// ---------------------------------------------------------------------------
// Planification des sauvegardes automatiques
// ---------------------------------------------------------------------------

fn format_utc(value: DateTime<Utc>) -> String {
    value.to_rfc3339_opts(SecondsFormat::Secs, true)
}

fn normalized_custom_days(
    frequency: BackupFrequency,
    custom_days: Option<i64>,
) -> Result<Option<i64>, AppError> {
    if frequency != BackupFrequency::Custom {
        return Ok(None);
    }
    match custom_days {
        Some(days) if (1..=3650).contains(&days) => Ok(Some(days)),
        _ => Err(AppError::validation(
            "La période personnalisée doit être un nombre de jours compris entre 1 et 3650.",
        )),
    }
}

/// Calcule l'échéance suivante à partir de `now`. La périodicité mensuelle
/// utilise le calendrier (et non 30 jours fixes), avec repli sur le dernier
/// jour du mois lorsque le jour courant n'existe pas dans le mois suivant.
fn next_run_after(
    now: DateTime<Utc>,
    frequency: BackupFrequency,
    custom_days: Option<i64>,
) -> Result<DateTime<Utc>, AppError> {
    let next = match frequency {
        BackupFrequency::Weekly => now + TimeDelta::days(7),
        BackupFrequency::Biweekly => now + TimeDelta::days(15),
        BackupFrequency::Monthly => now.checked_add_months(Months::new(1)).ok_or_else(|| {
            AppError::validation("Impossible de calculer la prochaine échéance mensuelle.")
        })?,
        BackupFrequency::Custom => {
            let days = normalized_custom_days(frequency, custom_days)?.ok_or_else(|| {
                AppError::validation(
                    "La période personnalisée doit être un nombre de jours compris entre 1 et 3650.",
                )
            })?;
            now + TimeDelta::days(days)
        }
    };
    Ok(next)
}

fn schedule_description(
    enabled: bool,
    frequency: BackupFrequency,
    custom_days: Option<i64>,
) -> String {
    if !enabled {
        return "Sauvegarde automatique désactivée".to_string();
    }
    match frequency {
        BackupFrequency::Weekly => {
            "Sauvegarde automatique activée : chaque semaine (7 jours)".to_string()
        }
        BackupFrequency::Biweekly => {
            "Sauvegarde automatique activée : tous les 15 jours".to_string()
        }
        BackupFrequency::Monthly => "Sauvegarde automatique activée : chaque mois".to_string(),
        BackupFrequency::Custom => format!(
            "Sauvegarde automatique activée : tous les {} jours",
            custom_days.unwrap_or(1)
        ),
    }
}

pub(crate) fn get_schedule(conn: &Connection) -> Result<BackupSchedule, AppError> {
    conn.execute(
        "INSERT OR IGNORE INTO backup_schedule (id, enabled, frequency)
         VALUES (1, 0, 'WEEKLY')",
        [],
    )?;
    let row = conn.query_row(
        "SELECT enabled, frequency, custom_days, next_run_at, last_run_at,
                last_backup_filename, updated_at
         FROM backup_schedule
         WHERE id = 1",
        [],
        |row| {
            Ok((
                row.get::<_, i64>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, Option<i64>>(2)?,
                row.get::<_, Option<String>>(3)?,
                row.get::<_, Option<String>>(4)?,
                row.get::<_, Option<String>>(5)?,
                row.get::<_, Option<String>>(6)?,
            ))
        },
    )?;
    let (
        enabled,
        frequency,
        custom_days,
        next_run_at,
        last_run_at,
        last_backup_filename,
        updated_at,
    ) = row;
    let frequency = BackupFrequency::from_db(&frequency)
        .ok_or_else(|| AppError::internal("Périodicité de sauvegarde invalide."))?;
    Ok(BackupSchedule {
        enabled: enabled != 0,
        frequency,
        custom_days,
        next_run_at,
        last_run_at,
        last_backup_filename,
        updated_at,
    })
}

pub(crate) fn update_schedule(
    conn: &Connection,
    payload: &UpdateBackupSchedulePayload,
    user: &AuthUser,
) -> Result<BackupSchedule, AppError> {
    let custom_days = normalized_custom_days(payload.frequency, payload.custom_days)?;
    let existing = get_schedule(conn)?;
    let now = Utc::now();
    let next_run_at = if !payload.enabled {
        None
    } else {
        let same_configuration = existing.enabled
            && existing.frequency == payload.frequency
            && existing.custom_days == custom_days;
        let existing_next_is_valid = existing
            .next_run_at
            .as_deref()
            .and_then(|value| DateTime::parse_from_rfc3339(value).ok())
            .is_some();
        if same_configuration && existing_next_is_valid {
            // Conserver l'échéance en cours lorsque seul l'enregistrement est
            // confirmé sans changement de périodicité.
            existing.next_run_at.clone()
        } else {
            Some(format_utc(next_run_after(
                now,
                payload.frequency,
                custom_days,
            )?))
        }
    };

    conn.execute(
        "UPDATE backup_schedule
         SET enabled = ?1, frequency = ?2, custom_days = ?3, next_run_at = ?4,
             updated_at = ?5, updated_by = ?6
         WHERE id = 1",
        params![
            if payload.enabled { 1 } else { 0 },
            payload.frequency.as_str(),
            custom_days,
            next_run_at,
            audit::now_iso(),
            Some(user.id),
        ],
    )?;

    let schedule = get_schedule(conn)?;
    let mut details =
        schedule_description(schedule.enabled, schedule.frequency, schedule.custom_days);
    if let Some(next) = schedule.next_run_at.as_deref() {
        details.push_str(&format!(" — prochaine sauvegarde : {next}"));
    }
    audit::record(conn, Some(user.id), "UPDATE_BACKUP_SCHEDULE", None, details)?;
    Ok(schedule)
}

/// Crée la sauvegarde si la planification est active et arrivée à échéance.
/// Appelée périodiquement par le serveur HTTP et le mode desktop. En cas
/// d'arrêt prolongé du serveur, l'échéance dépassée est rattrapée au
/// redémarrage puis replanifiée à partir de maintenant.
pub(crate) fn run_due_scheduled_backup(
    conn: &Connection,
    data_dir: &Path,
) -> Result<Option<BackupInfo>, AppError> {
    let schedule = get_schedule(conn)?;
    if !schedule.enabled {
        return Ok(None);
    }
    let Some(next_run_at) = schedule.next_run_at.as_deref() else {
        return Ok(None);
    };
    let now = Utc::now();
    let due = DateTime::parse_from_rfc3339(next_run_at)
        .map(|value| value.with_timezone(&Utc))
        .unwrap_or(now);
    if due > now {
        return Ok(None);
    }

    let info = write_backup_file(conn, data_dir)?;
    let next_run_at = format_utc(next_run_after(
        now,
        schedule.frequency,
        schedule.custom_days,
    )?);
    let now_iso = audit::now_iso();
    conn.execute(
        "UPDATE backup_schedule
         SET last_run_at = ?1, last_backup_filename = ?2, next_run_at = ?3,
             updated_at = ?4
         WHERE id = 1",
        params![now_iso, info.filename, next_run_at, now_iso],
    )?;
    audit::record(
        conn,
        None,
        "BACKUP_DATABASE_AUTO",
        None,
        format!(
            "Sauvegarde automatique planifiée : « {} » ({} octets) — {}",
            info.filename,
            info.size_bytes,
            schedule_description(true, schedule.frequency, schedule.custom_days)
        ),
    )?;
    Ok(Some(info))
}

// ---------------------------------------------------------------------------
// Commandes Tauri (mode desktop)
// ---------------------------------------------------------------------------

#[tauri::command]
pub fn list_backups_command(state: State<'_, AppState>) -> Result<Vec<BackupInfo>, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    auth::require_admin(&conn, &state.sessions)?;
    list_backups(&state.data_dir)
}

#[tauri::command]
pub fn create_backup_command(state: State<'_, AppState>) -> Result<BackupInfo, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let admin = auth::require_admin(&conn, &state.sessions)?;
    create_backup(&conn, &state.data_dir, &admin)
}

#[tauri::command]
pub fn restore_backup_command(
    filename: String,
    state: State<'_, AppState>,
) -> Result<(), AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let admin = auth::require_admin(&conn, &state.sessions)?;
    restore_backup(&mut conn, &state.data_dir, &filename, &admin)?;
    state.sessions.clear();
    Ok(())
}

#[tauri::command]
pub fn delete_backup_command(filename: String, state: State<'_, AppState>) -> Result<(), AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let admin = auth::require_admin(&conn, &state.sessions)?;
    delete_backup(&conn, &state.data_dir, &filename, &admin)
}

#[tauri::command]
pub fn get_backup_schedule_command(state: State<'_, AppState>) -> Result<BackupSchedule, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    auth::require_admin(&conn, &state.sessions)?;
    get_schedule(&conn)
}

#[tauri::command]
pub fn update_backup_schedule_command(
    payload: UpdateBackupSchedulePayload,
    state: State<'_, AppState>,
) -> Result<BackupSchedule, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let admin = auth::require_admin(&conn, &state.sessions)?;
    update_schedule(&conn, &payload, &admin)
}

/// Copie une sauvegarde dans le dossier Téléchargements du poste desktop.
#[tauri::command]
pub fn export_backup_command(
    filename: String,
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<ExportResult, AppError> {
    let _admin = {
        let conn = state
            .conn
            .lock()
            .map_err(|_| AppError::internal("État de la base indisponible."))?;
        auth::require_admin(&conn, &state.sessions)?
    };

    let bytes = read_backup(&state.data_dir, &filename)?;
    let target_dir: PathBuf = app
        .path()
        .download_dir()
        .or_else(|_| app.path().app_data_dir())
        .unwrap_or_else(|_| std::env::temp_dir());
    fs::create_dir_all(&target_dir)?;
    let path = target_dir.join(&filename);
    fs::write(&path, bytes)?;

    Ok(ExportResult {
        path: path.to_string_lossy().to_string(),
        count: 1,
    })
}

/// Sérialise les métadonnées pour les tests ou les intégrations externes.
#[allow(dead_code)]
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupManifest {
    pub backups: Vec<BackupInfo>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Role;

    fn temp_dir(label: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!(
            "atelierpro-test-{label}-{}-{nanos}",
            std::process::id()
        ))
    }

    fn admin_user() -> AuthUser {
        AuthUser {
            id: 1,
            username: "admin".to_string(),
            nom_complet: "Administrateur".to_string(),
            role: Role::Admin,
            service_id: None,
            service_nom: None,
            service_gestion_stock: Some(true),
            service_gestion_reparation: Some(true),
            actif: true,
            created_at: audit::now_iso(),
            must_change_password: false,
            failed_login_attempts: 0,
            locked_until: None,
        }
    }

    #[test]
    fn next_run_respects_periods_and_calendar_month() {
        let now = DateTime::parse_from_rfc3339("2026-01-31T10:15:00Z")
            .unwrap()
            .with_timezone(&Utc);
        assert_eq!(
            next_run_after(now, BackupFrequency::Weekly, None).unwrap(),
            now + TimeDelta::days(7)
        );
        assert_eq!(
            next_run_after(now, BackupFrequency::Biweekly, None).unwrap(),
            now + TimeDelta::days(15)
        );
        assert_eq!(
            format_utc(next_run_after(now, BackupFrequency::Monthly, None).unwrap()),
            "2026-02-28T10:15:00Z"
        );
        assert_eq!(
            next_run_after(now, BackupFrequency::Custom, Some(45)).unwrap(),
            now + TimeDelta::days(45)
        );
        assert_eq!(
            next_run_after(now, BackupFrequency::Custom, None)
                .unwrap_err()
                .code,
            "VALIDATION"
        );
    }

    #[test]
    fn schedule_update_validates_and_persists() {
        let dir = temp_dir("backup-schedule");
        let conn = crate::db::init_at(&dir).expect("initialisation base de test");
        let admin = admin_user();

        let initial = get_schedule(&conn).expect("planification par défaut");
        assert!(!initial.enabled);
        assert_eq!(initial.frequency, BackupFrequency::Weekly);
        assert!(initial.next_run_at.is_none());

        for invalid in [None, Some(0), Some(-1), Some(3651)] {
            let err = update_schedule(
                &conn,
                &UpdateBackupSchedulePayload {
                    enabled: true,
                    frequency: BackupFrequency::Custom,
                    custom_days: invalid,
                },
                &admin,
            )
            .unwrap_err();
            assert_eq!(err.code, "VALIDATION");
        }

        let custom_payload = UpdateBackupSchedulePayload {
            enabled: true,
            frequency: BackupFrequency::Custom,
            custom_days: Some(10),
        };
        let custom = update_schedule(&conn, &custom_payload, &admin).expect("planification custom");
        assert!(custom.enabled);
        assert_eq!(custom.frequency, BackupFrequency::Custom);
        assert_eq!(custom.custom_days, Some(10));
        let next = custom.next_run_at.clone().expect("prochaine échéance");
        assert!(
            DateTime::parse_from_rfc3339(&next)
                .unwrap()
                .with_timezone(&Utc)
                > Utc::now()
        );

        // Un enregistrement sans changement conserve l'échéance en cours.
        let same = update_schedule(&conn, &custom_payload, &admin).expect("même planification");
        assert_eq!(same.next_run_at.as_deref(), Some(next.as_str()));

        let weekly = update_schedule(
            &conn,
            &UpdateBackupSchedulePayload {
                enabled: true,
                frequency: BackupFrequency::Weekly,
                custom_days: Some(99),
            },
            &admin,
        )
        .expect("planification hebdomadaire");
        assert_eq!(weekly.frequency, BackupFrequency::Weekly);
        assert_eq!(weekly.custom_days, None);

        let disabled = update_schedule(
            &conn,
            &UpdateBackupSchedulePayload {
                enabled: false,
                frequency: BackupFrequency::Weekly,
                custom_days: None,
            },
            &admin,
        )
        .expect("désactivation");
        assert!(!disabled.enabled);
        assert!(disabled.next_run_at.is_none());

        let audit_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM audit_logs WHERE action = 'UPDATE_BACKUP_SCHEDULE'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(audit_count, 4);

        drop(conn);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn migration_creates_schedule_table_for_old_database() {
        let dir = temp_dir("backup-migration");
        let conn = crate::db::init_at(&dir).expect("initialisation base de test");
        conn.execute_batch("DROP TABLE backup_schedule; PRAGMA user_version = 6;")
            .unwrap();
        crate::db::migrate_schema(&conn).expect("migration ancienne base");
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |row| row.get(0))
            .unwrap();
        assert_eq!(version, 7);
        let schedule = get_schedule(&conn).expect("planification par défaut après migration");
        assert!(!schedule.enabled);
        assert_eq!(schedule.frequency, BackupFrequency::Weekly);

        drop(conn);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn due_schedule_creates_backup_once_and_reschedules() {
        let dir = temp_dir("backup-due");
        let conn = crate::db::init_at(&dir).expect("initialisation base de test");
        let admin = admin_user();

        update_schedule(
            &conn,
            &UpdateBackupSchedulePayload {
                enabled: true,
                frequency: BackupFrequency::Weekly,
                custom_days: None,
            },
            &admin,
        )
        .expect("activation");
        conn.execute(
            "UPDATE backup_schedule SET next_run_at = '2020-01-01T00:00:00Z' WHERE id = 1",
            [],
        )
        .unwrap();

        let info = run_due_scheduled_backup(&conn, &dir)
            .expect("exécution planifiée")
            .expect("sauvegarde due");
        assert!(validate_filename(&info.filename).is_ok());
        assert!(backups_dir(&dir).join(&info.filename).is_file());

        let schedule = get_schedule(&conn).expect("planification relue");
        assert_eq!(
            schedule.last_backup_filename.as_deref(),
            Some(info.filename.as_str())
        );
        assert!(schedule.last_run_at.is_some());
        let next = DateTime::parse_from_rfc3339(schedule.next_run_at.as_deref().unwrap())
            .unwrap()
            .with_timezone(&Utc);
        assert!(next > Utc::now());

        assert!(run_due_scheduled_backup(&conn, &dir).unwrap().is_none());
        let auto_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM audit_logs
                 WHERE action = 'BACKUP_DATABASE_AUTO' AND user_id IS NULL",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(auto_count, 1);

        update_schedule(
            &conn,
            &UpdateBackupSchedulePayload {
                enabled: false,
                frequency: BackupFrequency::Weekly,
                custom_days: None,
            },
            &admin,
        )
        .expect("désactivation");
        conn.execute(
            "UPDATE backup_schedule SET next_run_at = '2020-01-01T00:00:00Z' WHERE id = 1",
            [],
        )
        .unwrap();
        assert!(run_due_scheduled_backup(&conn, &dir).unwrap().is_none());

        drop(conn);
        let _ = fs::remove_dir_all(&dir);
    }
}

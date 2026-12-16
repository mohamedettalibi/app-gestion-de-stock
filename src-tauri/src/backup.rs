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

use chrono::{DateTime, Utc};
use rusqlite::backup::Backup;
use rusqlite::{params, Connection};
use serde::Serialize;
use tauri::{Manager, State};

use crate::audit;
use crate::auth;
use crate::error::AppError;
use crate::models::{AuthUser, BackupInfo, ExportResult};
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

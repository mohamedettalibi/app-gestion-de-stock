use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use argon2::password_hash::rand_core::OsRng;
use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use chrono::{DateTime, Duration as ChronoDuration, Utc};
use rusqlite::{params, Connection, OptionalExtension};
use tauri::State;

use crate::audit;
use crate::error::AppError;
use crate::models::{AuthUser, CreateServicePayload, Role, Service};
use crate::AppState;

const SESSION_TIMEOUT: Duration = Duration::from_secs(12 * 60 * 60);
/// Nombre d'échecs consécutifs avant verrouillage temporaire du compte.
const MAX_FAILED_LOGINS: i64 = 5;
/// Durée du verrouillage automatique (déverrouillage à l'expiration).
const LOCK_DURATION_MINUTES: i64 = 15;

/// Hash factice vérifié lorsqu'un identifiant est inconnu, afin de conserver un
/// coût Argon2 identique à celui d'un compte existant et d'éviter l'énumération
/// des utilisateurs par mesure de temps.
static DUMMY_PASSWORD_HASH: OnceLock<String> = OnceLock::new();

fn dummy_password_hash() -> &'static str {
    DUMMY_PASSWORD_HASH
        .get_or_init(|| hash_password("identifiant-inexistant").unwrap_or_default())
        .as_str()
}

/// Prépare le hash factice au démarrage plutôt qu'au premier échec de connexion.
pub fn warm_up() {
    let _ = dummy_password_hash();
}

fn audit_username(username: &str) -> String {
    username
        .chars()
        .map(|character| {
            if character.is_control() {
                ' '
            } else {
                character
            }
        })
        .take(80)
        .collect()
}

struct Session {
    user_id: i64,
    created_at: Instant,
    last_seen: Instant,
}

/// Session strictement conservée en mémoire du processus Rust.
/// Aucun jeton n'est persisté sur le disque.
#[derive(Default)]
pub struct SessionStore {
    inner: Mutex<Option<Session>>,
}

impl SessionStore {
    pub fn start(&self, user_id: i64) {
        let now = Instant::now();
        if let Ok(mut guard) = self.inner.lock() {
            *guard = Some(Session {
                user_id,
                created_at: now,
                last_seen: now,
            });
        }
    }

    pub fn clear(&self) {
        if let Ok(mut guard) = self.inner.lock() {
            *guard = None;
        }
    }

    /// Retourne l'identifiant courant et prolonge la session, ou `None` si
    /// aucune session n'existe / si elle a expiré.
    pub fn current_user_id(&self) -> Option<i64> {
        let mut guard = self.inner.lock().ok()?;
        let now = Instant::now();
        let expired = guard
            .as_ref()
            .map(|session| now.duration_since(session.last_seen) > SESSION_TIMEOUT)
            .unwrap_or(true);
        if expired {
            *guard = None;
            return None;
        }
        if let Some(session) = guard.as_mut() {
            session.last_seen = now;
            Some(session.user_id)
        } else {
            None
        }
    }

    pub fn peek_user_id(&self) -> Option<i64> {
        self.inner
            .lock()
            .ok()
            .and_then(|guard| guard.as_ref().map(|session| session.user_id))
    }

    pub fn started_at(&self) -> Option<Instant> {
        self.inner
            .lock()
            .ok()
            .and_then(|guard| guard.as_ref().map(|session| session.created_at))
    }
}

pub fn hash_password(password: &str) -> Result<String, AppError> {
    let salt = SaltString::generate(&mut OsRng);
    let hash = Argon2::default().hash_password(password.as_bytes(), &salt)?;
    Ok(hash.to_string())
}

pub fn verify_password(hash: &str, password: &str) -> bool {
    PasswordHash::new(hash)
        .map(|parsed| {
            Argon2::default()
                .verify_password(password.as_bytes(), &parsed)
                .is_ok()
        })
        .unwrap_or(false)
}

pub fn validate_password(password: &str) -> Result<(), AppError> {
    if password.chars().count() < 8 {
        return Err(AppError::validation(
            "Le mot de passe doit contenir au moins 8 caractères.",
        ));
    }
    if password.chars().count() > 200 {
        return Err(AppError::validation(
            "Le mot de passe ne peut pas dépasser 200 caractères.",
        ));
    }
    Ok(())
}

pub fn validate_username(username: &str) -> Result<(), AppError> {
    let len = username.chars().count();
    if !(3..=32).contains(&len) {
        return Err(AppError::validation(
            "L'identifiant doit contenir entre 3 et 32 caractères.",
        ));
    }
    if !username
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
    {
        return Err(AppError::validation(
            "L'identifiant ne peut contenir que des lettres, chiffres, points, tirets et underscores.",
        ));
    }
    Ok(())
}

pub fn validate_nom_complet(nom: &str) -> Result<(), AppError> {
    let len = nom.trim().chars().count();
    if !(2..=120).contains(&len) {
        return Err(AppError::validation(
            "Le nom complet doit contenir entre 2 et 120 caractères.",
        ));
    }
    Ok(())
}

pub fn find_user_by_id(conn: &Connection, id: i64) -> Result<Option<AuthUser>, AppError> {
    let user = conn
        .query_row(
            "SELECT u.id, u.username, u.nom_complet, u.role, u.service_id, s.nom,
                    u.actif, u.created_at, u.must_change_password,
                    u.failed_login_attempts, u.locked_until,
                    s.gestion_stock, s.gestion_reparation
             FROM users u
             LEFT JOIN services s ON s.id = u.service_id
             WHERE u.id = ?1",
            params![id],
            map_auth_user,
        )
        .optional()?;
    Ok(user)
}

pub fn map_auth_user(row: &rusqlite::Row<'_>) -> rusqlite::Result<AuthUser> {
    let role_value: String = row.get(3)?;
    let role = Role::from_db(&role_value).ok_or_else(|| {
        rusqlite::Error::FromSqlConversionFailure(
            3,
            rusqlite::types::Type::Text,
            Box::new(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "Rôle inconnu en base",
            )),
        )
    })?;
    Ok(AuthUser {
        id: row.get(0)?,
        username: row.get(1)?,
        nom_complet: row.get(2)?,
        role,
        service_id: row.get(4)?,
        service_nom: row.get(5)?,
        actif: row.get::<_, i64>(6)? == 1,
        created_at: row.get(7)?,
        must_change_password: row.get::<_, i64>(8)? == 1,
        failed_login_attempts: row.get(9)?,
        locked_until: row.get(10)?,
        service_gestion_stock: row.get::<_, Option<i64>>(11)?.map(|value| value == 1),
        service_gestion_reparation: row.get::<_, Option<i64>>(12)?.map(|value| value == 1),
    })
}

/// Charge l'utilisateur de la session et vérifie qu'il est toujours actif.
/// Toutes les commandes sensibles passent par cette fonction : le rôle et le
/// périmètre ne viennent jamais du frontend.
pub fn require_user(conn: &Connection, sessions: &SessionStore) -> Result<AuthUser, AppError> {
    let user_id = sessions
        .current_user_id()
        .ok_or_else(|| AppError::unauthorized("Session expirée. Veuillez vous reconnecter."))?;

    let user = find_user_by_id(conn, user_id)?.ok_or_else(|| {
        sessions.clear();
        AppError::unauthorized("Session invalide. Veuillez vous reconnecter.")
    })?;

    if !user.actif {
        sessions.clear();
        return Err(AppError::forbidden(
            "Votre compte a été désactivé. Contactez un administrateur.",
        ));
    }

    Ok(user)
}

pub fn require_admin(conn: &Connection, sessions: &SessionStore) -> Result<AuthUser, AppError> {
    let user = require_ready_user(conn, sessions)?;
    if !user.role.is_admin() {
        return Err(AppError::forbidden(
            "Cette action est réservée aux administrateurs.",
        ));
    }
    Ok(user)
}

/// Réservé aux administrateurs et aux managers : modification du matériel,
/// sans accès à l'administration du logiciel.
pub fn require_supervisor(
    conn: &Connection,
    sessions: &SessionStore,
) -> Result<AuthUser, AppError> {
    let user = require_ready_user(conn, sessions)?;
    ensure_validation_access(&user)?;
    Ok(user)
}

/// Bloque toutes les écritures métier pour un compte en consultation.
pub fn ensure_write_access(user: &AuthUser) -> Result<(), AppError> {
    if !user.role.can_write() {
        return Err(AppError::forbidden(
            "Votre compte est en consultation : aucune modification n'est autorisée.",
        ));
    }
    Ok(())
}

/// Droits de supervision : modification du matériel.
pub fn ensure_validation_access(user: &AuthUser) -> Result<(), AppError> {
    if !user.role.can_validate() {
        return Err(AppError::forbidden(
            "Cette action est réservée aux administrateurs et aux managers.",
        ));
    }
    Ok(())
}

/// Comme `require_user`, mais refuse toutes les actions métier tant que le
/// titulaire n'a pas remplacé son mot de passe temporaire. Les routes de
/// session, de déconnexion et de changement de mot de passe utilisent
/// volontairement `require_user`.
pub fn require_ready_user(
    conn: &Connection,
    sessions: &SessionStore,
) -> Result<AuthUser, AppError> {
    let user = require_user(conn, sessions)?;
    if user.must_change_password {
        return Err(AppError::password_change_required(
            "Vous devez changer votre mot de passe avant d'accéder à l'application.",
        ));
    }
    Ok(user)
}

/// Vérifie un couple identifiant / mot de passe et renvoie l'id utilisateur.
/// Journalise les échecs sans jamais enregistrer le mot de passe.
pub fn verify_credentials(
    conn: &Connection,
    username: &str,
    password: &str,
) -> Result<i64, AppError> {
    let username = username.trim().to_string();
    if username.is_empty() || password.is_empty() {
        return Err(AppError::validation(
            "Veuillez renseigner votre identifiant et votre mot de passe.",
        ));
    }
    // Borne la taille transmise à Argon2 (coût mémoire/CPU maîtrisé).
    if password.len() > 1024 {
        return Err(AppError::validation("Le mot de passe est trop long."));
    }

    let row = conn
        .query_row(
            "SELECT id, password_hash, actif, failed_login_attempts, locked_until
             FROM users WHERE username = ?1 COLLATE NOCASE",
            params![username],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, i64>(3)?,
                    row.get::<_, Option<String>>(4)?,
                ))
            },
        )
        .optional()?;

    // Identifiants erronés et compte désactivé renvoient volontairement le même
    // message afin de limiter l'énumération de comptes.
    let invalid = || AppError::unauthorized("Identifiants invalides.");

    // Une seule vérification Argon2 dans tous les cas : pour un identifiant
    // inconnu on vérifie un hash factice (coût constant, pas d'énumération par
    // mesure de temps). `user_id == 0` marque l'identifiant inexistant.
    let (user_id, password_hash, actif, mut failed_attempts, locked_until) = match row {
        Some(values) => values,
        None => (0, dummy_password_hash().to_string(), 0, 0, None),
    };

    // Un verrouillage expiré est levé automatiquement ; tant qu'il est actif,
    // aucun mot de passe n'est vérifié (même le bon).
    if user_id != 0 {
        if let Some(locked_until) = locked_until.as_deref() {
            match DateTime::parse_from_rfc3339(locked_until) {
                Ok(until) => {
                    let now = Utc::now();
                    let until = until.with_timezone(&Utc);
                    if until > now {
                        let remaining_seconds = (until - now).num_seconds().max(1);
                        let minutes = (remaining_seconds + 59) / 60;
                        let _ = audit::record(
                            conn,
                            Some(user_id),
                            "LOGIN_LOCKED",
                            None,
                            format!(
                                "Tentative de connexion sur le compte verrouillé « {} » (encore environ {minutes} min)",
                                audit_username(&username)
                            ),
                        );
                        return Err(AppError::locked(format!(
                            "Compte temporairement verrouillé après {MAX_FAILED_LOGINS} échecs. Réessayez dans {minutes} minute(s) ou contactez un administrateur."
                        )));
                    }
                    // Verrouillage arrivé à expiration : on repart de zéro.
                    conn.execute(
                        "UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?1",
                        params![user_id],
                    )?;
                    failed_attempts = 0;
                }
                Err(_) => {
                    // Valeur corrompue/illisible : on ne bloque pas indéfiniment.
                    conn.execute(
                        "UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?1",
                        params![user_id],
                    )?;
                    failed_attempts = 0;
                }
            }
        }
    }

    let password_ok = verify_password(&password_hash, password);

    if !password_ok || user_id == 0 || actif != 1 {
        if user_id != 0 {
            failed_attempts += 1;
            if failed_attempts >= MAX_FAILED_LOGINS {
                let locked_until =
                    (Utc::now() + ChronoDuration::minutes(LOCK_DURATION_MINUTES)).to_rfc3339();
                conn.execute(
                    "UPDATE users SET failed_login_attempts = ?1, locked_until = ?2 WHERE id = ?3",
                    params![failed_attempts, locked_until, user_id],
                )?;
                let _ = audit::record(
                    conn,
                    Some(user_id),
                    "LOGIN_FAILED",
                    None,
                    format!(
                        "Échec de connexion pour « {} » ({failed_attempts}/{MAX_FAILED_LOGINS})",
                        audit_username(&username)
                    ),
                );
                let _ = audit::record(
                    conn,
                    Some(user_id),
                    "ACCOUNT_LOCKED",
                    None,
                    format!(
                        "Compte verrouillé automatiquement pendant {LOCK_DURATION_MINUTES} minutes après {MAX_FAILED_LOGINS} échecs"
                    ),
                );
                return Err(AppError::locked(format!(
                    "Compte verrouillé après {MAX_FAILED_LOGINS} échecs. Réessayez dans {LOCK_DURATION_MINUTES} minutes ou contactez un administrateur."
                )));
            }

            conn.execute(
                "UPDATE users SET failed_login_attempts = ?1 WHERE id = ?2",
                params![failed_attempts, user_id],
            )?;
            // Trace l'échec sans jamais journaliser le mot de passe.
            let _ = audit::record(
                conn,
                Some(user_id),
                "LOGIN_FAILED",
                None,
                format!(
                    "Échec de connexion pour « {} » ({failed_attempts}/{MAX_FAILED_LOGINS})",
                    audit_username(&username)
                ),
            );
        } else {
            let _ = audit::record(
                conn,
                None,
                "LOGIN_FAILED",
                None,
                format!("Échec de connexion pour « {} »", audit_username(&username)),
            );
        }
        return Err(invalid());
    }

    // Connexion réussie : remise à zéro du compteur et du verrouillage.
    conn.execute(
        "UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?1",
        params![user_id],
    )?;

    Ok(user_id)
}

/// Charge un utilisateur actif à partir de son identifiant. Utilisé par le
/// serveur HTTP après validation du jeton de session.
pub fn load_active_user(conn: &Connection, user_id: i64) -> Result<AuthUser, AppError> {
    let user = find_user_by_id(conn, user_id)?
        .ok_or_else(|| AppError::unauthorized("Session invalide. Veuillez vous reconnecter."))?;
    if !user.actif {
        return Err(AppError::forbidden(
            "Votre compte a été désactivé. Contactez un administrateur.",
        ));
    }
    Ok(user)
}

#[tauri::command]
pub fn login(
    username: String,
    password: String,
    state: State<'_, AppState>,
) -> Result<AuthUser, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;

    let user_id = verify_credentials(&conn, &username, &password)?;

    // Journalise la connexion avant d'ouvrir la session : si l'écriture de
    // l'audit échoue, aucune session n'est créée.
    audit::record(&conn, Some(user_id), "LOGIN", None, "Connexion réussie")?;
    state.sessions.start(user_id);

    let user = load_active_user(&conn, user_id)?;
    Ok(user)
}

#[tauri::command]
pub fn logout(state: State<'_, AppState>) -> Result<(), AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;

    if let Some(user_id) = state.sessions.peek_user_id() {
        let _ = audit::record(&conn, Some(user_id), "LOGOUT", None, "Déconnexion");
    }
    state.sessions.clear();
    Ok(())
}

#[tauri::command]
pub fn get_session(state: State<'_, AppState>) -> Result<Option<AuthUser>, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;

    match require_user(&conn, &state.sessions) {
        Ok(user) => Ok(Some(user)),
        Err(err) if err.code == "UNAUTHORIZED" || err.code == "FORBIDDEN" => {
            state.sessions.clear();
            Ok(None)
        }
        Err(err) => Err(err),
    }
}

pub fn update_own_password(
    conn: &Connection,
    user: &AuthUser,
    current_password: &str,
    new_password: &str,
) -> Result<(), AppError> {
    if new_password == current_password {
        return Err(AppError::validation(
            "Le nouveau mot de passe doit être différent de l'ancien.",
        ));
    }
    validate_password(new_password)?;

    let current_hash: String = conn.query_row(
        "SELECT password_hash FROM users WHERE id = ?1",
        params![user.id],
        |row| row.get(0),
    )?;

    if !verify_password(&current_hash, current_password) {
        return Err(AppError::validation(
            "Le mot de passe actuel est incorrect.",
        ));
    }

    let new_hash = hash_password(new_password)?;
    conn.execute(
        "UPDATE users SET password_hash = ?1, must_change_password = 0,
            failed_login_attempts = 0, locked_until = NULL
         WHERE id = ?2",
        params![new_hash, user.id],
    )?;

    audit::record(
        conn,
        Some(user.id),
        "PASSWORD_CHANGED",
        None,
        "Modification de son propre mot de passe",
    )?;

    if user.username == "admin" {
        // Le secret initial n'a plus de raison d'exister une fois remplacé.
        crate::db::remove_initial_password_file(conn);
    }

    Ok(())
}

#[tauri::command]
pub fn change_own_password(
    payload: crate::models::ChangePasswordPayload,
    state: State<'_, AppState>,
) -> Result<(), AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = require_user(&conn, &state.sessions)?;
    update_own_password(
        &conn,
        &user,
        &payload.current_password,
        &payload.new_password,
    )
}

pub fn list_services_core(conn: &Connection) -> Result<Vec<Service>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT id, nom, description, gestion_stock, gestion_reparation
         FROM services ORDER BY id",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(Service {
            id: row.get(0)?,
            nom: row.get(1)?,
            description: row.get(2)?,
            gestion_stock: row.get::<_, i64>(3)? == 1,
            gestion_reparation: row.get::<_, i64>(4)? == 1,
        })
    })?;
    let mut services = Vec::new();
    for row in rows {
        services.push(row?);
    }
    Ok(services)
}

#[tauri::command]
pub fn list_services(state: State<'_, AppState>) -> Result<Vec<Service>, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    require_user(&conn, &state.sessions)?;
    list_services_core(&conn)
}

/// Crée un atelier. Réservé aux administrateurs : le nom est unique
/// (comparaison insensible à la casse) et au moins une activité doit être
/// sélectionnée.
pub(crate) fn create_service_core(
    conn: &mut Connection,
    admin: &AuthUser,
    payload: &CreateServicePayload,
) -> Result<Service, AppError> {
    let nom = payload.nom.trim().to_string();
    let nom_len = nom.chars().count();
    if !(2..=120).contains(&nom_len) {
        return Err(AppError::validation(
            "Le nom de l'atelier doit contenir entre 2 et 120 caractères.",
        ));
    }

    let description = payload.description.trim().to_string();
    if description.chars().count() > 300 {
        return Err(AppError::validation(
            "La description ne peut pas dépasser 300 caractères.",
        ));
    }

    if !payload.gestion_stock && !payload.gestion_reparation {
        return Err(AppError::validation(
            "Choisissez au moins une activité : gestion de stock ou réparation.",
        ));
    }

    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM services WHERE nom = ?1 COLLATE NOCASE",
        params![nom],
        |row| row.get(0),
    )?;
    if exists > 0 {
        return Err(AppError::conflict("Un atelier porte déjà ce nom."));
    }

    let activite = match (payload.gestion_stock, payload.gestion_reparation) {
        (true, true) => "gestion de stock et réparation",
        (true, false) => "gestion de stock",
        (false, true) => "réparation",
        (false, false) => unreachable!(),
    };

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO services (nom, description, gestion_stock, gestion_reparation)
         VALUES (?1, ?2, ?3, ?4)",
        params![
            nom,
            description,
            if payload.gestion_stock { 1 } else { 0 },
            if payload.gestion_reparation { 1 } else { 0 },
        ],
    )?;
    let id = tx.last_insert_rowid();

    audit::record(
        &tx,
        Some(admin.id),
        "CREATE_SERVICE",
        None,
        format!("Création de l'atelier « {nom} » ({activite})"),
    )?;

    let created = Service {
        id,
        nom,
        description,
        gestion_stock: payload.gestion_stock,
        gestion_reparation: payload.gestion_reparation,
    };
    tx.commit()?;
    Ok(created)
}

#[tauri::command]
pub fn create_service(
    payload: CreateServicePayload,
    state: State<'_, AppState>,
) -> Result<Service, AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let admin = require_admin(&conn, &state.sessions)?;
    create_service_core(&mut conn, &admin, &payload)
}

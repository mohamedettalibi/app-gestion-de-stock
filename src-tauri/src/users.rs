use rusqlite::{params, Connection};
use tauri::State;

use crate::audit;
use crate::auth;
use crate::error::AppError;
use crate::models::{
    AuthUser, CreateUserPayload, ResetPasswordPayload, Role, SetUserActifPayload, UpdateUserPayload,
};
use crate::AppState;

fn ensure_service(conn: &Connection, service_id: i64) -> Result<(), AppError> {
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM services WHERE id = ?1",
        params![service_id],
        |row| row.get(0),
    )?;
    if exists == 0 {
        return Err(AppError::validation(
            "L'atelier sélectionné est introuvable.",
        ));
    }
    Ok(())
}

fn role_service(
    conn: &Connection,
    role: Role,
    service_id: Option<i64>,
) -> Result<Option<i64>, AppError> {
    match role {
        Role::User => {
            let id = service_id.ok_or_else(|| {
                AppError::validation("Un utilisateur standard doit être affecté à un atelier.")
            })?;
            ensure_service(conn, id)?;
            Ok(Some(id))
        }
        Role::Admin | Role::Manager | Role::Dashboard => {
            if let Some(id) = service_id {
                ensure_service(conn, id)?;
                Ok(Some(id))
            } else {
                Ok(None)
            }
        }
    }
}

fn username_taken(
    conn: &Connection,
    username: &str,
    exclude_id: Option<i64>,
) -> Result<bool, AppError> {
    let count: i64 = match exclude_id {
        Some(id) => conn.query_row(
            "SELECT COUNT(*) FROM users WHERE username = ?1 COLLATE NOCASE AND id <> ?2",
            params![username, id],
            |row| row.get(0),
        )?,
        None => conn.query_row(
            "SELECT COUNT(*) FROM users WHERE username = ?1 COLLATE NOCASE",
            params![username],
            |row| row.get(0),
        )?,
    };
    Ok(count > 0)
}

fn active_admins_excluding(conn: &Connection, user_id: i64) -> Result<i64, AppError> {
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM users WHERE role = 'ADMIN' AND actif = 1 AND id <> ?1",
        params![user_id],
        |row| row.get(0),
    )?;
    Ok(count)
}

fn get_user(conn: &Connection, id: i64) -> Result<AuthUser, AppError> {
    auth::find_user_by_id(conn, id)?.ok_or_else(|| AppError::not_found("Utilisateur introuvable."))
}

pub(crate) fn list_users_core(conn: &Connection) -> Result<Vec<AuthUser>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT u.id, u.username, u.nom_complet, u.role, u.service_id, s.nom,
                u.actif, u.created_at, u.must_change_password,
                u.failed_login_attempts, u.locked_until,
                s.gestion_stock, s.gestion_reparation
         FROM users u
         LEFT JOIN services s ON s.id = u.service_id
         ORDER BY CASE u.role
                      WHEN 'ADMIN' THEN 0
                      WHEN 'MANAGER' THEN 1
                      WHEN 'DASHBOARD' THEN 2
                      ELSE 3
                  END,
                  u.nom_complet COLLATE NOCASE",
    )?;
    let rows = stmt.query_map([], auth::map_auth_user)?;
    let mut users = Vec::new();
    for row in rows {
        users.push(row?);
    }
    Ok(users)
}

#[tauri::command]
pub fn list_users(state: State<'_, AppState>) -> Result<Vec<AuthUser>, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    auth::require_admin(&conn, &state.sessions)?;
    list_users_core(&conn)
}

pub(crate) fn create_user_core(
    conn: &mut Connection,
    admin: &AuthUser,
    payload: &CreateUserPayload,
) -> Result<AuthUser, AppError> {
    let username = payload.username.trim().to_string();
    auth::validate_username(&username)?;
    let nom_complet = payload.nom_complet.trim().to_string();
    auth::validate_nom_complet(&nom_complet)?;
    auth::validate_password(&payload.password)?;
    if username_taken(conn, &username, None)? {
        return Err(AppError::conflict("Cet identifiant est déjà utilisé."));
    }
    let service_id = role_service(conn, payload.role, payload.service_id)?;

    let password_hash = auth::hash_password(&payload.password)?;
    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO users (
            username, nom_complet, password_hash, role, service_id, actif,
            must_change_password
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            username,
            nom_complet,
            password_hash,
            payload.role.as_str(),
            service_id,
            if payload.actif { 1 } else { 0 },
            if payload.must_change_password { 1 } else { 0 },
        ],
    )?;
    let id = tx.last_insert_rowid();
    let created = get_user(&tx, id)?;

    audit::record(
        &tx,
        Some(admin.id),
        "CREATE_USER",
        None,
        format!(
            "Création du compte #{} « {username} » ({nom_complet}) — rôle {}, atelier {}{}",
            created.id,
            payload.role.as_str(),
            created
                .service_nom
                .as_deref()
                .unwrap_or("aucun (accès global)"),
            if payload.must_change_password {
                ", changement de mot de passe obligatoire"
            } else {
                ""
            }
        ),
    )?;

    tx.commit()?;
    Ok(created)
}

#[tauri::command]
pub fn create_user(
    payload: CreateUserPayload,
    state: State<'_, AppState>,
) -> Result<AuthUser, AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let admin = auth::require_admin(&conn, &state.sessions)?;
    create_user_core(&mut conn, &admin, &payload)
}

#[tauri::command]
pub fn update_user(
    payload: UpdateUserPayload,
    state: State<'_, AppState>,
) -> Result<AuthUser, AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let admin = auth::require_admin(&conn, &state.sessions)?;
    update_user_core(&mut conn, &admin, &payload)
}

pub(crate) fn update_user_core(
    conn: &mut Connection,
    admin: &AuthUser,
    payload: &UpdateUserPayload,
) -> Result<AuthUser, AppError> {
    let target = get_user(conn, payload.id)?;

    let username = payload.username.trim().to_string();
    auth::validate_username(&username)?;
    let nom_complet = payload.nom_complet.trim().to_string();
    auth::validate_nom_complet(&nom_complet)?;

    if username_taken(conn, &username, Some(target.id))? {
        return Err(AppError::conflict("Cet identifiant est déjà utilisé."));
    }

    if target.id == admin.id {
        if !payload.actif {
            return Err(AppError::forbidden(
                "Vous ne pouvez pas désactiver votre propre compte.",
            ));
        }
        if payload.role != Role::Admin {
            return Err(AppError::forbidden(
                "Vous ne pouvez pas retirer votre propre rôle administrateur.",
            ));
        }
    }

    let loses_admin = target.role == Role::Admin
        && target.actif
        && (payload.role != Role::Admin || !payload.actif);
    if loses_admin && active_admins_excluding(conn, target.id)? == 0 {
        return Err(AppError::conflict(
            "Impossible : au moins un administrateur actif doit rester disponible.",
        ));
    }

    let service_id = role_service(conn, payload.role, payload.service_id)?;

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE users SET username = ?1, nom_complet = ?2, role = ?3,
            service_id = ?4, actif = ?5
         WHERE id = ?6",
        params![
            username,
            nom_complet,
            payload.role.as_str(),
            service_id,
            if payload.actif { 1 } else { 0 },
            target.id,
        ],
    )?;

    let updated = get_user(&tx, target.id)?;

    audit::record(
        &tx,
        Some(admin.id),
        "UPDATE_USER",
        None,
        format!(
            "Modification du compte #{} : « {} » ({}) → « {} » ({}) ; rôle {} → {}, atelier {} → {}, statut {} → {}",
            target.id,
            target.username,
            target.nom_complet,
            updated.username,
            updated.nom_complet,
            target.role.as_str(),
            updated.role.as_str(),
            target.service_nom.as_deref().unwrap_or("—"),
            updated.service_nom.as_deref().unwrap_or("—"),
            if target.actif { "actif" } else { "inactif" },
            if updated.actif { "actif" } else { "inactif" }
        ),
    )?;

    tx.commit()?;
    Ok(updated)
}

pub(crate) fn reset_password_core(
    conn: &mut Connection,
    admin: &AuthUser,
    payload: &ResetPasswordPayload,
) -> Result<(), AppError> {
    let target = get_user(conn, payload.id)?;
    auth::validate_password(&payload.password)?;

    let password_hash = auth::hash_password(&payload.password)?;
    let must_change = i64::from(payload.must_change_password);
    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE users SET password_hash = ?1, must_change_password = ?2,
            failed_login_attempts = 0, locked_until = NULL
         WHERE id = ?3",
        params![password_hash, must_change, target.id],
    )?;
    audit::record(
        &tx,
        Some(admin.id),
        "RESET_PASSWORD",
        None,
        format!(
            "Changement du mot de passe du compte « {} » par un administrateur ({} ; compte déverrouillé)",
            target.username,
            if payload.must_change_password {
                "changement obligatoire à la prochaine connexion"
            } else {
                "connexion immédiate autorisée"
            }
        ),
    )?;
    tx.commit()?;
    Ok(())
}

#[tauri::command]
pub fn reset_password(
    payload: ResetPasswordPayload,
    state: State<'_, AppState>,
) -> Result<(), AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let admin = auth::require_admin(&conn, &state.sessions)?;
    reset_password_core(&mut conn, &admin, &payload)
}

pub(crate) fn set_user_actif_core(
    conn: &mut Connection,
    admin: &AuthUser,
    payload: &SetUserActifPayload,
) -> Result<AuthUser, AppError> {
    let target = get_user(conn, payload.id)?;

    if target.id == admin.id && !payload.actif {
        return Err(AppError::forbidden(
            "Vous ne pouvez pas désactiver votre propre compte.",
        ));
    }

    if target.role == Role::Admin && target.actif && !payload.actif {
        if active_admins_excluding(conn, target.id)? == 0 {
            return Err(AppError::conflict(
                "Impossible : au moins un administrateur actif doit rester disponible.",
            ));
        }
    }

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE users SET actif = ?1, failed_login_attempts = 0, locked_until = NULL
         WHERE id = ?2",
        params![if payload.actif { 1 } else { 0 }, target.id],
    )?;
    audit::record(
        &tx,
        Some(admin.id),
        if payload.actif {
            "USER_ACTIVATED"
        } else {
            "USER_DEACTIVATED"
        },
        None,
        format!(
            "Compte « {} » {}",
            target.username,
            if payload.actif {
                "activé"
            } else {
                "désactivé"
            }
        ),
    )?;
    let updated = get_user(&tx, target.id)?;
    tx.commit()?;
    Ok(updated)
}

#[tauri::command]
pub fn set_user_actif(
    payload: SetUserActifPayload,
    state: State<'_, AppState>,
) -> Result<AuthUser, AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let admin = auth::require_admin(&conn, &state.sessions)?;
    set_user_actif_core(&mut conn, &admin, &payload)
}

pub(crate) fn unlock_user_core(
    conn: &mut Connection,
    admin: &AuthUser,
    id: i64,
) -> Result<AuthUser, AppError> {
    let target = get_user(conn, id)?;

    if target.failed_login_attempts == 0 && target.locked_until.is_none() {
        return Ok(target);
    }

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE users SET failed_login_attempts = 0, locked_until = NULL WHERE id = ?1",
        params![target.id],
    )?;
    audit::record(
        &tx,
        Some(admin.id),
        "USER_UNLOCKED",
        None,
        format!("Compte « {} » déverrouillé manuellement", target.username),
    )?;
    let updated = get_user(&tx, target.id)?;
    tx.commit()?;
    Ok(updated)
}

#[tauri::command]
pub fn unlock_user(id: i64, state: State<'_, AppState>) -> Result<AuthUser, AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let admin = auth::require_admin(&conn, &state.sessions)?;
    unlock_user_core(&mut conn, &admin, id)
}

pub(crate) fn delete_user_core(
    conn: &mut Connection,
    admin: &AuthUser,
    id: i64,
) -> Result<(), AppError> {
    let target = get_user(conn, id)?;

    if target.id == admin.id {
        return Err(AppError::forbidden(
            "Vous ne pouvez pas supprimer votre propre compte.",
        ));
    }

    if target.role == Role::Admin && target.actif && active_admins_excluding(conn, target.id)? == 0
    {
        return Err(AppError::conflict(
            "Impossible : au moins un administrateur actif doit rester disponible.",
        ));
    }

    let tx = conn.transaction()?;
    tx.execute("DELETE FROM users WHERE id = ?1", params![target.id])?;
    audit::record(
        &tx,
        Some(admin.id),
        "DELETE_USER",
        None,
        format!(
            "Suppression du compte « {} » ({})",
            target.username, target.nom_complet
        ),
    )?;
    tx.commit()?;
    Ok(())
}

#[tauri::command]
pub fn delete_user(id: i64, state: State<'_, AppState>) -> Result<(), AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let admin = auth::require_admin(&conn, &state.sessions)?;
    delete_user_core(&mut conn, &admin, id)
}

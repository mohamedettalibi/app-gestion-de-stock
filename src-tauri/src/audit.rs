use chrono::{SecondsFormat, Utc};
use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection};
use tauri::State;

use crate::auth;
use crate::error::AppError;
use crate::models::{AuditFilters, AuditLog, AuditPage};
use crate::AppState;

pub fn now_iso() -> String {
    Utc::now().to_rfc3339_opts(SecondsFormat::Secs, true)
}

/// Journalise une action métier. Le journal est volontairement immuable et
/// n'est jamais supprimé par les opérations de l'application.
pub fn record(
    conn: &Connection,
    user_id: Option<i64>,
    action: &str,
    equipement_id: Option<i64>,
    details: impl Into<String>,
) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO audit_logs (user_id, action, equipement_id, details, timestamp)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![user_id, action, equipement_id, details.into(), now_iso()],
    )?;
    Ok(())
}

/// Variante pour les dossiers de réparation : conserve le lien vers le dossier
/// concerné dans une colonne dédiée, en plus du journal libre.
pub fn record_reparation(
    conn: &Connection,
    user_id: Option<i64>,
    action: &str,
    reparation_id: Option<i64>,
    details: impl Into<String>,
) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO audit_logs (user_id, action, reparation_id, details, timestamp)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![user_id, action, reparation_id, details.into(), now_iso()],
    )?;
    Ok(())
}

fn like_pattern(input: &str) -> String {
    let escaped = input
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

pub(crate) fn query_audit_logs(
    conn: &Connection,
    filters: &AuditFilters,
) -> Result<AuditPage, AppError> {
    let limit = filters.limit.unwrap_or(50).clamp(1, 200);
    let offset = filters.offset.unwrap_or(0).max(0);

    let mut where_sql = String::from(" WHERE 1 = 1");
    let mut values: Vec<Value> = Vec::new();

    if let Some(action) = filters
        .action
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        where_sql.push_str(" AND a.action = ?");
        values.push(Value::Text(action.to_string()));
    }

    if let Some(search) = filters
        .search
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        // Borne la longueur du motif LIKE (évite un scan coûteux sur un motif
        // arbitrairement long).
        if search.chars().count() > 200 {
            return Err(AppError::validation(
                "La recherche est limitée à 200 caractères.",
            ));
        }
        let pattern = like_pattern(search);
        where_sql.push_str(
            " AND (a.details LIKE ? ESCAPE '\\'
                OR a.action LIKE ? ESCAPE '\\'
                OR u.username LIKE ? ESCAPE '\\'
                OR u.nom_complet LIKE ? ESCAPE '\\'
                OR CAST(a.user_id AS TEXT) LIKE ? ESCAPE '\\'
                OR CAST(a.equipement_id AS TEXT) LIKE ? ESCAPE '\\'
                OR CAST(a.reparation_id AS TEXT) LIKE ? ESCAPE '\\')",
        );
        for _ in 0..7 {
            values.push(Value::Text(pattern.clone()));
        }
    }

    let from_sql = " FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id";

    let total: i64 = conn.query_row(
        &format!("SELECT COUNT(*){from_sql}{where_sql}"),
        params_from_iter(values.iter()),
        |row| row.get(0),
    )?;

    let mut list_values = values.clone();
    list_values.push(Value::Integer(limit));
    list_values.push(Value::Integer(offset));

    let sql = format!(
        "SELECT a.id, a.user_id, u.username, a.action, a.equipement_id,
                a.reparation_id, a.details, a.timestamp
         {from_sql}{where_sql}
         ORDER BY a.timestamp DESC, a.id DESC
         LIMIT ? OFFSET ?"
    );

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(list_values.iter()), |row| {
        Ok(AuditLog {
            id: row.get(0)?,
            user_id: row.get(1)?,
            username: row.get(2)?,
            action: row.get(3)?,
            equipement_id: row.get(4)?,
            reparation_id: row.get(5)?,
            details: row.get(6)?,
            timestamp: row.get(7)?,
        })
    })?;

    let mut logs = Vec::new();
    for row in rows {
        logs.push(row?);
    }

    Ok(AuditPage { logs, total })
}

#[tauri::command]
pub fn list_audit_logs(
    filters: Option<AuditFilters>,
    state: State<'_, AppState>,
) -> Result<AuditPage, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    auth::require_admin(&conn, &state.sessions)?;
    query_audit_logs(&conn, &filters.unwrap_or_default())
}

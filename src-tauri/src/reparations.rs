use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::Cursor;
use std::path::PathBuf;

use calamine::{open_workbook_auto_from_rs, Data, Reader};
use chrono::{Datelike, Days, Local, NaiveDate};
use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use tauri::{Manager, State};

use crate::audit;
use crate::auth;
use crate::error::AppError;
use crate::models::{
    AuthUser, ExportResult, Reparation, ReparationDetail, ReparationEvent,
    ReparationFilters, ReparationImportIssue, ReparationImportPreview,
    ReparationImportPreviewRow, ReparationImportReport, ReparationPayload,
    ReparationServiceStats, ReparationStatutRepartition, ReparationStats,
};
use crate::AppState;

pub const NATURES: [&str; 2] = ["REPARATION", "CHANGEMENT_PIECE"];
pub const SITUATIONS: [&str; 4] = ["REPARE", "NON_REPARE", "INSTANCE", "REFORME"];

pub const EXCEL_HEADERS: [&str; 20] = [
    "N°ORDRE",
    "DATE PERCEPTION",
    "REFERENCE",
    "N° FICHE ARRIVEE",
    "DESIGNATION  MAT",
    "N°SERIE",
    "UNTE",
    "PANNE SIGNALER",
    "DIAGNOSTIC INTERNE",
    "REPARATION",
    "CHANGEMENT PIECE",
    "N° FICHE DIAGNOSTIC",
    "DATE D'ENVOI",
    "REPARER",
    "NON REPARER",
    "INSTANCE",
    "REFORME",
    "DATE REVERSMENT",
    "REFERENCE",
    "OBSERVATION",
];

const REPARATION_SELECT: &str = "SELECT r.id, r.service_id, s.nom, r.numero_ordre,
        r.date_perception, r.reference, r.numero_fiche_arrivee,
        r.designation_materiel, r.numero_serie, r.unite, r.panne_signalee,
        r.diagnostic_interne, r.nature_intervention, r.numero_fiche_diagnostic,
        r.date_envoi, r.situation_actuelle, r.date_reversement,
        r.reference_reversement, r.observation, r.created_by, u.nom_complet,
        r.created_at, r.updated_at
     FROM reparations r
     JOIN services s ON s.id = r.service_id
     LEFT JOIN users u ON u.id = r.created_by";

fn map_reparation(row: &rusqlite::Row<'_>) -> rusqlite::Result<Reparation> {
    Ok(Reparation {
        id: row.get(0)?,
        service_id: row.get(1)?,
        service_nom: row.get(2)?,
        numero_ordre: row.get(3)?,
        date_perception: row.get(4)?,
        reference: row.get(5)?,
        numero_fiche_arrivee: row.get(6)?,
        designation_materiel: row.get(7)?,
        numero_serie: row.get(8)?,
        unite: row.get(9)?,
        panne_signalee: row.get(10)?,
        diagnostic_interne: row.get(11)?,
        nature_intervention: row.get(12)?,
        numero_fiche_diagnostic: row.get(13)?,
        date_envoi: row.get(14)?,
        situation_actuelle: row.get(15)?,
        date_reversement: row.get(16)?,
        reference_reversement: row.get(17)?,
        observation: row.get(18)?,
        created_by: row.get(19)?,
        created_by_nom: row.get(20)?,
        created_at: row.get(21)?,
        updated_at: row.get(22)?,
    })
}

fn like_pattern(input: &str) -> String {
    let escaped = input
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
}

fn required(value: &str, label: &str, max_len: usize) -> Result<String, AppError> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(AppError::validation(format!(
            "Le champ « {label} » est obligatoire."
        )));
    }
    if trimmed.chars().count() > max_len {
        return Err(AppError::validation(format!(
            "Le champ « {label} » dépasse {max_len} caractères."
        )));
    }
    Ok(trimmed.to_string())
}

fn text_or_empty(value: &str, max_len: usize, label: &str) -> Result<String, AppError> {
    let trimmed = value.trim();
    if trimmed.chars().count() > max_len {
        return Err(AppError::validation(format!(
            "Le champ « {label} » dépasse {max_len} caractères."
        )));
    }
    Ok(trimmed.to_string())
}

fn parse_date(value: &str, label: &str) -> Result<String, AppError> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(AppError::validation(format!(
            "Le champ « {label} » est obligatoire."
        )));
    }
    let date = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d").map_err(|_| {
        AppError::validation(format!(
            "La date « {label} » est invalide (format attendu AAAA-MM-JJ)."
        ))
    })?;
    Ok(date.format("%Y-%m-%d").to_string())
}

fn parse_optional_date(value: &Option<String>, label: &str) -> Result<Option<String>, AppError> {
    let Some(trimmed) = value.as_deref().map(str::trim).filter(|v| !v.is_empty()) else {
        return Ok(None);
    };
    Ok(Some(parse_date(trimmed, label)?))
}

fn normalize_choice(
    value: &Option<String>,
    allowed: &[&str],
    label: &str,
) -> Result<Option<String>, AppError> {
    let Some(trimmed) = value.as_deref().map(str::trim).filter(|v| !v.is_empty()) else {
        return Ok(None);
    };
    let upper = trimmed.to_uppercase();
    if !allowed.contains(&upper.as_str()) {
        return Err(AppError::validation(format!(
            "La valeur du champ « {label} » est invalide."
        )));
    }
    Ok(Some(upper))
}

/// Vérifie que l'atelier existe et qu'il traite bien les réparations.
fn ensure_service(conn: &Connection, service_id: i64) -> Result<(), AppError> {
    let gestion_reparation: Option<i64> = conn
        .query_row(
            "SELECT gestion_reparation FROM services WHERE id = ?1",
            params![service_id],
            |row| row.get(0),
        )
        .optional()?;
    match gestion_reparation {
        None => Err(AppError::validation(
            "L'atelier sélectionné est introuvable.",
        )),
        Some(0) => Err(AppError::validation(
            "Cet atelier ne traite pas les réparations.",
        )),
        Some(_) => Ok(()),
    }
}

fn ensure_scope(user: &AuthUser, service_id: i64) -> Result<(), AppError> {
    if user.role.has_global_scope() {
        return Ok(());
    }
    let own = user
        .service_id
        .ok_or_else(|| AppError::forbidden("Aucun atelier n'est associé à votre compte."))?;
    if own != service_id {
        return Err(AppError::forbidden(
            "Vous ne pouvez intervenir que sur les réparations de votre atelier.",
        ));
    }
    Ok(())
}

fn normalize_filter(
    value: &Option<String>,
    allowed: &[&str],
    label: &str,
) -> Result<Option<String>, AppError> {
    let Some(trimmed) = value.as_deref().map(str::trim).filter(|v| !v.is_empty()) else {
        return Ok(None);
    };
    if !allowed.contains(&trimmed) {
        return Err(AppError::validation(format!(
            "La valeur du filtre « {label} » est invalide."
        )));
    }
    Ok(Some(trimmed.to_string()))
}

struct CleanReparation {
    service_id: i64,
    numero_ordre: Option<i64>,
    date_perception: String,
    reference: String,
    numero_fiche_arrivee: String,
    designation_materiel: String,
    numero_serie: String,
    unite: String,
    panne_signalee: String,
    diagnostic_interne: String,
    nature_intervention: Option<String>,
    numero_fiche_diagnostic: String,
    date_envoi: Option<String>,
    situation_actuelle: Option<String>,
    date_reversement: Option<String>,
    reference_reversement: String,
    observation: String,
}

fn clean_payload(payload: &ReparationPayload) -> Result<CleanReparation, AppError> {
    if let Some(numero) = payload.numero_ordre {
        if numero <= 0 {
            return Err(AppError::validation(
                "Le n° d'ordre doit être un entier supérieur à 0.",
            ));
        }
    }
    let date_perception = parse_date(&payload.date_perception, "Date perception")?;
    let designation_materiel = required(
        &payload.designation_materiel,
        "Désignation matériel",
        250,
    )?;
    let reference = text_or_empty(&payload.reference, 150, "Référence")?;
    let numero_fiche_arrivee =
        text_or_empty(&payload.numero_fiche_arrivee, 150, "N° fiche arrivée")?;
    let numero_serie = text_or_empty(&payload.numero_serie, 150, "N° série")?;
    let unite = text_or_empty(&payload.unite, 50, "Unité")?;
    let panne_signalee = text_or_empty(&payload.panne_signalee, 4000, "Panne signalée")?;
    let diagnostic_interne =
        text_or_empty(&payload.diagnostic_interne, 4000, "Diagnostic interne")?;
    let numero_fiche_diagnostic =
        text_or_empty(&payload.numero_fiche_diagnostic, 150, "N° fiche diagnostic")?;
    let reference_reversement =
        text_or_empty(&payload.reference_reversement, 200, "Référence (reversement)")?;
    let observation = text_or_empty(&payload.observation, 4000, "Observation")?;

    Ok(CleanReparation {
        service_id: payload.service_id,
        numero_ordre: payload.numero_ordre,
        date_perception,
        reference,
        numero_fiche_arrivee,
        designation_materiel,
        numero_serie,
        unite,
        panne_signalee,
        diagnostic_interne,
        nature_intervention: normalize_choice(
            &payload.nature_intervention,
            &NATURES,
            "Nature d'intervention",
        )?,
        numero_fiche_diagnostic,
        date_envoi: parse_optional_date(&payload.date_envoi, "Date d'envoi")?,
        situation_actuelle: normalize_choice(
            &payload.situation_actuelle,
            &SITUATIONS,
            "Situation actuelle",
        )?,
        date_reversement: parse_optional_date(&payload.date_reversement, "Date reversement")?,
        reference_reversement,
        observation,
    })
}

fn ensure_unique_ordre(
    conn: &Connection,
    service_id: i64,
    numero_ordre: i64,
    exclude_id: Option<i64>,
) -> Result<(), AppError> {
    let duplicate: Option<i64> = conn
        .query_row(
            "SELECT id FROM reparations
             WHERE (?1 IS NULL OR id <> ?1) AND service_id = ?2 AND numero_ordre = ?3
             LIMIT 1",
            params![exclude_id, service_id, numero_ordre],
            |row| row.get(0),
        )
        .optional()?;
    if let Some(id) = duplicate {
        return Err(AppError::duplicate(format!(
            "Doublon détecté : le n° d'ordre {numero_ordre} existe déjà dans cet atelier (dossier #{id})."
        )));
    }
    Ok(())
}

fn next_numero_ordre(conn: &Connection, service_id: i64) -> Result<i64, AppError> {
    let max: i64 = conn.query_row(
        "SELECT COALESCE(MAX(numero_ordre), 0) FROM reparations WHERE service_id = ?1",
        params![service_id],
        |row| row.get(0),
    )?;
    Ok(max + 1)
}

fn insert_event(
    conn: &Connection,
    reparation_id: i64,
    user_id: Option<i64>,
    action: &str,
    ancien_statut: Option<&str>,
    nouveau_statut: Option<&str>,
    details: impl Into<String>,
) -> Result<(), AppError> {
    conn.execute(
        "INSERT INTO reparation_events
            (reparation_id, user_id, action, ancien_statut, nouveau_statut, details, created_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
        params![
            reparation_id,
            user_id,
            action,
            ancien_statut,
            nouveau_statut,
            details.into(),
            audit::now_iso()
        ],
    )?;
    Ok(())
}

fn get_events(conn: &Connection, reparation_id: i64) -> Result<Vec<ReparationEvent>, AppError> {
    let mut stmt = conn.prepare(
        "SELECT ev.id, ev.reparation_id, ev.user_id, u.nom_complet, ev.action,
                ev.ancien_statut, ev.nouveau_statut, ev.details, ev.created_at
         FROM reparation_events ev
         LEFT JOIN users u ON u.id = ev.user_id
         WHERE ev.reparation_id = ?1
         ORDER BY ev.id ASC",
    )?;
    let rows = stmt.query_map(params![reparation_id], |row| {
        Ok(ReparationEvent {
            id: row.get(0)?,
            reparation_id: row.get(1)?,
            user_id: row.get(2)?,
            username: row.get(3)?,
            action: row.get(4)?,
            ancien_statut: row.get(5)?,
            nouveau_statut: row.get(6)?,
            details: row.get(7)?,
            created_at: row.get(8)?,
        })
    })?;
    let mut events = Vec::new();
    for row in rows {
        events.push(row?);
    }
    Ok(events)
}

pub fn query_reparations(
    conn: &Connection,
    user: &AuthUser,
    filters: &ReparationFilters,
    limit: Option<usize>,
) -> Result<Vec<Reparation>, AppError> {
    let mut sql = String::from(REPARATION_SELECT);
    sql.push_str(" WHERE 1 = 1");
    let mut values: Vec<Value> = Vec::new();

    if user.role.has_global_scope() {
        if let Some(service_id) = filters.service_id {
            sql.push_str(" AND r.service_id = ?");
            values.push(Value::Integer(service_id));
        }
    } else {
        let service_id = user
            .service_id
            .ok_or_else(|| AppError::forbidden("Aucun atelier n'est associé à votre compte."))?;
        sql.push_str(" AND r.service_id = ?");
        values.push(Value::Integer(service_id));
    }

    if let Some(situation) = normalize_filter(&filters.situation, &SITUATIONS, "situation")? {
        sql.push_str(" AND r.situation_actuelle = ?");
        values.push(Value::Text(situation));
    }
    if let Some(nature) = normalize_filter(&filters.nature, &NATURES, "nature")? {
        sql.push_str(" AND r.nature_intervention = ?");
        values.push(Value::Text(nature));
    }

    let date_from = filters
        .date_from
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| parse_date(value, "Date perception du"))
        .transpose()?;
    let date_to = filters
        .date_to
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| parse_date(value, "Date perception au"))
        .transpose()?;
    if let (Some(from), Some(to)) = (&date_from, &date_to) {
        if from > to {
            return Err(AppError::validation(
                "La date de début de période ne peut pas être postérieure à la date de fin.",
            ));
        }
    }
    if let Some(from) = date_from {
        sql.push_str(" AND r.date_perception >= ?");
        values.push(Value::Text(from));
    }
    if let Some(to) = date_to {
        sql.push_str(" AND r.date_perception <= ?");
        values.push(Value::Text(to));
    }

    if let Some(search) = filters
        .search
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        if search.chars().count() > 200 {
            return Err(AppError::validation(
                "La recherche est limitée à 200 caractères.",
            ));
        }
        let pattern = like_pattern(search);
        sql.push_str(
            " AND (CAST(r.numero_ordre AS TEXT) LIKE ? ESCAPE '\\'
                OR r.date_perception LIKE ? ESCAPE '\\'
                OR r.reference LIKE ? ESCAPE '\\'
                OR r.numero_fiche_arrivee LIKE ? ESCAPE '\\'
                OR r.designation_materiel LIKE ? ESCAPE '\\'
                OR r.numero_serie LIKE ? ESCAPE '\\'
                OR r.unite LIKE ? ESCAPE '\\'
                OR r.panne_signalee LIKE ? ESCAPE '\\'
                OR r.diagnostic_interne LIKE ? ESCAPE '\\'
                OR r.numero_fiche_diagnostic LIKE ? ESCAPE '\\'
                OR r.reference_reversement LIKE ? ESCAPE '\\'
                OR r.observation LIKE ? ESCAPE '\\')",
        );
        for _ in 0..12 {
            values.push(Value::Text(pattern.clone()));
        }
    }

    sql.push_str(" ORDER BY r.date_perception DESC, r.numero_ordre DESC, r.id DESC");
    if let Some(limit) = limit {
        sql.push_str(&format!(" LIMIT {limit}"));
    }

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(values.iter()), map_reparation)?;
    let mut reparations = Vec::new();
    for row in rows {
        reparations.push(row?);
    }
    Ok(reparations)
}

pub(crate) fn get_reparation_scoped(
    conn: &Connection,
    user: &AuthUser,
    id: i64,
) -> Result<Reparation, AppError> {
    let mut sql = format!("{REPARATION_SELECT} WHERE r.id = ?1");
    if !user.role.has_global_scope() {
        sql.push_str(" AND r.service_id = ?2");
    }
    let result = if user.role.has_global_scope() {
        conn.query_row(&sql, params![id], map_reparation)
    } else {
        let service_id = user
            .service_id
            .ok_or_else(|| AppError::forbidden("Aucun atelier n'est associé à votre compte."))?;
        conn.query_row(&sql, params![id, service_id], map_reparation)
    };
    match result {
        Ok(reparation) => Ok(reparation),
        Err(rusqlite::Error::QueryReturnedNoRows) => Err(AppError::not_found(
            "Ce dossier de réparation est introuvable ou n'appartient pas à votre atelier.",
        )),
        Err(err) => Err(err.into()),
    }
}

pub(crate) fn get_reparation_detail(
    conn: &Connection,
    user: &AuthUser,
    id: i64,
) -> Result<ReparationDetail, AppError> {
    let reparation = get_reparation_scoped(conn, user, id)?;
    let events = get_events(conn, id)?;
    Ok(ReparationDetail { reparation, events })
}

pub(crate) fn create_reparation_core(
    conn: &mut Connection,
    user: &AuthUser,
    payload: &ReparationPayload,
) -> Result<Reparation, AppError> {
    auth::ensure_write_access(user)?;
    let mut clean = clean_payload(payload)?;
    if !user.role.has_global_scope() {
        let own = user
            .service_id
            .ok_or_else(|| AppError::forbidden("Aucun atelier n'est associé à votre compte."))?;
        clean.service_id = own;
    }
    ensure_scope(user, clean.service_id)?;
    ensure_service(conn, clean.service_id)?;

    let numero_ordre = match clean.numero_ordre {
        Some(value) => {
            ensure_unique_ordre(conn, clean.service_id, value, None)?;
            value
        }
        None => next_numero_ordre(conn, clean.service_id)?,
    };

    let now = audit::now_iso();
    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO reparations (
            service_id, numero_ordre, date_perception, reference, numero_fiche_arrivee,
            designation_materiel, numero_serie, unite, panne_signalee, diagnostic_interne,
            nature_intervention, numero_fiche_diagnostic, date_envoi, situation_actuelle,
            date_reversement, reference_reversement, observation, created_by, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?19)",
        params![
            clean.service_id,
            numero_ordre,
            clean.date_perception,
            clean.reference,
            clean.numero_fiche_arrivee,
            clean.designation_materiel,
            clean.numero_serie,
            clean.unite,
            clean.panne_signalee,
            clean.diagnostic_interne,
            clean.nature_intervention,
            clean.numero_fiche_diagnostic,
            clean.date_envoi,
            clean.situation_actuelle,
            clean.date_reversement,
            clean.reference_reversement,
            clean.observation,
            user.id,
            now,
        ],
    )?;
    let id = tx.last_insert_rowid();

    insert_event(
        &tx,
        id,
        Some(user.id),
        "CREATION",
        None,
        clean.situation_actuelle.as_deref(),
        format!(
            "Réception du matériel « {} » (n° ordre {})",
            clean.designation_materiel, numero_ordre
        ),
    )?;

    audit::record_reparation(
        &tx,
        Some(user.id),
        "CREATE_REPARATION",
        Some(id),
        format!(
            "Création du dossier n° ordre {} « {} » (atelier #{})",
            numero_ordre, clean.designation_materiel, clean.service_id
        ),
    )?;

    let created = get_reparation_scoped(&tx, user, id)?;
    tx.commit()?;
    Ok(created)
}

#[tauri::command]
pub fn create_reparation(
    payload: ReparationPayload,
    state: State<'_, AppState>,
) -> Result<Reparation, AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_ready_user(&conn, &state.sessions)?;
    create_reparation_core(&mut conn, &user, &payload)
}

pub(crate) fn update_reparation_core(
    conn: &mut Connection,
    user: &AuthUser,
    payload: &ReparationPayload,
) -> Result<Reparation, AppError> {
    auth::ensure_write_access(user)?;
    let id = payload
        .id
        .ok_or_else(|| AppError::validation("L'identifiant du dossier est manquant."))?;
    let existing = get_reparation_scoped(conn, user, id)?;
    let mut clean = clean_payload(payload)?;
    if !user.role.has_global_scope() {
        clean.service_id = existing.service_id;
    }
    ensure_scope(user, clean.service_id)?;
    ensure_service(conn, clean.service_id)?;

    let numero_ordre = match clean.numero_ordre {
        Some(value) => {
            ensure_unique_ordre(conn, clean.service_id, value, Some(id))?;
            value
        }
        None => existing.numero_ordre,
    };

    let mut changes: Vec<&str> = Vec::new();
    if existing.service_id != clean.service_id {
        changes.push("atelier");
    }
    if existing.numero_ordre != numero_ordre {
        changes.push("n° ordre");
    }
    if existing.date_perception != clean.date_perception {
        changes.push("date perception");
    }
    if existing.reference != clean.reference {
        changes.push("référence");
    }
    if existing.numero_fiche_arrivee != clean.numero_fiche_arrivee {
        changes.push("n° fiche arrivée");
    }
    if existing.designation_materiel != clean.designation_materiel {
        changes.push("désignation");
    }
    if existing.numero_serie != clean.numero_serie {
        changes.push("n° série");
    }
    if existing.unite != clean.unite {
        changes.push("unité");
    }
    if existing.panne_signalee != clean.panne_signalee {
        changes.push("panne signalée");
    }
    if existing.diagnostic_interne != clean.diagnostic_interne {
        changes.push("diagnostic interne");
    }
    if existing.nature_intervention != clean.nature_intervention {
        changes.push("nature d'intervention");
    }
    if existing.numero_fiche_diagnostic != clean.numero_fiche_diagnostic {
        changes.push("n° fiche diagnostic");
    }
    if existing.date_envoi != clean.date_envoi {
        changes.push("date d'envoi");
    }
    if existing.situation_actuelle != clean.situation_actuelle {
        changes.push("situation actuelle");
    }
    if existing.date_reversement != clean.date_reversement {
        changes.push("date reversement");
    }
    if existing.reference_reversement != clean.reference_reversement {
        changes.push("référence reversement");
    }
    if existing.observation != clean.observation {
        changes.push("observation");
    }
    let diff = if changes.is_empty() {
        "aucun champ modifié".to_string()
    } else {
        format!("champs modifiés : {}", changes.join(", "))
    };

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE reparations SET
            service_id = ?1, numero_ordre = ?2, date_perception = ?3, reference = ?4,
            numero_fiche_arrivee = ?5, designation_materiel = ?6, numero_serie = ?7,
            unite = ?8, panne_signalee = ?9, diagnostic_interne = ?10,
            nature_intervention = ?11, numero_fiche_diagnostic = ?12, date_envoi = ?13,
            situation_actuelle = ?14, date_reversement = ?15,
            reference_reversement = ?16, observation = ?17, updated_at = ?18
         WHERE id = ?19",
        params![
            clean.service_id,
            numero_ordre,
            clean.date_perception,
            clean.reference,
            clean.numero_fiche_arrivee,
            clean.designation_materiel,
            clean.numero_serie,
            clean.unite,
            clean.panne_signalee,
            clean.diagnostic_interne,
            clean.nature_intervention,
            clean.numero_fiche_diagnostic,
            clean.date_envoi,
            clean.situation_actuelle,
            clean.date_reversement,
            clean.reference_reversement,
            clean.observation,
            audit::now_iso(),
            id,
        ],
    )?;

    insert_event(
        &tx,
        id,
        Some(user.id),
        "MODIFICATION",
        existing.situation_actuelle.as_deref(),
        clean.situation_actuelle.as_deref(),
        diff.clone(),
    )?;

    audit::record_reparation(
        &tx,
        Some(user.id),
        "UPDATE_REPARATION",
        Some(id),
        format!(
            "Modification du dossier n° ordre {} « {} » — {}",
            numero_ordre, clean.designation_materiel, diff
        ),
    )?;

    let updated = get_reparation_scoped(&tx, user, id)?;
    tx.commit()?;
    Ok(updated)
}

#[tauri::command]
pub fn update_reparation(
    payload: ReparationPayload,
    state: State<'_, AppState>,
) -> Result<Reparation, AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_ready_user(&conn, &state.sessions)?;
    update_reparation_core(&mut conn, &user, &payload)
}

pub(crate) fn delete_reparation_core(
    conn: &mut Connection,
    admin: &AuthUser,
    id: i64,
) -> Result<(), AppError> {
    if !admin.role.can_delete() {
        return Err(AppError::forbidden(
            "La suppression est réservée aux administrateurs.",
        ));
    }
    let existing = get_reparation_scoped(conn, admin, id)?;
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM reparations WHERE id = ?1", params![id])?;
    audit::record_reparation(
        &tx,
        Some(admin.id),
        "DELETE_REPARATION",
        Some(id),
        format!(
            "Suppression du dossier n° ordre {} « {} » (atelier {})",
            existing.numero_ordre, existing.designation_materiel, existing.service_nom
        ),
    )?;
    tx.commit()?;
    Ok(())
}

#[tauri::command]
pub fn delete_reparation(id: i64, state: State<'_, AppState>) -> Result<(), AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let admin = auth::require_admin(&conn, &state.sessions)?;
    delete_reparation_core(&mut conn, &admin, id)
}

/* -------------------------------------------------------------------------- */
/*                              Statistiques                                  */
/* -------------------------------------------------------------------------- */

fn service_reparation_stats(
    conn: &Connection,
    service_id: i64,
    nom: &str,
) -> Result<ReparationServiceStats, AppError> {
    let (total, repare, non_repare, instance, reforme, en_cours): (i64, i64, i64, i64, i64, i64) =
        conn.query_row(
            "SELECT COUNT(*),
                    COALESCE(SUM(situation_actuelle = 'REPARE'), 0),
                    COALESCE(SUM(situation_actuelle = 'NON_REPARE'), 0),
                    COALESCE(SUM(situation_actuelle = 'INSTANCE'), 0),
                    COALESCE(SUM(situation_actuelle = 'REFORME'), 0),
                    COALESCE(SUM(situation_actuelle IS NULL), 0)
             FROM reparations WHERE service_id = ?1",
            params![service_id],
            |row| {
                Ok((
                    row.get(0)?,
                    row.get(1)?,
                    row.get(2)?,
                    row.get(3)?,
                    row.get(4)?,
                    row.get(5)?,
                ))
            },
        )?;
    let taux = if total > 0 {
        (repare as f64 / total as f64) * 100.0
    } else {
        0.0
    };
    Ok(ReparationServiceStats {
        service_id,
        nom: nom.to_string(),
        total,
        repare,
        non_repare,
        instance,
        reforme,
        en_cours,
        taux_reparation: (taux * 10.0).round() / 10.0,
    })
}

pub(crate) fn reparation_stats(
    conn: &Connection,
    user: &AuthUser,
) -> Result<ReparationStats, AppError> {
    let mut stmt = conn.prepare("SELECT id, nom FROM services ORDER BY id")?;
    let rows = stmt.query_map([], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?))
    })?;
    let mut services: Vec<ReparationServiceStats> = Vec::new();
    for row in rows {
        let (id, nom) = row?;
        if !user.role.has_global_scope() && Some(id) != user.service_id {
            continue;
        }
        services.push(service_reparation_stats(conn, id, &nom)?);
    }
    let total: i64 = services.iter().map(|s| s.total).sum();
    let repare: i64 = services.iter().map(|s| s.repare).sum();
    let non_repare: i64 = services.iter().map(|s| s.non_repare).sum();
    let instance: i64 = services.iter().map(|s| s.instance).sum();
    let reforme: i64 = services.iter().map(|s| s.reforme).sum();
    let en_cours: i64 = services.iter().map(|s| s.en_cours).sum();
    let taux = if total > 0 {
        (repare as f64 / total as f64) * 100.0
    } else {
        0.0
    };
    let par_situation = vec![
        ReparationStatutRepartition { statut: "REPARE".into(), count: repare },
        ReparationStatutRepartition { statut: "NON_REPARE".into(), count: non_repare },
        ReparationStatutRepartition { statut: "INSTANCE".into(), count: instance },
        ReparationStatutRepartition { statut: "REFORME".into(), count: reforme },
        ReparationStatutRepartition { statut: "EN_COURS".into(), count: en_cours },
    ];
    Ok(ReparationStats {
        total,
        repare,
        non_repare,
        instance,
        reforme,
        en_cours,
        taux_reparation: (taux * 10.0).round() / 10.0,
        par_situation,
        services,
    })
}

/* -------------------------------------------------------------------------- */
/*                                   Export                                   */
/* -------------------------------------------------------------------------- */

fn csv_cell(value: &str) -> String {
    let neutralized = match value.chars().next() {
        Some('=') | Some('+') | Some('-') | Some('@') | Some('\t') | Some('\r') => {
            format!("'{value}")
        }
        _ => value.to_string(),
    };
    if neutralized.contains([';', '"', '\n', '\r']) {
        format!("\"{}\"", neutralized.replace('"', "\"\""))
    } else {
        neutralized
    }
}

fn slugify(value: &str) -> String {
    let slug: String = value
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let slug = slug.trim_matches('-').replace("--", "-");
    if slug.is_empty() {
        "reparations".to_string()
    } else {
        slug
    }
}

fn describe_export_scope(filters: &ReparationFilters, user: &AuthUser) -> String {
    let mut parts: Vec<String> = Vec::new();
    if user.role.has_global_scope() {
        parts.push(match filters.service_id {
            Some(id) => format!("atelier #{id}"),
            None => "tous ateliers".to_string(),
        });
    } else {
        parts.push(format!(
            "atelier {}",
            user.service_nom.as_deref().unwrap_or("—")
        ));
    }
    if let Some(situation) = filters.situation.as_deref().filter(|v| !v.trim().is_empty()) {
        parts.push(format!("situation={situation}"));
    }
    if let Some(nature) = filters.nature.as_deref().filter(|v| !v.trim().is_empty()) {
        parts.push(format!("nature={nature}"));
    }
    if let Some(search) = filters.search.as_deref().filter(|v| !v.trim().is_empty()) {
        let excerpt: String = search.chars().take(80).collect();
        parts.push(format!("recherche=\"{excerpt}\""));
    }
    if let Some(from) = filters.date_from.as_deref().filter(|v| !v.trim().is_empty()) {
        parts.push(format!("du {from}"));
    }
    if let Some(to) = filters.date_to.as_deref().filter(|v| !v.trim().is_empty()) {
        parts.push(format!("au {to}"));
    }
    parts.join(" ; ")
}

fn csv_row_values(r: &Reparation) -> Vec<String> {
    vec![
        r.numero_ordre.to_string(),
        r.date_perception.clone(),
        r.reference.clone(),
        r.numero_fiche_arrivee.clone(),
        r.designation_materiel.clone(),
        r.numero_serie.clone(),
        r.unite.clone(),
        r.panne_signalee.clone(),
        r.diagnostic_interne.clone(),
        if r.nature_intervention.as_deref() == Some("REPARATION") { "X".into() } else { String::new() },
        if r.nature_intervention.as_deref() == Some("CHANGEMENT_PIECE") { "X".into() } else { String::new() },
        r.numero_fiche_diagnostic.clone(),
        r.date_envoi.clone().unwrap_or_default(),
        if r.situation_actuelle.as_deref() == Some("REPARE") { "X".into() } else { String::new() },
        if r.situation_actuelle.as_deref() == Some("NON_REPARE") { "X".into() } else { String::new() },
        if r.situation_actuelle.as_deref() == Some("INSTANCE") { "X".into() } else { String::new() },
        if r.situation_actuelle.as_deref() == Some("REFORME") { "X".into() } else { String::new() },
        r.date_reversement.clone().unwrap_or_default(),
        r.reference_reversement.clone(),
        r.observation.clone(),
    ]
}

pub(crate) fn export_csv_bytes(
    conn: &Connection,
    user: &AuthUser,
    filters: &ReparationFilters,
) -> Result<(Vec<u8>, usize, String), AppError> {
    let reparations = query_reparations(conn, user, filters, None)?;
    let mut content = String::from("\u{feff}");
    content.push_str(&EXCEL_HEADERS.iter().map(|h| csv_cell(h)).collect::<Vec<_>>().join(";"));
    content.push('\n');
    for r in &reparations {
        let values = csv_row_values(r);
        content.push_str(
            &values
                .iter()
                .map(|value| csv_cell(value))
                .collect::<Vec<_>>()
                .join(";"),
        );
        content.push('\n');
    }
    let scope = if user.role.has_global_scope() {
        "tous-ateliers".to_string()
    } else {
        slugify(user.service_nom.as_deref().unwrap_or("atelier"))
    };
    let filename = format!(
        "suivi_reparations_{}_{}.csv",
        scope,
        Local::now().format("%Y%m%d_%H%M%S")
    );
    let count = reparations.len();
    audit::record_reparation(
        conn,
        Some(user.id),
        "EXPORT_REPARATIONS_CSV",
        None,
        format!(
            "Export CSV de {count} réparation(s) — {}",
            describe_export_scope(filters, user)
        ),
    )?;
    Ok((content.into_bytes(), count, filename))
}

#[tauri::command]
pub fn export_reparations_csv(
    filters: Option<ReparationFilters>,
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<ExportResult, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_ready_user(&conn, &state.sessions)?;
    let filters = filters.unwrap_or_default();
    let (bytes, count, filename) = export_csv_bytes(&conn, &user, &filters)?;
    let target_dir: PathBuf = app
        .path()
        .download_dir()
        .or_else(|_| app.path().app_data_dir())
        .unwrap_or_else(|_| std::env::temp_dir());
    fs::create_dir_all(&target_dir)?;
    let path = target_dir.join(filename);
    fs::write(&path, bytes)?;
    Ok(ExportResult {
        path: path.to_string_lossy().to_string(),
        count,
    })
}

pub(crate) fn export_excel_bytes(
    conn: &Connection,
    user: &AuthUser,
    filters: &ReparationFilters,
) -> Result<(Vec<u8>, usize, String), AppError> {
    use rust_xlsxwriter::{
        Color, ExcelDateTime, Format, FormatAlign, FormatBorder, Workbook,
    };

    let reparations = query_reparations(conn, user, filters, None)?;
    let mut workbook = Workbook::new();
    let worksheet = workbook.add_worksheet();
    worksheet.set_name("RENS OFFS PAMS")?;

    let header_format = Format::new()
        .set_bold()
        .set_font_color(Color::White)
        .set_background_color(Color::RGB(0x1F2937))
        .set_border(FormatBorder::Thin)
        .set_align(FormatAlign::Center)
        .set_align(FormatAlign::VerticalCenter)
        .set_text_wrap();
    let body_format = Format::new()
        .set_border(FormatBorder::Thin)
        .set_align(FormatAlign::VerticalCenter)
        .set_text_wrap();
    let center_format = Format::new()
        .set_border(FormatBorder::Thin)
        .set_align(FormatAlign::Center)
        .set_align(FormatAlign::VerticalCenter);
    let date_format = Format::new()
        .set_border(FormatBorder::Thin)
        .set_align(FormatAlign::Center)
        .set_align(FormatAlign::VerticalCenter)
        .set_num_format("DD/MM/YYYY");

    // Largeurs reprises à l'identique du classeur officiel « SUIVI REPARATIONS ATELIER ».
    let widths: [f64; 20] = [
        12.29, 27.57, 27.57, 27.57, 26.29, 20.57, 22.14, 14.71, 18.0, 19.14, 25.71, 28.57,
        31.57, 37.43, 37.43, 37.43, 37.43, 37.43, 37.43, 35.43,
    ];
    for (col, width) in widths.iter().enumerate() {
        worksheet.set_column_width(col as u16, *width)?;
    }
    worksheet.set_zoom(70);

    // En-têtes sur 3 lignes fusionnées comme le modèle officiel.
    let top_headers: [(u16, u16, &str); 16] = [
        (0, 0, "N°ORDRE"),
        (1, 1, "DATE PERCEPTION"),
        (2, 2, "REFERENCE"),
        (3, 3, "N° FICHE ARRIVEE"),
        (4, 4, "DESIGNATION  MAT"),
        (5, 5, "N°SERIE"),
        (6, 6, "UNTE"),
        (7, 7, "PANNE SIGNALER"),
        (8, 8, "DIAGNOSTIC INTERNE"),
        (9, 10, "NATURE D'INTERVENTION"),
        (11, 12, "FICHE DIAGNOSTIC"),
        (13, 16, "SITUATION ACTUELLE"),
        (17, 17, "DATE REVERSMENT"),
        (18, 18, "REFERENCE"),
        (19, 19, "OBSERVATION"),
        (0, 0, ""),
    ];
    for (first_col, last_col, label) in top_headers {
        if label.is_empty() {
            continue;
        }
        if first_col == last_col {
            worksheet.merge_range(1, first_col, 3, last_col, label, &header_format)?;
        } else {
            worksheet.merge_range(1, first_col, 1, last_col, label, &header_format)?;
        }
    }
    let sub_headers: [(u32, u16, u16, &str); 8] = [
        (2, 9, 9, "REPARATION"),
        (2, 10, 10, "CHANGEMENT PIECE"),
        (2, 11, 11, "N° FICHE DIAGNOSTIC"),
        (2, 12, 12, "DATE D'ENVOI"),
        (2, 13, 13, "REPARER"),
        (2, 14, 14, "NON REPARER"),
        (2, 15, 15, "INSTANCE"),
        (2, 16, 16, "REFORME"),
    ];
    for (row, col, _merged, label) in sub_headers {
        worksheet.merge_range(row, col, 3, col, label, &header_format)?;
    }
    for r in 0..4u32 {
        worksheet.set_row_height(r, if r == 0 { 12.0 } else { 26.0 })?;
    }
    // Ligne 0 (Excel ligne 1) volontairement vide, en-têtes à partir de la ligne 2.
    worksheet.set_freeze_panes(4, 6)?;

    let excel_date = |value: &str| -> Option<ExcelDateTime> {
        NaiveDate::parse_from_str(value.trim(), "%Y-%m-%d")
            .ok()
            .map(|d| ExcelDateTime::from_ymd(d.year() as u16, d.month() as u8, d.day() as u8))
            .and_then(Result::ok)
    };

    for (index, r) in reparations.iter().enumerate() {
        let row = index as u32 + 4;
        let values = csv_row_values(r);
        for (col, value) in values.iter().enumerate() {
            let format = if matches!(col, 1 | 12 | 17) {
                &date_format
            } else if matches!(col, 0 | 9 | 10 | 13 | 14 | 15 | 16) {
                &center_format
            } else {
                &body_format
            };
            if matches!(col, 1 | 12 | 17) && !value.is_empty() {
                if let Some(date) = excel_date(value) {
                    worksheet.write_datetime_with_format(row, col as u16, &date, format)?;
                    continue;
                }
            }
            worksheet.write_string_with_format(row, col as u16, value.as_str(), format)?;
        }
    }

    if !reparations.is_empty() {
        worksheet.autofilter(3, 0, (reparations.len() + 4) as u32, 19)?;
    }

    let scope = if user.role.has_global_scope() {
        "tous-ateliers".to_string()
    } else {
        slugify(user.service_nom.as_deref().unwrap_or("atelier"))
    };
    let filename = format!(
        "suivi_reparations_{}_{}.xlsx",
        scope,
        Local::now().format("%Y%m%d_%H%M%S")
    );
    let bytes = workbook.save_to_buffer()?;
    let count = reparations.len();
    audit::record_reparation(
        conn,
        Some(user.id),
        "EXPORT_REPARATIONS_EXCEL",
        None,
        format!(
            "Export Excel de {count} réparation(s) — {}",
            describe_export_scope(filters, user)
        ),
    )?;
    Ok((bytes, count, filename))
}

#[tauri::command]
pub fn export_reparations_excel(
    filters: Option<ReparationFilters>,
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<ExportResult, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_ready_user(&conn, &state.sessions)?;
    let filters = filters.unwrap_or_default();
    let (bytes, count, filename) = export_excel_bytes(&conn, &user, &filters)?;
    let target_dir: PathBuf = app
        .path()
        .download_dir()
        .or_else(|_| app.path().app_data_dir())
        .unwrap_or_else(|_| std::env::temp_dir());
    fs::create_dir_all(&target_dir)?;
    let path = target_dir.join(filename);
    fs::write(&path, bytes)?;
    Ok(ExportResult {
        path: path.to_string_lossy().to_string(),
        count,
    })
}

/* -------------------------------------------------------------------------- */
/*                                Import Excel                                */
/* -------------------------------------------------------------------------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum ColRole {
    NumeroOrdre,
    DatePerception,
    Reference,
    FicheArrivee,
    Designation,
    Serie,
    Unite,
    Panne,
    Diagnostic,
    NatureReparation,
    NatureChangement,
    FicheDiagnostic,
    DateEnvoi,
    SituationRepare,
    SituationNonRepare,
    SituationInstance,
    SituationReforme,
    SituationText,
    DateReversement,
    ReferenceReversement,
    Observation,
}

fn normalize_header(value: &str) -> String {
    let mut out = String::new();
    for ch in value.chars() {
        let lower = ch.to_lowercase().next().unwrap_or(ch);
        let mapped = match lower {
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'à' | 'â' | 'ä' => 'a',
            'î' | 'ï' => 'i',
            'ô' | 'ö' => 'o',
            'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            '°' => ' ',
            other => other,
        };
        if mapped.is_ascii_alphanumeric() {
            out.push(mapped.to_ascii_uppercase());
        } else {
            out.push(' ');
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn norm_date(value: &str) -> Option<String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return None;
    }
    if let Ok(date) = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d") {
        return Some(date.format("%Y-%m-%d").to_string());
    }
    // Formats français usuels (JJ/MM/AAAA, JJ-MM-AAAA, JJ.MM.AAAA).
    let normalized = trimmed.replace(['.', '-'], "/");
    if let Ok(date) = NaiveDate::parse_from_str(&normalized, "%d/%m/%Y") {
        return Some(date.format("%Y-%m-%d").to_string());
    }
    if let Ok(date) = NaiveDate::parse_from_str(&normalized, "%d/%m/%y") {
        return Some(date.format("%Y-%m-%d").to_string());
    }
    // Numéro de série Excel (ex. 45942).
    if let Ok(serial) = trimmed.parse::<f64>() {
        if (1.0..=2958465.0).contains(&serial) {
            let days = serial.floor() as u64;
            let base = NaiveDate::from_ymd_opt(1899, 12, 30)?;
            if let Some(date) = base.checked_add_days(Days::new(days)) {
                return Some(date.format("%Y-%m-%d").to_string());
            }
        }
    }
    None
}

static HEADER_ROLES: &[(&str, ColRole)] = &[
    ("N ORDRE", ColRole::NumeroOrdre),
    ("NUMERO ORDRE", ColRole::NumeroOrdre),
    ("NO ORDRE", ColRole::NumeroOrdre),
    ("DATE PERCEPTION", ColRole::DatePerception),
    ("DATE RECEPTION", ColRole::DatePerception),
    ("N FICHE ARRIVEE", ColRole::FicheArrivee),
    ("FICHE ARRIVEE", ColRole::FicheArrivee),
    ("DESIGNATION MAT", ColRole::Designation),
    ("DESIGNATION MATERIEL", ColRole::Designation),
    ("DESIGNATION", ColRole::Designation),
    ("N SERIE", ColRole::Serie),
    ("NUMERO SERIE", ColRole::Serie),
    ("SERIE", ColRole::Serie),
    ("UNTE", ColRole::Unite),
    ("UNITE", ColRole::Unite),
    ("PANNE SIGNALER", ColRole::Panne),
    ("PANNE SIGNALEE", ColRole::Panne),
    ("PANNE DECLAREE", ColRole::Panne),
    ("DIAGNOSTIC INTERNE", ColRole::Diagnostic),
    ("CHANGEMENT PIECE", ColRole::NatureChangement),
    ("REPARATION", ColRole::NatureReparation),
    ("N FICHE DIAGNOSTIC", ColRole::FicheDiagnostic),
    ("FICHE DIAGNOSTIC", ColRole::FicheDiagnostic),
    ("DATE D ENVOI", ColRole::DateEnvoi),
    ("NON REPARER", ColRole::SituationNonRepare),
    ("REPARER", ColRole::SituationRepare),
    ("SITUATION ACTUELLE", ColRole::SituationText),
    ("INSTANCE", ColRole::SituationInstance),
    ("REFORME", ColRole::SituationReforme),
    ("DATE REVERSMENT", ColRole::DateReversement),
    ("DATE REVERSEMENT", ColRole::DateReversement),
    ("OBSERVATION", ColRole::Observation),
];

fn header_role(value: &str, ref_seen: &mut bool) -> Option<ColRole> {
    let normalized = normalize_header(value);
    if normalized.is_empty() {
        return None;
    }
    if normalized == "REFERENCE" {
        if *ref_seen {
            return Some(ColRole::ReferenceReversement);
        }
        *ref_seen = true;
        return Some(ColRole::Reference);
    }
    for (name, role) in HEADER_ROLES {
        if normalized == *name {
            return Some(*role);
        }
    }
    None
}

fn official_role(col: usize) -> Option<ColRole> {
    match col {
        0 => Some(ColRole::NumeroOrdre),
        1 => Some(ColRole::DatePerception),
        2 => Some(ColRole::Reference),
        3 => Some(ColRole::FicheArrivee),
        4 => Some(ColRole::Designation),
        5 => Some(ColRole::Serie),
        6 => Some(ColRole::Unite),
        7 => Some(ColRole::Panne),
        8 => Some(ColRole::Diagnostic),
        9 => Some(ColRole::NatureReparation),
        10 => Some(ColRole::NatureChangement),
        11 => Some(ColRole::FicheDiagnostic),
        12 => Some(ColRole::DateEnvoi),
        13 => Some(ColRole::SituationRepare),
        14 => Some(ColRole::SituationNonRepare),
        15 => Some(ColRole::SituationInstance),
        16 => Some(ColRole::SituationReforme),
        17 => Some(ColRole::DateReversement),
        18 => Some(ColRole::ReferenceReversement),
        19 => Some(ColRole::Observation),
        _ => None,
    }
}

fn parse_csv(content: &str) -> Vec<Vec<String>> {
    let content = content.trim_start_matches('\u{feff}');
    let first_line = content.lines().find(|l| !l.trim().is_empty()).unwrap_or("");
    let semicolons = first_line.matches(';').count();
    let commas = first_line.matches(',').count();
    let tabs = first_line.matches('\t').count();
    let delimiter = if semicolons >= commas && semicolons >= tabs {
        ';'
    } else if tabs > commas {
        '\t'
    } else {
        ','
    };
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut row: Vec<String> = Vec::new();
    let mut cell = String::new();
    let mut in_quotes = false;
    let mut chars = content.chars().peekable();
    while let Some(ch) = chars.next() {
        if in_quotes {
            if ch == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    cell.push('"');
                } else {
                    in_quotes = false;
                }
            } else {
                cell.push(ch);
            }
            continue;
        }
        match ch {
            '"' => in_quotes = true,
            c if c == delimiter => {
                row.push(std::mem::take(&mut cell));
            }
            '\r' => {}
            '\n' => {
                row.push(std::mem::take(&mut cell));
                rows.push(std::mem::take(&mut row));
            }
            other => cell.push(other),
        }
    }
    if !cell.is_empty() || !row.is_empty() {
        row.push(cell);
        rows.push(row);
    }
    rows
}

fn cell_to_text(cell: &Data) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(s) => s.trim().to_string(),
        Data::Int(i) => i.to_string(),
        Data::Float(f) => {
            if (f.fract()).abs() < f64::EPSILON {
                format!("{}", *f as i64)
            } else {
                f.to_string()
            }
        }
        Data::Bool(b) => if *b { "X".into() } else { String::new() },
        Data::DateTime(dt) => {
            let (y, m, d, _, _, _, _) = dt.to_ymd_hms_milli();
            format!("{y:04}-{m:02}-{d:02}")
        }
        Data::DateTimeIso(s) => s.chars().take(10).collect(),
        Data::DurationIso(s) => s.clone(),
        Data::Error(_) => String::new(),
    }
}

fn read_rows(file_name: &str, bytes: &[u8]) -> Result<Vec<Vec<String>>, AppError> {
    let lower = file_name.to_lowercase();
    if lower.ends_with(".csv") || lower.ends_with(".txt") {
        let text = String::from_utf8(bytes.to_vec()).map_err(|_| {
            AppError::validation("Le fichier CSV doit être encodé en UTF-8.")
        })?;
        return Ok(parse_csv(&text));
    }
    if !(lower.ends_with(".xlsx") || lower.ends_with(".xls") || lower.ends_with(".xlsb")) {
        return Err(AppError::validation(
            "Format non pris en charge. Utilisez un fichier .xlsx, .xls ou .csv.",
        ));
    }
    let cursor = Cursor::new(bytes.to_vec());
    let mut workbook = open_workbook_auto_from_rs(cursor)
        .map_err(|_| AppError::validation("Impossible de lire le classeur Excel."))?;
    let range = workbook
        .worksheet_range_at(0)
        .ok_or_else(|| AppError::validation("Le classeur Excel ne contient aucune feuille."))?
        .map_err(|_| AppError::validation("Feuille Excel illisible."))?;
    Ok(range
        .rows()
        .map(|row| row.iter().map(cell_to_text).collect())
        .collect())
}

struct ParsedImport {
    columns_detected: Vec<String>,
    rows: Vec<ParsedRow>,
    errors: Vec<ReparationImportIssue>,
    duplicates: Vec<ReparationImportIssue>,
    total_rows: i64,
}

struct ParsedRow {
    row_number: i64,
    payload: ReparationPayload,
}

fn build_roles(rows: &[Vec<String>]) -> Result<(Vec<(usize, ColRole)>, usize, Vec<String>), AppError> {
    let header_index = rows
        .iter()
        .position(|row| {
            let norms: Vec<String> = row.iter().map(|c| normalize_header(c)).collect();
            let has_ordre = norms.iter().any(|n| n.contains("ORDRE"));
            let has_perception = norms.iter().any(|n| n.contains("PERCEPTION"));
            has_ordre && has_perception
        })
        .or_else(|| {
            rows.iter().position(|row| {
                let norms: Vec<String> = row.iter().map(|c| normalize_header(c)).collect();
                let hits = norms
                    .iter()
                    .filter(|n| header_role(n, &mut false).is_some() || *n == "REFERENCE")
                    .count();
                hits >= 3
            })
        })
        .ok_or_else(|| {
            AppError::validation(
                "En-têtes introuvables : le fichier doit contenir les colonnes du modèle (N°ORDRE, DATE PERCEPTION, DESIGNATION MAT…).",
            )
        })?;

    let header = &rows[header_index];
    let official = header
        .iter()
        .enumerate()
        .any(|(i, c)| i == 0 && normalize_header(c).contains("ORDRE"))
        && header
            .iter()
            .enumerate()
            .any(|(i, c)| i == 1 && normalize_header(c).contains("PERCEPTION"));

    let mut roles: Vec<(usize, ColRole)> = Vec::new();
    let mut columns_detected: Vec<String> = Vec::new();
    let mut data_start = header_index + 1;

    if official {
        // Détecte une éventuelle ligne de sous-en-têtes (J/K, L/M, N/O/P/Q).
        let has_sub = rows
            .get(header_index + 1)
            .map(|row| {
                row.iter().any(|c| {
                    let n = normalize_header(c);
                    n == "REPARATION" || n == "CHANGEMENT PIECE" || n == "REPARER"
                })
            })
            .unwrap_or(false);
        if has_sub {
            data_start = header_index + 2;
        }
        for col in 0..header.len().max(20) {
            if let Some(role) = official_role(col) {
                roles.push((col, role));
            }
        }
        columns_detected = EXCEL_HEADERS.iter().map(|h| h.to_string()).collect();
    } else {
        let mut ref_seen = false;
        for (col, label) in header.iter().enumerate() {
            if let Some(role) = header_role(label, &mut ref_seen) {
                roles.push((col, role));
                columns_detected.push(label.trim().to_string());
            }
        }
    }

    if roles.is_empty() {
        return Err(AppError::validation(
            "Aucune colonne reconnue dans le fichier fourni.",
        ));
    }
    Ok((roles, data_start, columns_detected))
}

fn parse_import(
    conn: &Connection,
    service_id: i64,
    rows: Vec<Vec<String>>,
) -> Result<ParsedImport, AppError> {
    let (roles, data_start, columns_detected) = build_roles(&rows)?;

    let mut existing_orders: HashSet<i64> = HashSet::new();
    {
        let mut stmt = conn.prepare("SELECT numero_ordre FROM reparations WHERE service_id = ?1")?;
        let iter = stmt.query_map(params![service_id], |row| row.get::<_, i64>(0))?;
        for value in iter {
            existing_orders.insert(value?);
        }
    }
    let mut seen_orders: HashSet<i64> = HashSet::new();

    let mut parsed_rows = Vec::new();
    let mut errors = Vec::new();
    let mut duplicates = Vec::new();
    let mut total_rows: i64 = 0;

    // Les cellules utiles sont limitées à 40 colonnes pour éviter un abus.
    for (idx, row) in rows.iter().enumerate().skip(data_start) {
        let row_number = idx as i64 + 1;
        let mut cells: HashMap<ColRole, String> = HashMap::new();
        for (col, role) in &roles {
            if let Some(value) = row.get(*col) {
                let trimmed = value.trim();
                if !trimmed.is_empty() {
                    let selected = matches!(
                        role,
                        ColRole::NatureReparation
                            | ColRole::NatureChangement
                            | ColRole::SituationRepare
                            | ColRole::SituationNonRepare
                            | ColRole::SituationInstance
                            | ColRole::SituationReforme
                    );
                    if selected {
                        let norm = normalize_header(trimmed);
                        if norm != "0" && norm != "NON" && norm != "NO" && norm != "N" && norm != "-" {
                            cells.insert(*role, trimmed.to_string());
                        }
                    } else {
                        cells.insert(*role, trimmed.to_string());
                    }
                }
            }
        }
        if cells.is_empty() {
            continue;
        }
        total_rows += 1;

        let get = |role: ColRole| -> String { cells.get(&role).cloned().unwrap_or_default() };

        let mut row_error: Option<String> = None;
        let numero_ordre = match get(ColRole::NumeroOrdre) {
            value if value.trim().is_empty() => None,
            value => match value.trim().parse::<i64>() {
                Ok(number) if number > 0 => Some(number),
                _ => {
                    row_error = Some(format!("N°ORDRE invalide : « {value} »."));
                    None
                }
            },
        };

        let date_raw = get(ColRole::DatePerception);
        let date_perception = if date_raw.trim().is_empty() {
            row_error.get_or_insert_with(|| "DATE PERCEPTION manquante.".to_string());
            String::new()
        } else {
            match norm_date(&date_raw) {
                Some(date) => date,
                None => {
                    row_error.get_or_insert_with(|| {
                        format!("DATE PERCEPTION invalide : « {date_raw} ».")
                    });
                    String::new()
                }
            }
        };

        let designation = get(ColRole::Designation);
        if designation.trim().is_empty() {
            row_error.get_or_insert_with(|| "DESIGNATION MAT manquante.".to_string());
        }

        let date_envoi_raw = get(ColRole::DateEnvoi);
        let date_envoi = if date_envoi_raw.trim().is_empty() {
            None
        } else {
            match norm_date(&date_envoi_raw) {
                Some(date) => Some(date),
                None => {
                    row_error.get_or_insert_with(|| {
                        format!("DATE D'ENVOI invalide : « {date_envoi_raw} ».")
                    });
                    None
                }
            }
        };
        let date_reversement_raw = get(ColRole::DateReversement);
        let date_reversement = if date_reversement_raw.trim().is_empty() {
            None
        } else {
            match norm_date(&date_reversement_raw) {
                Some(date) => Some(date),
                None => {
                    row_error.get_or_insert_with(|| {
                        format!("DATE REVERSMENT invalide : « {date_reversement_raw} ».")
                    });
                    None
                }
            }
        };

        let nature_reparation = !get(ColRole::NatureReparation).is_empty();
        let nature_changement = !get(ColRole::NatureChangement).is_empty();
        let nature_intervention = if nature_reparation && nature_changement {
            row_error.get_or_insert_with(|| {
                "Nature d'intervention ambiguë : REPARATION et CHANGEMENT PIECE sont cochés."
                    .to_string()
            });
            None
        } else if nature_reparation {
            Some("REPARATION".to_string())
        } else if nature_changement {
            Some("CHANGEMENT_PIECE".to_string())
        } else {
            None
        };

        let mut situations: Vec<&str> = Vec::new();
        if !get(ColRole::SituationRepare).is_empty() {
            situations.push("REPARE");
        }
        if !get(ColRole::SituationNonRepare).is_empty() {
            situations.push("NON_REPARE");
        }
        if !get(ColRole::SituationInstance).is_empty() {
            situations.push("INSTANCE");
        }
        if !get(ColRole::SituationReforme).is_empty() {
            situations.push("REFORME");
        }
        let situation_text = get(ColRole::SituationText);
        if !situation_text.trim().is_empty() && situations.is_empty() {
            let normalized = normalize_header(&situation_text);
            let mapped = match normalized.as_str() {
                "REPARE" | "REPARER" => Some("REPARE"),
                "NON REPARE" | "NON REPARER" => Some("NON_REPARE"),
                "INSTANCE" => Some("INSTANCE"),
                "REFORME" => Some("REFORME"),
                _ => None,
            };
            match mapped {
                Some(value) => situations.push(value),
                None => {
                    row_error.get_or_insert_with(|| {
                        format!("Situation actuelle invalide : « {situation_text} ».")
                    });
                }
            }
        }
        let situation_actuelle = if situations.len() > 1 {
            row_error.get_or_insert_with(|| {
                "Situation actuelle ambiguë : plusieurs colonnes sont cochées.".to_string()
            });
            None
        } else {
            situations.first().map(|value| value.to_string())
        };

        if let Some(message) = row_error {
            errors.push(ReparationImportIssue {
                row: row_number,
                message,
            });
            continue;
        }

        if let Some(number) = numero_ordre {
            if existing_orders.contains(&number) {
                duplicates.push(ReparationImportIssue {
                    row: row_number,
                    message: format!(
                        "Ligne {row_number} : n° ordre {number} déjà présent dans cet atelier."
                    ),
                });
                continue;
            }
            if !seen_orders.insert(number) {
                duplicates.push(ReparationImportIssue {
                    row: row_number,
                    message: format!(
                        "Ligne {row_number} : n° ordre {number} présent plusieurs fois dans le fichier."
                    ),
                });
                continue;
            }
        }

        let payload = ReparationPayload {
            id: None,
            service_id,
            numero_ordre,
            date_perception,
            reference: text_or_empty(&get(ColRole::Reference), 150, "Référence")
                .unwrap_or_default(),
            numero_fiche_arrivee: text_or_empty(
                &get(ColRole::FicheArrivee),
                150,
                "N° fiche arrivée",
            )
            .unwrap_or_default(),
            designation_materiel: designation.trim().to_string(),
            numero_serie: text_or_empty(&get(ColRole::Serie), 150, "N° série").unwrap_or_default(),
            unite: text_or_empty(&get(ColRole::Unite), 50, "Unité").unwrap_or_default(),
            panne_signalee: text_or_empty(&get(ColRole::Panne), 4000, "Panne signalée")
                .unwrap_or_default(),
            diagnostic_interne: text_or_empty(
                &get(ColRole::Diagnostic),
                4000,
                "Diagnostic interne",
            )
            .unwrap_or_default(),
            nature_intervention,
            numero_fiche_diagnostic: text_or_empty(
                &get(ColRole::FicheDiagnostic),
                150,
                "N° fiche diagnostic",
            )
            .unwrap_or_default(),
            date_envoi,
            situation_actuelle,
            date_reversement,
            reference_reversement: text_or_empty(
                &get(ColRole::ReferenceReversement),
                200,
                "Référence reversement",
            )
            .unwrap_or_default(),
            observation: text_or_empty(&get(ColRole::Observation), 4000, "Observation")
                .unwrap_or_default(),
        };
        // Contrôle de cohérence final via la même validation que la saisie.
        let mut payload = payload;
        if let Err(err) = clean_payload(&payload) {
            errors.push(ReparationImportIssue {
                row: row_number,
                message: format!("Ligne {row_number} : {}", err.message),
            });
            continue;
        }
        if payload.numero_ordre.is_none() {
            payload.numero_ordre = None;
        }
        parsed_rows.push(ParsedRow {
            row_number,
            payload,
        });
    }

    if total_rows == 0 {
        return Err(AppError::validation(
            "Le fichier ne contient aucune ligne de données.",
        ));
    }

    Ok(ParsedImport {
        columns_detected,
        rows: parsed_rows,
        errors,
        duplicates,
        total_rows,
    })
}

fn resolve_import_service(
    conn: &Connection,
    user: &AuthUser,
    requested: Option<i64>,
) -> Result<(i64, String), AppError> {
    let service_id = if user.role.has_global_scope() {
        requested.ok_or_else(|| {
            AppError::validation("Sélectionnez l'atelier de destination de l'import.")
        })?
    } else {
        let own = user
            .service_id
            .ok_or_else(|| AppError::forbidden("Aucun atelier n'est associé à votre compte."))?;
        if let Some(value) = requested {
            if value != own {
                return Err(AppError::forbidden(
                    "Vous ne pouvez importer que dans les réparations de votre atelier.",
                ));
            }
        }
        own
    };
    ensure_service(conn, service_id)?;
    let nom: String = conn.query_row(
        "SELECT nom FROM services WHERE id = ?1",
        params![service_id],
        |row| row.get(0),
    )?;
    Ok((service_id, nom))
}

pub(crate) fn preview_import_core(
    conn: &Connection,
    user: &AuthUser,
    requested_service: Option<i64>,
    file_name: &str,
    bytes: &[u8],
) -> Result<ReparationImportPreview, AppError> {
    auth::ensure_write_access(user)?;
    let (service_id, service_nom) = resolve_import_service(conn, user, requested_service)?;
    let rows = read_rows(file_name, bytes)?;
    let parsed = parse_import(conn, service_id, rows)?;
    let valid_rows = parsed.rows.len() as i64;
    let preview_rows = parsed
        .rows
        .iter()
        .take(50)
        .map(|item| ReparationImportPreviewRow {
            numero_ordre: item.payload.numero_ordre,
            date_perception: item.payload.date_perception.clone(),
            reference: item.payload.reference.clone(),
            numero_fiche_arrivee: item.payload.numero_fiche_arrivee.clone(),
            designation_materiel: item.payload.designation_materiel.clone(),
            numero_serie: item.payload.numero_serie.clone(),
            unite: item.payload.unite.clone(),
            panne_signalee: item.payload.panne_signalee.clone(),
            diagnostic_interne: item.payload.diagnostic_interne.clone(),
            nature_intervention: item.payload.nature_intervention.clone(),
            numero_fiche_diagnostic: item.payload.numero_fiche_diagnostic.clone(),
            date_envoi: item.payload.date_envoi.clone(),
            situation_actuelle: item.payload.situation_actuelle.clone(),
            date_reversement: item.payload.date_reversement.clone(),
            reference_reversement: item.payload.reference_reversement.clone(),
            observation: item.payload.observation.clone(),
        })
        .collect();
    Ok(ReparationImportPreview {
        file_name: file_name.to_string(),
        service_id,
        service_nom,
        columns_detected: parsed.columns_detected,
        total_rows: parsed.total_rows,
        valid_rows,
        duplicate_rows: parsed.duplicates.len() as i64,
        error_rows: parsed.errors.len() as i64,
        errors: parsed.errors,
        duplicates: parsed.duplicates,
        rows: preview_rows,
    })
}

pub(crate) fn import_core(
    conn: &mut Connection,
    user: &AuthUser,
    requested_service: Option<i64>,
    file_name: &str,
    bytes: &[u8],
) -> Result<ReparationImportReport, AppError> {
    auth::ensure_write_access(user)?;
    let (service_id, service_nom) = resolve_import_service(conn, user, requested_service)?;
    let rows = read_rows(file_name, bytes)?;
    let parsed = parse_import(conn, service_id, rows)?;
    let total_rows = parsed.total_rows;
    let skipped_duplicates = parsed.duplicates.len() as i64;
    let skipped_errors = parsed.errors.len() as i64;
    let now = audit::now_iso();

    let tx = conn.transaction()?;
    let mut existing_orders: HashSet<i64> = HashSet::new();
    {
        let mut stmt = tx.prepare("SELECT numero_ordre FROM reparations WHERE service_id = ?1")?;
        let rows = stmt.query_map(params![service_id], |row| row.get::<_, i64>(0))?;
        for value in rows {
            existing_orders.insert(value?);
        }
    }
    let reserved: HashSet<i64> = parsed
        .rows
        .iter()
        .filter_map(|item| item.payload.numero_ordre)
        .collect();
    let mut next_auto: i64 = existing_orders.iter().copied().max().unwrap_or(0);
    let mut imported = 0i64;
    for item in &parsed.rows {
        let numero_ordre = match item.payload.numero_ordre {
            Some(value) => value,
            None => loop {
                next_auto += 1;
                if !existing_orders.contains(&next_auto) && !reserved.contains(&next_auto) {
                    break next_auto;
                }
            },
        };
        let cleaned = clean_payload(&item.payload).map_err(|err| {
            AppError::validation(format!(
                "Ligne {} : {}",
                item.row_number, err.message
            ))
        })?;
        tx.execute(
            "INSERT INTO reparations (
                service_id, numero_ordre, date_perception, reference, numero_fiche_arrivee,
                designation_materiel, numero_serie, unite, panne_signalee, diagnostic_interne,
                nature_intervention, numero_fiche_diagnostic, date_envoi, situation_actuelle,
                date_reversement, reference_reversement, observation, created_by, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?19)",
            params![
                service_id,
                numero_ordre,
                cleaned.date_perception,
                cleaned.reference,
                cleaned.numero_fiche_arrivee,
                cleaned.designation_materiel,
                cleaned.numero_serie,
                cleaned.unite,
                cleaned.panne_signalee,
                cleaned.diagnostic_interne,
                cleaned.nature_intervention,
                cleaned.numero_fiche_diagnostic,
                cleaned.date_envoi,
                cleaned.situation_actuelle,
                cleaned.date_reversement,
                cleaned.reference_reversement,
                cleaned.observation,
                user.id,
                now,
            ],
        )?;
        let id = tx.last_insert_rowid();
        insert_event(
            &tx,
            id,
            Some(user.id),
            "IMPORT",
            None,
            cleaned.situation_actuelle.as_deref(),
            format!(
                "Import Excel (ligne {}) : « {} » n° ordre {}",
                item.row_number, cleaned.designation_materiel, numero_ordre
            ),
        )?;
        imported += 1;
    }
    audit::record_reparation(
        &tx,
        Some(user.id),
        "IMPORT_REPARATIONS",
        None,
        format!(
            "Import de {imported} réparation(s) dans l'atelier « {service_nom} » depuis « {file_name} » ({skipped_duplicates} doublon(s), {skipped_errors} erreur(s), {total_rows} ligne(s))"
        ),
    )?;
    tx.commit()?;

    Ok(ReparationImportReport {
        service_id,
        total_rows,
        imported,
        skipped_duplicates,
        skipped_errors,
        errors: parsed.errors,
        duplicates: parsed.duplicates,
    })
}

#[tauri::command]
pub fn preview_reparations_import(
    file_name: String,
    bytes: Vec<u8>,
    service_id: Option<i64>,
    state: State<'_, AppState>,
) -> Result<ReparationImportPreview, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_ready_user(&conn, &state.sessions)?;
    preview_import_core(&conn, &user, service_id, &file_name, &bytes)
}

#[tauri::command]
pub fn import_reparations_file(
    file_name: String,
    bytes: Vec<u8>,
    service_id: Option<i64>,
    state: State<'_, AppState>,
) -> Result<ReparationImportReport, AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_ready_user(&conn, &state.sessions)?;
    import_core(&mut conn, &user, service_id, &file_name, &bytes)
}

/* -------------------------------------------------------------------------- */
/*                                   Tests                                    */
/* -------------------------------------------------------------------------- */

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::Role;

    fn setup() -> (Connection, AuthUser) {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        crate::db::create_schema(&conn).unwrap();
        crate::db::migrate_schema(&conn).unwrap();
        crate::db::seed(&conn).unwrap();
        let admin = AuthUser {
            id: 1,
            username: "admin".into(),
            nom_complet: "Administrateur".into(),
            role: Role::Admin,
            service_id: None,
            service_nom: None,
            service_gestion_stock: None,
            service_gestion_reparation: None,
            actif: true,
            created_at: "2026-01-01T00:00:00Z".into(),
            must_change_password: false,
            failed_login_attempts: 0,
            locked_until: None,
        };
        (conn, admin)
    }

    fn payload(service_id: i64, designation: &str) -> ReparationPayload {
        ReparationPayload {
            id: None,
            service_id,
            numero_ordre: None,
            date_perception: "2026-12-16".into(),
            reference: "REF-1".into(),
            numero_fiche_arrivee: "FICHE-1".into(),
            designation_materiel: designation.into(),
            numero_serie: "SN-1".into(),
            unite: "Unité".into(),
            panne_signalee: "Panne".into(),
            diagnostic_interne: "Diag".into(),
            nature_intervention: Some("REPARATION".into()),
            numero_fiche_diagnostic: "FD-1".into(),
            date_envoi: None,
            situation_actuelle: Some("INSTANCE".into()),
            date_reversement: None,
            reference_reversement: String::new(),
            observation: String::new(),
        }
    }

    #[test]
    fn cycle_creation_modification_suppression() {
        let (mut conn, admin) = setup();
        let created = create_reparation_core(&mut conn, &admin, &payload(1, "RADAR")).unwrap();
        assert_eq!(created.numero_ordre, 1);
        assert_eq!(created.nature_intervention.as_deref(), Some("REPARATION"));
        let mut update = payload(1, "RADAR 2");
        update.id = Some(created.id);
        update.numero_ordre = Some(1);
        update.situation_actuelle = Some("REPARE".into());
        let updated = update_reparation_core(&mut conn, &admin, &update).unwrap();
        assert_eq!(updated.designation_materiel, "RADAR 2");
        assert_eq!(updated.situation_actuelle.as_deref(), Some("REPARE"));
        delete_reparation_core(&mut conn, &admin, created.id).unwrap();
        assert!(get_reparation_scoped(&conn, &admin, created.id).is_err());
    }

    #[test]
    fn export_excel_produit_un_classeur_au_format_officiel() {
        let (mut conn, admin) = setup();
        create_reparation_core(&mut conn, &admin, &payload(1, "RADAR")).unwrap();
        let (bytes, count, _name) =
            export_excel_bytes(&conn, &admin, &ReparationFilters::default()).unwrap();
        assert_eq!(count, 1);
        assert!(bytes.starts_with(b"PK"));
    }

    #[test]
    fn import_excel_au_format_officiel_et_detection_doublons() {
        let (mut conn, admin) = setup();
        let csv = "N°ORDRE;DATE PERCEPTION;REFERENCE;N° FICHE ARRIVEE;DESIGNATION  MAT;N°SERIE;UNTE;PANNE SIGNALER;DIAGNOSTIC INTERNE;REPARATION;CHANGEMENT PIECE;N° FICHE DIAGNOSTIC;DATE D'ENVOI;REPARER;NON REPARER;INSTANCE;REFORME;DATE REVERSMENT;REFERENCE;OBSERVATION\n1;03/10/2025;REF;446;RADAR;SN1;4°BSF;2;2;;X;;; ;;;;;;;\n1;04/10/2025;REF2;447;RADIO;SN2;U;;;X;;;;X;;;;;;\n;pas-une-date;REF3;448;PC;SN3;U;;;;;;;;;;;;;;";
        let preview = preview_import_core(
            &conn,
            &admin,
            Some(1),
            "test.csv",
            csv.as_bytes(),
        )
        .unwrap();
        assert_eq!(preview.total_rows, 3);
        assert_eq!(preview.valid_rows, 1);
        assert_eq!(preview.duplicate_rows, 1);
        assert_eq!(preview.error_rows, 1);
        let report =
            import_core(&mut conn, &admin, Some(1), "test.csv", csv.as_bytes()).unwrap();
        assert_eq!(report.imported, 1);
        let list = query_reparations(&conn, &admin, &ReparationFilters::default(), None).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].designation_materiel, "RADAR");
        assert_eq!(list[0].nature_intervention.as_deref(), Some("CHANGEMENT_PIECE"));
    }
}

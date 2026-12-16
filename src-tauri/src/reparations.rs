use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

use chrono::{Local, NaiveDate};
use rusqlite::types::Value;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use tauri::{Manager, State};

use crate::audit;
use crate::auth;
use crate::error::AppError;
use crate::models::{
    AuthUser, ExportResult, Reparation, ReparationDetail, ReparationEvent,
    ReparationExpeditionPayload, ReparationFilters, ReparationPayload, ReparationServiceStats,
    ReparationStats, ReparationStatutPayload, ReparationStatutRepartition,
};
use crate::AppState;

pub const STATUTS: [&str; 6] = [
    "EN_ATTENTE_DIAGNOSTIC",
    "EN_COURS_REPARATION",
    "EN_ATTENTE_PIECES",
    "REPARE",
    "IRREPARABLE",
    "EXPEDIE_RETOURNE",
];

pub const PRIORITES: [&str; 3] = ["NORMALE", "URGENTE", "CRITIQUE"];

/// Transitions autorisées du cycle de réparation. `EXPEDIE_RETOURNE` n'est
/// jamais atteignable par une simple mise à jour de statut : il exige le
/// passage par l'expédition contrôlée (date de sortie + bon).
fn transition_allowed(from: &str, to: &str) -> bool {
    match from {
        "EN_ATTENTE_DIAGNOSTIC" => matches!(
            to,
            "EN_COURS_REPARATION" | "EN_ATTENTE_PIECES" | "REPARE" | "IRREPARABLE"
        ),
        "EN_COURS_REPARATION" => {
            matches!(to, "EN_ATTENTE_PIECES" | "REPARE" | "IRREPARABLE")
        }
        "EN_ATTENTE_PIECES" => matches!(to, "EN_COURS_REPARATION" | "REPARE" | "IRREPARABLE"),
        "REPARE" | "IRREPARABLE" => false,
        _ => false,
    }
}

pub fn statut_label(statut: &str) -> &'static str {
    match statut {
        "EN_ATTENTE_DIAGNOSTIC" => "En attente de diagnostic",
        "EN_COURS_REPARATION" => "En cours de réparation",
        "EN_ATTENTE_PIECES" => "En attente de pièces",
        "REPARE" => "Réparé",
        "IRREPARABLE" => "Irréparable",
        "EXPEDIE_RETOURNE" => "Expédié / retourné",
        _ => "Statut inconnu",
    }
}

const REPARATION_SELECT: &str = "SELECT r.id, r.service_id, s.nom, r.equipement_id,
        e.numero_reparation, e.nom_materiel, r.numero_reparation, r.provenance,
        r.date_reception, r.panne_declaree, r.nom_materiel, r.marque, r.modele,
        r.numero_serie, r.quantite, r.unite, r.statut_reparation,
        r.diagnostic_technicien, r.travaux_effectues, r.pieces_remplacees,
        r.technicien_responsable, r.priorite, r.date_fin_reparation, r.date_sortie,
        r.destinataire_retour, r.bon_sortie, r.created_by,
        u.nom_complet, r.created_at, r.updated_at
     FROM reparations r
     JOIN services s ON s.id = r.service_id
     LEFT JOIN equipements e ON e.id = r.equipement_id
     LEFT JOIN users u ON u.id = r.created_by";

fn map_reparation(row: &rusqlite::Row<'_>) -> rusqlite::Result<Reparation> {
    Ok(Reparation {
        id: row.get(0)?,
        service_id: row.get(1)?,
        service_nom: row.get(2)?,
        equipement_id: row.get(3)?,
        equipement_numero: row.get(4)?,
        equipement_nom: row.get(5)?,
        numero_reparation: row.get(6)?,
        provenance: row.get(7)?,
        date_reception: row.get(8)?,
        panne_declaree: row.get(9)?,
        nom_materiel: row.get(10)?,
        marque: row.get(11)?,
        modele: row.get(12)?,
        numero_serie: row.get(13)?,
        quantite: row.get(14)?,
        unite: row.get(15)?,
        statut_reparation: row.get(16)?,
        diagnostic_technicien: row.get(17)?,
        travaux_effectues: row.get(18)?,
        pieces_remplacees: row.get(19)?,
        technicien_responsable: row.get(20)?,
        priorite: row.get(21)?,
        date_fin_reparation: row.get(22)?,
        date_sortie: row.get(23)?,
        destinataire_retour: row.get(24)?,
        bon_sortie: row.get(25)?,
        created_by: row.get(26)?,
        created_by_nom: row.get(27)?,
        created_at: row.get(28)?,
        updated_at: row.get(29)?,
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
            "Le champ « {label} » ne peut pas dépasser {max_len} caractères."
        )));
    }
    Ok(trimmed.to_string())
}

fn optional(
    value: &Option<String>,
    max_len: usize,
    label: &str,
) -> Result<Option<String>, AppError> {
    let trimmed = value.as_deref().map(str::trim).filter(|v| !v.is_empty());
    if let Some(text) = trimmed {
        if text.chars().count() > max_len {
            return Err(AppError::validation(format!(
                "Le champ « {label} » ne peut pas dépasser {max_len} caractères."
            )));
        }
        Ok(Some(text.to_string()))
    } else {
        Ok(None)
    }
}

fn text_or_empty(value: &str, max_len: usize, label: &str) -> Result<String, AppError> {
    let trimmed = value.trim();
    if trimmed.chars().count() > max_len {
        return Err(AppError::validation(format!(
            "Le champ « {label} » ne peut pas dépasser {max_len} caractères."
        )));
    }
    Ok(trimmed.to_string())
}

fn parse_date(value: &str, label: &str) -> Result<String, AppError> {
    let trimmed = value.trim();
    let date = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d").map_err(|_| {
        AppError::validation(format!(
            "La date « {label} » doit respecter le format AAAA-MM-JJ."
        ))
    })?;
    Ok(date.format("%Y-%m-%d").to_string())
}

fn ensure_date_order(reception: &str, later: &Option<String>, label: &str) -> Result<(), AppError> {
    if let Some(later) = later {
        let reception_date = NaiveDate::parse_from_str(reception, "%Y-%m-%d")
            .map_err(|_| AppError::validation("Date de réception invalide."))?;
        let later_date = NaiveDate::parse_from_str(later, "%Y-%m-%d")
            .map_err(|_| AppError::validation(format!("Date {label} invalide.")))?;
        if later_date < reception_date {
            return Err(AppError::validation(format!(
                "La date {label} ne peut pas précéder la date de réception."
            )));
        }
    }
    Ok(())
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

fn ensure_equipement_link(
    conn: &Connection,
    equipement_id: i64,
    service_id: i64,
) -> Result<(), AppError> {
    let found = conn
        .query_row(
            "SELECT service_id FROM equipements WHERE id = ?1",
            params![equipement_id],
            |row| row.get::<_, i64>(0),
        )
        .optional()?;
    match found {
        None => Err(AppError::validation("L'équipement lié est introuvable.")),
        Some(owner) if owner != service_id => Err(AppError::validation(
            "L'équipement lié appartient à un autre atelier.",
        )),
        Some(_) => Ok(()),
    }
}

/// Un utilisateur standard ne peut agir que sur son atelier ; un
/// administrateur dispose de la vue globale.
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
    equipement_id: Option<i64>,
    numero_reparation: Option<String>,
    provenance: String,
    date_reception: String,
    panne_declaree: String,
    nom_materiel: String,
    marque: String,
    modele: String,
    numero_serie: String,
    quantite: i64,
    unite: String,
    technicien_responsable: String,
    priorite: String,
    diagnostic_technicien: Option<String>,
    travaux_effectues: Option<String>,
    pieces_remplacees: Option<String>,
}

fn clean_payload(payload: &ReparationPayload) -> Result<CleanReparation, AppError> {
    let provenance = required(&payload.provenance, "Provenance / service émetteur", 200)?;
    let panne_declaree = required(&payload.panne_declaree, "Panne déclarée", 2000)?;
    let nom_materiel = required(&payload.nom_materiel, "Nom du matériel", 200)?;
    let unite = required(&payload.unite, "Unité", 50)?;
    let technicien_responsable = required(
        &payload.technicien_responsable,
        "Technicien responsable",
        150,
    )?;
    let marque = text_or_empty(&payload.marque, 100, "Marque")?;
    let modele = text_or_empty(&payload.modele, 100, "Modèle")?;
    let numero_serie = text_or_empty(&payload.numero_serie, 150, "N° série")?;

    if !(1..=1_000_000).contains(&payload.quantite) {
        return Err(AppError::validation(
            "La quantité doit être comprise entre 1 et 1 000 000.",
        ));
    }

    let priorite = payload.priorite.trim().to_string();
    if !PRIORITES.contains(&priorite.as_str()) {
        return Err(AppError::validation("La priorité est invalide."));
    }

    let numero_reparation = match payload
        .numero_reparation
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        Some(value) => Some(required(value, "N° réparation", 100)?),
        None => None,
    };

    let date_reception = parse_date(&payload.date_reception, "Date de réception")?;

    Ok(CleanReparation {
        service_id: payload.service_id,
        equipement_id: payload.equipement_id,
        numero_reparation,
        provenance,
        date_reception,
        panne_declaree,
        nom_materiel,
        marque,
        modele,
        numero_serie,
        quantite: payload.quantite,
        unite,
        technicien_responsable,
        priorite,
        diagnostic_technicien: optional(
            &payload.diagnostic_technicien,
            4000,
            "Diagnostic technicien",
        )?,
        travaux_effectues: optional(&payload.travaux_effectues, 4000, "Travaux effectués")?,
        pieces_remplacees: optional(&payload.pieces_remplacees, 4000, "Pièces remplacées")?,
    })
}

/// Refuse un doublon de n° de réparation dans le même atelier (comparaison
/// insensible à la casse). `exclude_id` permet de modifier un dossier sans le
/// détecter lui-même.
fn ensure_not_duplicate(
    conn: &Connection,
    service_id: i64,
    numero_reparation: &str,
    exclude_id: Option<i64>,
) -> Result<(), AppError> {
    let duplicate = conn
        .query_row(
            "SELECT r.id, r.nom_materiel
             FROM reparations r
             WHERE (?1 IS NULL OR r.id <> ?1)
               AND r.service_id = ?2
               AND r.numero_reparation = ?3 COLLATE NOCASE
             LIMIT 1",
            params![exclude_id, service_id, numero_reparation],
            |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
        )
        .optional()?;

    if let Some((id, nom)) = duplicate {
        return Err(AppError::duplicate(format!(
            "Doublon détecté : le n° de réparation « {numero_reparation} » existe déjà dans cet atelier (dossier #{id}, « {nom} »)."
        )));
    }
    Ok(())
}

/// Génère un numéro unique par atelier : `REP-AAAA-0001`, `REP-AAAA-0002`, ...
fn next_numero(conn: &Connection, service_id: i64) -> Result<String, AppError> {
    let year = Local::now().format("%Y").to_string();
    let mut seq: i64 = conn.query_row(
        "SELECT COUNT(*) FROM reparations WHERE service_id = ?1",
        params![service_id],
        |row| row.get::<_, i64>(0),
    )? + 1;
    loop {
        let candidate = format!("REP-{year}-{seq:04}");
        let exists: i64 = conn.query_row(
            "SELECT COUNT(*) FROM reparations WHERE service_id = ?1 AND numero_reparation = ?2 COLLATE NOCASE",
            params![service_id, candidate],
            |row| row.get(0),
        )?;
        if exists == 0 {
            return Ok(candidate);
        }
        seq += 1;
    }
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

    if let Some(statut) = normalize_filter(&filters.statut, &STATUTS, "statut")? {
        sql.push_str(" AND r.statut_reparation = ?");
        values.push(Value::Text(statut));
    }

    if let Some(priorite) = normalize_filter(&filters.priorite, &PRIORITES, "priorité")? {
        sql.push_str(" AND r.priorite = ?");
        values.push(Value::Text(priorite));
    }

    let date_from = filters
        .date_from
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| parse_date(value, "Date de début"))
        .transpose()?;
    let date_to = filters
        .date_to
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(|value| parse_date(value, "Date de fin"))
        .transpose()?;
    if let (Some(from), Some(to)) = (&date_from, &date_to) {
        let from_date = NaiveDate::parse_from_str(from, "%Y-%m-%d")
            .map_err(|_| AppError::validation("Date de début invalide."))?;
        let to_date = NaiveDate::parse_from_str(to, "%Y-%m-%d")
            .map_err(|_| AppError::validation("Date de fin invalide."))?;
        if from_date > to_date {
            return Err(AppError::validation(
                "La date de début de période ne peut pas être postérieure à la date de fin.",
            ));
        }
    }
    if let Some(from) = date_from {
        sql.push_str(" AND r.date_reception >= ?");
        values.push(Value::Text(from));
    }
    if let Some(to) = date_to {
        sql.push_str(" AND r.date_reception <= ?");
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
            " AND (r.numero_reparation LIKE ? ESCAPE '\\'
                OR r.provenance LIKE ? ESCAPE '\\'
                OR r.nom_materiel LIKE ? ESCAPE '\\'
                OR r.numero_serie LIKE ? ESCAPE '\\'
                OR r.panne_declaree LIKE ? ESCAPE '\\'
                OR r.technicien_responsable LIKE ? ESCAPE '\\')",
        );
        for _ in 0..6 {
            values.push(Value::Text(pattern.clone()));
        }
    }

    sql.push_str(" ORDER BY r.date_reception DESC, r.id DESC");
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
    let clean = clean_payload(payload)?;
    ensure_scope(user, clean.service_id)?;
    ensure_service(conn, clean.service_id)?;
    if let Some(equipement_id) = clean.equipement_id {
        ensure_equipement_link(conn, equipement_id, clean.service_id)?;
    }

    let numero = match &clean.numero_reparation {
        Some(value) => {
            ensure_not_duplicate(conn, clean.service_id, value, None)?;
            value.clone()
        }
        None => next_numero(conn, clean.service_id)?,
    };

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO reparations (
            service_id, equipement_id, numero_reparation, provenance, date_reception,
            panne_declaree, nom_materiel, marque, modele, numero_serie, quantite, unite,
            statut_reparation, diagnostic_technicien, travaux_effectues, pieces_remplacees,
            technicien_responsable, priorite, created_by, created_at, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12,
                   'EN_ATTENTE_DIAGNOSTIC', ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?19)",
        params![
            clean.service_id,
            clean.equipement_id,
            numero,
            clean.provenance,
            clean.date_reception,
            clean.panne_declaree,
            clean.nom_materiel,
            clean.marque,
            clean.modele,
            clean.numero_serie,
            clean.quantite,
            clean.unite,
            clean.diagnostic_technicien,
            clean.travaux_effectues,
            clean.pieces_remplacees,
            clean.technicien_responsable,
            clean.priorite,
            user.id,
            audit::now_iso(),
        ],
    )?;
    let id = tx.last_insert_rowid();

    insert_event(
        &tx,
        id,
        Some(user.id),
        "CREATION",
        None,
        Some("EN_ATTENTE_DIAGNOSTIC"),
        format!(
            "Réception de « {} » (n° {}, provenance : {})",
            clean.nom_materiel, numero, clean.provenance
        ),
    )?;

    audit::record_reparation(
        &tx,
        Some(user.id),
        "CREATE_REPARATION",
        Some(id),
        format!(
            "Création du dossier « {} » (n° {}, atelier #{})",
            clean.nom_materiel, numero, clean.service_id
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
    let clean = clean_payload(payload)?;
    ensure_scope(user, clean.service_id)?;
    ensure_service(conn, clean.service_id)?;
    if let Some(equipement_id) = clean.equipement_id {
        ensure_equipement_link(conn, equipement_id, clean.service_id)?;
    }

    // Le numéro reste stable : on ne le remplace que s'il est fourni.
    let numero = match &clean.numero_reparation {
        Some(value) => {
            ensure_not_duplicate(conn, clean.service_id, value, Some(id))?;
            value.clone()
        }
        None => existing.numero_reparation.clone(),
    };

    let mut changes: Vec<&str> = Vec::new();
    if existing.service_id != clean.service_id {
        changes.push("atelier");
    }
    if existing.equipement_id != clean.equipement_id {
        changes.push("équipement lié");
    }
    if existing.numero_reparation != numero {
        changes.push("n° réparation");
    }
    if existing.provenance != clean.provenance {
        changes.push("provenance");
    }
    if existing.date_reception != clean.date_reception {
        changes.push("date de réception");
    }
    if existing.panne_declaree != clean.panne_declaree {
        changes.push("panne déclarée");
    }
    if existing.nom_materiel != clean.nom_materiel {
        changes.push("nom du matériel");
    }
    if existing.marque != clean.marque {
        changes.push("marque");
    }
    if existing.modele != clean.modele {
        changes.push("modèle");
    }
    if existing.numero_serie != clean.numero_serie {
        changes.push("n° série");
    }
    if existing.quantite != clean.quantite {
        changes.push("quantité");
    }
    if existing.unite != clean.unite {
        changes.push("unité");
    }
    if existing.technicien_responsable != clean.technicien_responsable {
        changes.push("technicien");
    }
    if existing.priorite != clean.priorite {
        changes.push("priorité");
    }
    if existing.diagnostic_technicien != clean.diagnostic_technicien {
        changes.push("diagnostic");
    }
    if existing.travaux_effectues != clean.travaux_effectues {
        changes.push("travaux effectués");
    }
    if existing.pieces_remplacees != clean.pieces_remplacees {
        changes.push("pièces remplacées");
    }
    let diff = if changes.is_empty() {
        "aucun champ modifié".to_string()
    } else {
        format!("champs modifiés: {}", changes.join(", "))
    };

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE reparations SET
            service_id = ?1, equipement_id = ?2, numero_reparation = ?3,
            provenance = ?4, date_reception = ?5, panne_declaree = ?6,
            nom_materiel = ?7, marque = ?8, modele = ?9, numero_serie = ?10,
            quantite = ?11, unite = ?12, technicien_responsable = ?13,
            priorite = ?14, diagnostic_technicien = ?15, travaux_effectues = ?16,
            pieces_remplacees = ?17, updated_at = ?18
         WHERE id = ?19",
        params![
            clean.service_id,
            clean.equipement_id,
            numero,
            clean.provenance,
            clean.date_reception,
            clean.panne_declaree,
            clean.nom_materiel,
            clean.marque,
            clean.modele,
            clean.numero_serie,
            clean.quantite,
            clean.unite,
            clean.technicien_responsable,
            clean.priorite,
            clean.diagnostic_technicien,
            clean.travaux_effectues,
            clean.pieces_remplacees,
            audit::now_iso(),
            id,
        ],
    )?;

    insert_event(
        &tx,
        id,
        Some(user.id),
        "MODIFICATION",
        Some(&existing.statut_reparation),
        Some(&existing.statut_reparation),
        diff.clone(),
    )?;

    audit::record_reparation(
        &tx,
        Some(user.id),
        "UPDATE_REPARATION",
        Some(id),
        format!(
            "Modification du dossier « {} » (n° {}) — {}",
            clean.nom_materiel, numero, diff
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

pub(crate) fn change_statut_core(
    conn: &mut Connection,
    user: &AuthUser,
    payload: &ReparationStatutPayload,
) -> Result<Reparation, AppError> {
    auth::ensure_write_access(user)?;
    let existing = get_reparation_scoped(conn, user, payload.id)?;
    ensure_scope(user, existing.service_id)?;

    let statut = payload.statut.trim().to_string();
    if !STATUTS.contains(&statut.as_str()) {
        return Err(AppError::validation(
            "Le statut de réparation est invalide.",
        ));
    }
    if statut == "EXPEDIE_RETOURNE" {
        return Err(AppError::validation(
            "L'expédition doit passer par l'action dédiée (date de sortie et bon).",
        ));
    }
    if statut == existing.statut_reparation {
        return Ok(existing);
    }
    if !transition_allowed(&existing.statut_reparation, &statut) {
        return Err(AppError::validation(format!(
            "Transition impossible : « {} » → « {} ».",
            statut_label(&existing.statut_reparation),
            statut_label(&statut)
        )));
    }

    let diagnostic = match &payload.diagnostic_technicien {
        Some(value) => optional(&Some(value.clone()), 4000, "Diagnostic technicien")?,
        None => existing.diagnostic_technicien.clone(),
    };
    let travaux = match &payload.travaux_effectues {
        Some(value) => optional(&Some(value.clone()), 4000, "Travaux effectués")?,
        None => existing.travaux_effectues.clone(),
    };
    let pieces = match &payload.pieces_remplacees {
        Some(value) => optional(&Some(value.clone()), 4000, "Pièces remplacées")?,
        None => existing.pieces_remplacees.clone(),
    };

    let date_fin = match &payload.date_fin_reparation {
        Some(value) => optional(&Some(value.clone()), 10, "Date de fin de réparation")?
            .map(|value| parse_date(&value, "Date de fin de réparation"))
            .transpose()?,
        None if matches!(statut.as_str(), "REPARE" | "IRREPARABLE") => {
            Some(Local::now().format("%Y-%m-%d").to_string())
        }
        None => existing.date_fin_reparation.clone(),
    };
    ensure_date_order(&existing.date_reception, &date_fin, "de fin de réparation")?;

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE reparations SET
            statut_reparation = ?1, diagnostic_technicien = ?2, travaux_effectues = ?3,
            pieces_remplacees = ?4, date_fin_reparation = ?5, updated_at = ?6
         WHERE id = ?7",
        params![
            statut,
            diagnostic,
            travaux,
            pieces,
            date_fin,
            audit::now_iso(),
            payload.id,
        ],
    )?;

    insert_event(
        &tx,
        payload.id,
        Some(user.id),
        "STATUT_CHANGE",
        Some(&existing.statut_reparation),
        Some(&statut),
        format!(
            "Passage de « {} » à « {} »",
            statut_label(&existing.statut_reparation),
            statut_label(&statut)
        ),
    )?;

    audit::record_reparation(
        &tx,
        Some(user.id),
        "REPARATION_STATUS",
        Some(payload.id),
        format!(
            "Dossier n° {} : {} → {}",
            existing.numero_reparation,
            statut_label(&existing.statut_reparation),
            statut_label(&statut)
        ),
    )?;

    let updated = get_reparation_scoped(&tx, user, payload.id)?;
    tx.commit()?;
    Ok(updated)
}

#[tauri::command]
pub fn change_reparation_statut(
    payload: ReparationStatutPayload,
    state: State<'_, AppState>,
) -> Result<Reparation, AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_ready_user(&conn, &state.sessions)?;
    change_statut_core(&mut conn, &user, &payload)
}

pub(crate) fn expedier_reparation_core(
    conn: &mut Connection,
    user: &AuthUser,
    payload: &ReparationExpeditionPayload,
) -> Result<Reparation, AppError> {
    auth::ensure_write_access(user)?;
    let existing = get_reparation_scoped(conn, user, payload.id)?;
    ensure_scope(user, existing.service_id)?;

    if existing.statut_reparation == "EXPEDIE_RETOURNE" {
        return Err(AppError::validation(
            "Ce dossier a déjà été expédié / retourné.",
        ));
    }
    if !matches!(
        existing.statut_reparation.as_str(),
        "REPARE" | "IRREPARABLE"
    ) {
        return Err(AppError::validation(
            "Le dossier doit être « Réparé » ou « Irréparable » avant l'expédition.",
        ));
    }

    let date_sortie = parse_date(&payload.date_sortie, "Date de sortie")?;
    ensure_date_order(
        &existing.date_reception,
        &Some(date_sortie.clone()),
        "de sortie",
    )?;
    let bon_sortie = required(&payload.bon_sortie, "Bon de sortie", 150)?;
    let destinataire = optional(&payload.destinataire_retour, 200, "Destinataire retour")?;
    let date_fin = match &payload.date_fin_reparation {
        Some(value) => optional(&Some(value.clone()), 10, "Date de fin de réparation")?
            .map(|value| parse_date(&value, "Date de fin de réparation"))
            .transpose()?,
        None => existing
            .date_fin_reparation
            .clone()
            .or_else(|| Some(date_sortie.clone())),
    };
    ensure_date_order(&existing.date_reception, &date_fin, "de fin de réparation")?;

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE reparations SET
            statut_reparation = 'EXPEDIE_RETOURNE', date_sortie = ?1,
            destinataire_retour = ?2, bon_sortie = ?3, date_fin_reparation = ?4,
            updated_at = ?5
         WHERE id = ?6",
        params![
            date_sortie,
            destinataire,
            bon_sortie,
            date_fin,
            audit::now_iso(),
            payload.id,
        ],
    )?;

    insert_event(
        &tx,
        payload.id,
        Some(user.id),
        "EXPEDITION",
        Some(&existing.statut_reparation),
        Some("EXPEDIE_RETOURNE"),
        format!(
            "Expédition le {date_sortie} — bon de sortie « {bon_sortie} »{}",
            destinataire
                .as_deref()
                .map(|value| format!(", destinataire : {value}"))
                .unwrap_or_default()
        ),
    )?;

    audit::record_reparation(
        &tx,
        Some(user.id),
        "REPARATION_EXPEDITION",
        Some(payload.id),
        format!(
            "Dossier n° {} expédié / retourné (bon {}, date {})",
            existing.numero_reparation, bon_sortie, date_sortie
        ),
    )?;

    let updated = get_reparation_scoped(&tx, user, payload.id)?;
    tx.commit()?;
    Ok(updated)
}

#[tauri::command]
pub fn expedier_reparation(
    payload: ReparationExpeditionPayload,
    state: State<'_, AppState>,
) -> Result<Reparation, AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_ready_user(&conn, &state.sessions)?;
    expedier_reparation_core(&mut conn, &user, &payload)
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
            "Suppression du dossier « {} » (n° {}, atelier {})",
            existing.nom_materiel, existing.numero_reparation, existing.service_nom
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
    let (
        total,
        attente_diag,
        en_cours,
        attente_pieces,
        repare,
        irreparable,
        expedie,
        urgentes,
        pretes,
    ): (i64, i64, i64, i64, i64, i64, i64, i64, i64) = conn.query_row(
        "SELECT COUNT(*),
                COALESCE(SUM(statut_reparation = 'EN_ATTENTE_DIAGNOSTIC'), 0),
                COALESCE(SUM(statut_reparation = 'EN_COURS_REPARATION'), 0),
                COALESCE(SUM(statut_reparation = 'EN_ATTENTE_PIECES'), 0),
                COALESCE(SUM(statut_reparation = 'REPARE'), 0),
                COALESCE(SUM(statut_reparation = 'IRREPARABLE'), 0),
                COALESCE(SUM(statut_reparation = 'EXPEDIE_RETOURNE'), 0),
                COALESCE(SUM(priorite IN ('URGENTE', 'CRITIQUE')
                             AND statut_reparation <> 'EXPEDIE_RETOURNE'), 0),
                COALESCE(SUM(statut_reparation IN ('REPARE', 'IRREPARABLE')
                             AND date_sortie IS NULL), 0)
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
                row.get(6)?,
                row.get(7)?,
                row.get(8)?,
            ))
        },
    )?;

    let delai_moyen: f64 = conn.query_row(
        "SELECT COALESCE(AVG(julianday(COALESCE(date_fin_reparation, date_sortie))
                              - julianday(date_reception)), 0)
         FROM reparations
         WHERE service_id = ?1
           AND COALESCE(date_fin_reparation, date_sortie) IS NOT NULL",
        params![service_id],
        |row| row.get(0),
    )?;

    let taux = if total > 0 {
        ((repare + expedie) as f64 / total as f64) * 100.0
    } else {
        0.0
    };

    Ok(ReparationServiceStats {
        service_id,
        nom: nom.to_string(),
        total,
        en_attente_diagnostic: attente_diag,
        en_cours_reparation: en_cours,
        en_attente_pieces: attente_pieces,
        repare,
        irreparable,
        expedie,
        urgentes,
        pretes_expedition: pretes,
        taux_reparation: (taux * 10.0).round() / 10.0,
        delai_moyen_jours: (delai_moyen * 10.0).round() / 10.0,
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

    let mut par_statut: HashMap<String, i64> = STATUTS
        .iter()
        .map(|statut| (statut.to_string(), 0))
        .collect();
    for service in &services {
        *par_statut
            .entry("EN_ATTENTE_DIAGNOSTIC".to_string())
            .or_insert(0) += service.en_attente_diagnostic;
        *par_statut
            .entry("EN_COURS_REPARATION".to_string())
            .or_insert(0) += service.en_cours_reparation;
        *par_statut
            .entry("EN_ATTENTE_PIECES".to_string())
            .or_insert(0) += service.en_attente_pieces;
        *par_statut.entry("REPARE".to_string()).or_insert(0) += service.repare;
        *par_statut.entry("IRREPARABLE".to_string()).or_insert(0) += service.irreparable;
        *par_statut
            .entry("EXPEDIE_RETOURNE".to_string())
            .or_insert(0) += service.expedie;
    }

    let total: i64 = services.iter().map(|service| service.total).sum();
    let repare: i64 = services.iter().map(|service| service.repare).sum();
    let expedie: i64 = services.iter().map(|service| service.expedie).sum();
    let taux = if total > 0 {
        ((repare + expedie) as f64 / total as f64) * 100.0
    } else {
        0.0
    };
    let delai_moyen = if services.is_empty() {
        0.0
    } else {
        services
            .iter()
            .map(|service| service.delai_moyen_jours)
            .sum::<f64>()
            / services.len() as f64
    };

    Ok(ReparationStats {
        total,
        en_attente_diagnostic: services.iter().map(|s| s.en_attente_diagnostic).sum(),
        en_cours_reparation: services.iter().map(|s| s.en_cours_reparation).sum(),
        en_attente_pieces: services.iter().map(|s| s.en_attente_pieces).sum(),
        repare,
        irreparable: services.iter().map(|s| s.irreparable).sum(),
        expedie,
        urgentes: services.iter().map(|s| s.urgentes).sum(),
        pretes_expedition: services.iter().map(|s| s.pretes_expedition).sum(),
        taux_reparation: (taux * 10.0).round() / 10.0,
        delai_moyen_jours: (delai_moyen * 10.0).round() / 10.0,
        par_statut: STATUTS
            .iter()
            .map(|statut| ReparationStatutRepartition {
                statut: statut.to_string(),
                count: *par_statut.get(*statut).unwrap_or(&0),
            })
            .collect(),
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
    let escaped = neutralized.replace('"', "\"\"");
    if escaped.contains(';')
        || escaped.contains('"')
        || escaped.contains('\n')
        || escaped.contains('\r')
    {
        format!("\"{escaped}\"")
    } else {
        escaped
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
    if let Some(statut) = filters
        .statut
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        parts.push(format!("statut={statut}"));
    }
    if let Some(priorite) = filters
        .priorite
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        parts.push(format!("priorité={priorite}"));
    }
    if let Some(search) = filters
        .search
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        let excerpt: String = search.chars().take(80).collect();
        parts.push(format!("recherche=\"{excerpt}\""));
    }
    if let Some(from) = filters
        .date_from
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        parts.push(format!("période du {from}"));
    }
    if let Some(to) = filters
        .date_to
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        parts.push(format!("au {to}"));
    }
    parts.join(" ; ")
}

pub(crate) fn export_csv_bytes(
    conn: &Connection,
    user: &AuthUser,
    filters: &ReparationFilters,
) -> Result<(Vec<u8>, usize, String), AppError> {
    let reparations = query_reparations(conn, user, filters, None)?;

    let mut content = String::from("\u{feff}");
    content.push_str(
        "Atelier;N° réparation;Provenance;Date de réception;Panne déclarée;Matériel;Marque;\
Modèle;N° série;Quantité;Unité;Statut;Priorité;Diagnostic;Travaux effectués;Pièces remplacées;\
Technicien;Date de fin;Date de sortie;Destinataire;Bon de sortie;Créé par\n",
    );

    for r in &reparations {
        let cells = [
            r.service_nom.clone(),
            r.numero_reparation.clone(),
            r.provenance.clone(),
            r.date_reception.clone(),
            r.panne_declaree.clone(),
            r.nom_materiel.clone(),
            r.marque.clone(),
            r.modele.clone(),
            r.numero_serie.clone(),
            r.quantite.to_string(),
            r.unite.clone(),
            statut_label(&r.statut_reparation).to_string(),
            r.priorite.clone(),
            r.diagnostic_technicien.clone().unwrap_or_default(),
            r.travaux_effectues.clone().unwrap_or_default(),
            r.pieces_remplacees.clone().unwrap_or_default(),
            r.technicien_responsable.clone(),
            r.date_fin_reparation.clone().unwrap_or_default(),
            r.date_sortie.clone().unwrap_or_default(),
            r.destinataire_retour.clone().unwrap_or_default(),
            r.bon_sortie.clone().unwrap_or_default(),
            r.created_by_nom.clone().unwrap_or_else(|| "—".to_string()),
        ];
        content.push_str(
            &cells
                .iter()
                .map(|cell| csv_cell(cell))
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
        "reparations_{}_{}.csv",
        scope,
        Local::now().format("%Y%m%d_%H%M%S")
    );

    let count = reparations.len();
    audit::record(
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
    use rust_xlsxwriter::{Color, Format, FormatAlign, FormatBorder, Workbook};

    let reparations = query_reparations(conn, user, filters, None)?;

    let headers = [
        "Atelier",
        "N° réparation",
        "Provenance",
        "Date de réception",
        "Panne déclarée",
        "Matériel",
        "Marque",
        "Modèle",
        "N° série",
        "Quantité",
        "Unité",
        "Statut",
        "Priorité",
        "Diagnostic",
        "Travaux effectués",
        "Pièces remplacées",
        "Technicien",
        "Date de fin",
        "Date de sortie",
        "Destinataire",
        "Bon de sortie",
        "Créé par",
    ];
    let widths: [f64; 22] = [
        22.0, 18.0, 22.0, 15.0, 40.0, 30.0, 14.0, 16.0, 20.0, 10.0, 10.0, 22.0, 13.0, 40.0, 40.0,
        30.0, 22.0, 13.0, 13.0, 28.0, 18.0, 20.0,
    ];

    let header_format = Format::new()
        .set_bold()
        .set_font_color(Color::White)
        .set_background_color(Color::RGB(0x0D1119))
        .set_border(FormatBorder::Thin)
        .set_align(FormatAlign::Left);
    let body_format = Format::new().set_border(FormatBorder::Thin);
    let wrap_format = Format::new().set_border(FormatBorder::Thin).set_text_wrap();
    let number_format = Format::new()
        .set_border(FormatBorder::Thin)
        .set_align(FormatAlign::Center);

    let mut workbook = Workbook::new();
    let worksheet = workbook.add_worksheet();
    worksheet.set_name("Réparations")?;
    worksheet.set_freeze_panes(1, 0)?;
    worksheet.set_row_height(0, 24.0)?;

    for (col, header) in headers.iter().enumerate() {
        worksheet.write_string_with_format(0, col as u16, *header, &header_format)?;
        worksheet.set_column_width(col as u16, widths[col])?;
    }

    for (index, r) in reparations.iter().enumerate() {
        let row = (index + 1) as u32;
        let values = [
            r.service_nom.clone(),
            r.numero_reparation.clone(),
            r.provenance.clone(),
            r.date_reception.clone(),
            r.panne_declaree.clone(),
            r.nom_materiel.clone(),
            r.marque.clone(),
            r.modele.clone(),
            r.numero_serie.clone(),
            r.unite.clone(),
            statut_label(&r.statut_reparation).to_string(),
            r.priorite.clone(),
            r.diagnostic_technicien.clone().unwrap_or_default(),
            r.travaux_effectues.clone().unwrap_or_default(),
            r.pieces_remplacees.clone().unwrap_or_default(),
            r.technicien_responsable.clone(),
            r.date_fin_reparation.clone().unwrap_or_default(),
            r.date_sortie.clone().unwrap_or_default(),
            r.destinataire_retour.clone().unwrap_or_default(),
            r.bon_sortie.clone().unwrap_or_default(),
            r.created_by_nom.clone().unwrap_or_else(|| "—".to_string()),
        ];
        for (col, value) in values.iter().enumerate() {
            let target_col = if col < 9 { col } else { col + 1 };
            let format = if matches!(target_col, 4 | 13 | 14 | 15) {
                &wrap_format
            } else {
                &body_format
            };
            worksheet.write_string_with_format(row, target_col as u16, value.as_str(), format)?;
        }
        worksheet.write_number_with_format(row, 9, r.quantite as f64, &number_format)?;
    }

    if !reparations.is_empty() {
        worksheet.autofilter(0, 0, reparations.len() as u32, (headers.len() - 1) as u16)?;
    }

    let scope = if user.role.has_global_scope() {
        "tous-ateliers".to_string()
    } else {
        slugify(user.service_nom.as_deref().unwrap_or("atelier"))
    };
    let filename = format!(
        "reparations_{}_{}.xlsx",
        scope,
        Local::now().format("%Y%m%d_%H%M%S")
    );

    let bytes = workbook.save_to_buffer()?;

    let count = reparations.len();
    audit::record(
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
/*                                   Tests                                    */
/* -------------------------------------------------------------------------- */

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::{AuditFilters, CreateServicePayload, EquipementPayload, Role};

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

    fn insert_user(
        conn: &Connection,
        username: &str,
        role: Role,
        service_id: Option<i64>,
    ) -> AuthUser {
        conn.execute(
            "INSERT INTO users (username, nom_complet, password_hash, role, service_id, actif,
                                must_change_password)
             VALUES (?1, ?2, 'hash-de-test', ?3, ?4, 1, 0)",
            params![
                username,
                format!("Test {username}"),
                role.as_str(),
                service_id
            ],
        )
        .expect("insertion utilisateur de test");
        AuthUser {
            id: conn.last_insert_rowid(),
            username: username.to_string(),
            nom_complet: format!("Test {username}"),
            role,
            service_id,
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

    fn payload(service_id: i64, numero: Option<&str>) -> ReparationPayload {
        ReparationPayload {
            id: None,
            service_id,
            equipement_id: None,
            numero_reparation: numero.map(str::to_string),
            provenance: "Service technique".to_string(),
            date_reception: "2026-12-01".to_string(),
            panne_declaree: "Écran noir à l'allumage".to_string(),
            nom_materiel: "Poste de contrôle".to_string(),
            marque: "Thales".to_string(),
            modele: "TR-2000".to_string(),
            numero_serie: format!("SN-{numero:?}"),
            quantite: 1,
            unite: "Unité".to_string(),
            technicien_responsable: "Karim".to_string(),
            priorite: "URGENTE".to_string(),
            diagnostic_technicien: None,
            travaux_effectues: None,
            pieces_remplacees: None,
        }
    }

    fn statut_payload(id: i64, statut: &str) -> ReparationStatutPayload {
        ReparationStatutPayload {
            id,
            statut: statut.to_string(),
            diagnostic_technicien: None,
            travaux_effectues: None,
            pieces_remplacees: None,
            date_fin_reparation: None,
        }
    }

    #[test]
    fn cycle_complet_reception_diagnostic_expedition() {
        let dir = temp_dir("cycle");
        let mut conn = crate::db::init_at(&dir).expect("base de test");
        let admin = insert_user(&conn, "admin-test", Role::Admin, None);
        let radar = insert_user(&conn, "radar-test", Role::User, Some(1));

        // 1. Réception : numéro auto-généré, statut initial, audit et timeline.
        let created = create_reparation_core(&mut conn, &radar, &payload(1, None))
            .expect("création du dossier");
        assert_eq!(created.statut_reparation, "EN_ATTENTE_DIAGNOSTIC");
        assert!(created.numero_reparation.starts_with("REP-"));

        // 2. Diagnostic puis attente de pièces puis reprise.
        let mut step = statut_payload(created.id, "EN_COURS_REPARATION");
        step.diagnostic_technicien = Some("Alimentation défectueuse".to_string());
        let updated = change_statut_core(&mut conn, &radar, &step).expect("passage en cours");
        assert_eq!(updated.statut_reparation, "EN_COURS_REPARATION");
        assert_eq!(
            updated.diagnostic_technicien.as_deref(),
            Some("Alimentation défectueuse")
        );

        change_statut_core(
            &mut conn,
            &radar,
            &statut_payload(created.id, "EN_ATTENTE_PIECES"),
        )
        .expect("attente pièces");
        change_statut_core(
            &mut conn,
            &radar,
            &statut_payload(created.id, "EN_COURS_REPARATION"),
        )
        .expect("reprise");

        let mut done = statut_payload(created.id, "REPARE");
        done.travaux_effectues = Some("Remplacement du bloc d'alimentation".to_string());
        done.pieces_remplacees = Some("Bloc alimentation 12V".to_string());
        done.date_fin_reparation = Some("2026-12-04".to_string());
        let repaired = change_statut_core(&mut conn, &radar, &done).expect("réparé");
        assert_eq!(repaired.statut_reparation, "REPARE");
        assert_eq!(repaired.date_fin_reparation.as_deref(), Some("2026-12-04"));

        // 3. Expédition d'un dossier réparé.
        let expedition = ReparationExpeditionPayload {
            id: created.id,
            date_sortie: "2026-12-05".to_string(),
            destinataire_retour: Some("Service technique".to_string()),
            bon_sortie: "BS-2026-001".to_string(),
            date_fin_reparation: None,
        };

        let expedied =
            expedier_reparation_core(&mut conn, &radar, &expedition).expect("expédition autorisée");
        assert_eq!(expedied.statut_reparation, "EXPEDIE_RETOURNE");
        assert_eq!(expedied.date_sortie.as_deref(), Some("2026-12-05"));
        assert_eq!(expedied.bon_sortie.as_deref(), Some("BS-2026-001"));

        // 4. Un dossier expédié est terminal.
        let terminal = change_statut_core(
            &mut conn,
            &radar,
            &statut_payload(created.id, "EN_COURS_REPARATION"),
        )
        .expect_err("dossier expédié non modifiable");
        assert_eq!(terminal.code, "VALIDATION");

        // 5. Traçabilité : timeline et journal d'audit.
        let detail = get_reparation_detail(&conn, &admin, created.id).expect("détail");
        assert!(detail.events.len() >= 6, "timeline incomplète");
        assert_eq!(
            detail.events.last().map(|e| e.action.as_str()),
            Some("EXPEDITION")
        );

        let audit_count: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM audit_logs WHERE reparation_id = ?1",
                params![created.id],
                |row| row.get(0),
            )
            .expect("audit");
        assert!(audit_count >= 6, "journal d'audit incomplet");

        let stats = reparation_stats(&conn, &admin).expect("statistiques");
        assert_eq!(stats.total, 1);
        assert_eq!(stats.expedie, 1);
        assert_eq!(
            stats.urgentes, 0,
            "une réparation expédiée n'est plus urgente"
        );

        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn migration_ajoute_reparation_id_sur_base_existante() {
        let dir = temp_dir("migration");
        std::fs::create_dir_all(&dir).expect("dossier de test");
        {
            // Reproduit une base antérieure : audit_logs sans reparation_id.
            let old = Connection::open(dir.join("atelierpro.db")).expect("base ancienne");
            old.execute_batch(
                "CREATE TABLE audit_logs (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER,
                    action TEXT NOT NULL,
                    equipement_id INTEGER,
                    details TEXT,
                    timestamp TEXT NOT NULL
                 );",
            )
            .expect("schéma ancien");
        }

        let conn = crate::db::init_at(&dir).expect("migration sans perte");
        let has_column: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM pragma_table_info('audit_logs')
                 WHERE name = 'reparation_id'",
                [],
                |row| row.get(0),
            )
            .expect("colonne ajoutée");
        assert_eq!(has_column, 1);

        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn cloisonnement_par_atelier_et_doublons() {
        let dir = temp_dir("cloisonnement");
        let mut conn = crate::db::init_at(&dir).expect("base de test");
        let admin = insert_user(&conn, "admin-scope", Role::Admin, None);
        let radar = insert_user(&conn, "radar-scope", Role::User, Some(1));
        let radio = insert_user(&conn, "radio-scope", Role::User, Some(2));

        let radar_dossier = create_reparation_core(&mut conn, &radar, &payload(1, Some("REP-X-1")))
            .expect("création radar");
        let radio_dossier = create_reparation_core(&mut conn, &radio, &payload(2, Some("REP-X-1")))
            .expect("création radio");

        // Un utilisateur ne peut pas créer dans un autre atelier.
        let forbidden = create_reparation_core(&mut conn, &radar, &payload(2, Some("REP-X-2")))
            .expect_err("création hors atelier interdite");
        assert_eq!(forbidden.code, "FORBIDDEN");

        // Lecture et écriture cloisonnées.
        let read_forbidden = get_reparation_scoped(&conn, &radar, radio_dossier.id)
            .expect_err("lecture hors atelier interdite");
        assert_eq!(read_forbidden.code, "NOT_FOUND");

        let write_forbidden = change_statut_core(
            &mut conn,
            &radar,
            &statut_payload(radio_dossier.id, "EN_COURS_REPARATION"),
        )
        .expect_err("écriture hors atelier interdite");
        assert_eq!(write_forbidden.code, "NOT_FOUND");

        // L'administrateur voit les deux ateliers, l'utilisateur un seul.
        let admin_list = query_reparations(&conn, &admin, &ReparationFilters::default(), None)
            .expect("liste admin");
        assert_eq!(admin_list.len(), 2);
        let radar_list = query_reparations(&conn, &radar, &ReparationFilters::default(), None)
            .expect("liste radar");
        assert_eq!(radar_list.len(), 1);
        assert_eq!(radar_list[0].id, radar_dossier.id);

        // Le même numéro est autorisé dans deux ateliers mais pas dans le même.
        let duplicate = create_reparation_core(&mut conn, &radar, &payload(1, Some("rep-x-1")))
            .expect_err("doublon insensible à la casse");
        assert_eq!(duplicate.code, "DUPLICATE");

        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn privileges_manager_et_consultation() {
        let dir = temp_dir("roles-etendus");
        let mut conn = crate::db::init_at(&dir).expect("base de test");
        let admin = insert_user(&conn, "admin-roles", Role::Admin, None);
        let manager = insert_user(&conn, "manager-roles", Role::Manager, None);
        let dashboard = insert_user(&conn, "dashboard-roles", Role::Dashboard, None);

        // Un manager pilote tous les ateliers sans atelier de rattachement.
        let manager_dossier =
            create_reparation_core(&mut conn, &manager, &payload(2, Some("REP-RG-1")))
                .expect("création manager dans l'atelier 2");
        assert_eq!(manager_dossier.service_id, 2);

        // Le compte de consultation voit tous les ateliers mais n'écrit jamais.
        let visible = get_reparation_scoped(&conn, &dashboard, manager_dossier.id)
            .expect("lecture globale consultation");
        assert_eq!(visible.service_id, 2);

        let denied = create_reparation_core(&mut conn, &dashboard, &payload(1, Some("REP-RG-2")))
            .expect_err("création interdite en consultation");
        assert_eq!(denied.code, "FORBIDDEN");
        let denied = change_statut_core(
            &mut conn,
            &dashboard,
            &statut_payload(manager_dossier.id, "EN_COURS_REPARATION"),
        )
        .expect_err("changement de statut interdit en consultation");
        assert_eq!(denied.code, "FORBIDDEN");

        // La suppression reste exclusive aux administrateurs.
        let denied = delete_reparation_core(&mut conn, &manager, manager_dossier.id)
            .expect_err("suppression manager interdite");
        assert_eq!(denied.code, "FORBIDDEN");
        delete_reparation_core(&mut conn, &admin, manager_dossier.id).expect("suppression admin");

        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn export_excel_reparations_produit_un_classeur() {
        let dir = temp_dir("export-excel");
        let mut conn = crate::db::init_at(&dir).expect("base de test");
        let admin = insert_user(&conn, "admin-export", Role::Admin, None);

        create_reparation_core(&mut conn, &admin, &payload(1, Some("REP-XLSX-1")))
            .expect("création du dossier");

        let (bytes, count, filename) =
            export_excel_bytes(&conn, &admin, &ReparationFilters::default())
                .expect("export Excel des réparations");
        assert_eq!(count, 1);
        assert!(filename.starts_with("reparations_"));
        assert!(filename.ends_with(".xlsx"));
        assert_eq!(&bytes[..2], b"PK", "un classeur XLSX est une archive ZIP");

        let audit_action: String = conn
            .query_row(
                "SELECT action FROM audit_logs
                 WHERE action = 'EXPORT_REPARATIONS_EXCEL'
                 ORDER BY id DESC LIMIT 1",
                [],
                |row| row.get(0),
            )
            .expect("journal d'audit de l'export");
        assert_eq!(audit_action, "EXPORT_REPARATIONS_EXCEL");

        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn equipement_payload(service_id: i64, tag: &str) -> EquipementPayload {
        EquipementPayload {
            id: None,
            service_id,
            numero_reparation: format!("MAT-{tag}"),
            reference: format!("REF-{tag}"),
            nom_materiel: "Analyseur de spectre".to_string(),
            marque: "Rohde & Schwarz".to_string(),
            modele: "FSH-20".to_string(),
            numero_serie: format!("SN-{tag}"),
            quantite: 2,
            unite: "kg".to_string(),
            etat_materiel: "Fonctionnel".to_string(),
            date_entree: "2026-12-01".to_string(),
            date_sortie: None,
            technicien_responsable: "Sami".to_string(),
            observation: None,
        }
    }

    #[test]
    fn creation_atelier_avec_activites_et_controles() {
        let dir = temp_dir("ateliers");
        let mut conn = crate::db::init_at(&dir).expect("base de test");
        let admin = insert_user(&conn, "admin-ateliers", Role::Admin, None);

        let payload = CreateServicePayload {
            nom: "  Atelier Maintenance  ".to_string(),
            description: "Banc de test".to_string(),
            gestion_stock: true,
            gestion_reparation: false,
        };
        let created =
            crate::auth::create_service_core(&mut conn, &admin, &payload).expect("création");
        assert_eq!(created.nom, "Atelier Maintenance");
        assert!(created.gestion_stock);
        assert!(!created.gestion_reparation);

        // Les capacités sont bien relues depuis la base.
        let services = crate::auth::list_services_core(&conn).expect("liste");
        let listed = services
            .iter()
            .find(|service| service.id == created.id)
            .expect("atelier listé");
        assert!(listed.gestion_stock);
        assert!(!listed.gestion_reparation);

        // Nom unique, insensible à la casse.
        let duplicate = crate::auth::create_service_core(
            &mut conn,
            &admin,
            &CreateServicePayload {
                nom: "atelier maintenance".to_string(),
                ..payload.clone()
            },
        )
        .expect_err("doublon refusé");
        assert_eq!(duplicate.code, "CONFLICT");

        // Au moins une activité est obligatoire.
        let without_activity = crate::auth::create_service_core(
            &mut conn,
            &admin,
            &CreateServicePayload {
                nom: "Atelier vide".to_string(),
                description: String::new(),
                gestion_stock: false,
                gestion_reparation: false,
            },
        )
        .expect_err("activité obligatoire");
        assert_eq!(without_activity.code, "VALIDATION");

        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn utilisateur_ajoute_materiel_dans_son_atelier() {
        let dir = temp_dir("materiel-user");
        let mut conn = crate::db::init_at(&dir).expect("base de test");
        let radar = insert_user(&conn, "radar-materiel", Role::User, Some(1));

        // L'atelier demandé (Radio, #2) est ignoré : le matériel reste dans Radar.
        let payload = equipement_payload(2, "user-1");
        let created = crate::equipements::create_equipement_core(&mut conn, &radar, &payload)
            .expect("création autorisée");
        assert_eq!(created.service_id, 1);
        assert_eq!(created.unite, "kg", "unité libre conservée");

        // Un atelier sans gestion de stock refuse la création.
        conn.execute("UPDATE services SET gestion_stock = 0 WHERE id = 2", [])
            .expect("activité mise à jour");
        let radio = insert_user(&conn, "radio-materiel", Role::User, Some(2));
        let denied = crate::equipements::create_equipement_core(
            &mut conn,
            &radio,
            &equipement_payload(2, "user-2"),
        )
        .expect_err("atelier sans stock");
        assert_eq!(denied.code, "VALIDATION");

        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn reparation_refusee_pour_atelier_sans_gestion_reparation() {
        let dir = temp_dir("reparation-activite");
        let mut conn = crate::db::init_at(&dir).expect("base de test");
        conn.execute(
            "UPDATE services SET gestion_reparation = 0 WHERE id = 1",
            [],
        )
        .expect("activité mise à jour");
        let radar = insert_user(&conn, "radar-reparation", Role::User, Some(1));

        let denied = create_reparation_core(&mut conn, &radar, &payload(1, Some("REP-ACT-1")))
            .expect_err("atelier sans réparation");
        assert_eq!(denied.code, "VALIDATION");

        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn journal_audit_identifie_compte_et_atelier() {
        let dir = temp_dir("audit-compte");
        let mut conn = crate::db::init_at(&dir).expect("base de test");
        let radar = insert_user(&conn, "radar-audit", Role::User, Some(1));

        crate::equipements::create_equipement_core(
            &mut conn,
            &radar,
            &equipement_payload(1, "audit-1"),
        )
        .expect("création du matériel");

        // Recherche par identifiant de compte : l'entrée doit remonter avec
        // l'auteur et l'atelier concerné.
        let page = crate::audit::query_audit_logs(
            &conn,
            &AuditFilters {
                search: Some(radar.id.to_string()),
                ..AuditFilters::default()
            },
        )
        .expect("recherche dans le journal");
        assert_eq!(page.total, 1);
        let log = &page.logs[0];
        assert_eq!(log.action, "CREATE_EQUIPEMENT");
        assert_eq!(log.user_id, Some(radar.id));
        assert_eq!(log.username.as_deref(), Some("radar-audit"));
        assert!(
            log.details
                .as_deref()
                .unwrap_or_default()
                .contains("Atelier Radar"),
            "le détail doit préciser l'atelier : {:?}",
            log.details
        );

        drop(conn);
        let _ = std::fs::remove_dir_all(&dir);
    }
}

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
    AuthUser, Equipement, EquipementFilters, EquipementPayload, ExportResult, InterventionPayload,
};
use crate::AppState;

pub const ETATS: [&str; 5] = [
    "Fonctionnel",
    "En panne",
    "En réparation",
    "En attente",
    "Réformé",
];

const EQUIPEMENT_SELECT: &str = "SELECT e.id, e.service_id, s.nom, e.numero_reparation,
        e.reference, e.nom_materiel, e.marque, e.modele, e.numero_serie,
        e.quantite, e.unite, e.etat_materiel, e.date_entree, e.date_sortie,
        e.technicien_responsable, e.observation, e.created_by,
        u.nom_complet, e.updated_at
     FROM equipements e
     JOIN services s ON s.id = e.service_id
     LEFT JOIN users u ON u.id = e.created_by";

fn map_equipement(row: &rusqlite::Row<'_>) -> rusqlite::Result<Equipement> {
    Ok(Equipement {
        id: row.get(0)?,
        service_id: row.get(1)?,
        service_nom: row.get(2)?,
        numero_reparation: row.get(3)?,
        reference: row.get(4)?,
        nom_materiel: row.get(5)?,
        marque: row.get(6)?,
        modele: row.get(7)?,
        numero_serie: row.get(8)?,
        quantite: row.get(9)?,
        unite: row.get(10)?,
        etat_materiel: row.get(11)?,
        date_entree: row.get(12)?,
        date_sortie: row.get(13)?,
        technicien_responsable: row.get(14)?,
        observation: row.get(15)?,
        created_by: row.get(16)?,
        created_by_nom: row.get(17)?,
        updated_at: row.get(18)?,
    })
}

fn like_pattern(input: &str) -> String {
    let escaped = input
        .replace('\\', "\\\\")
        .replace('%', "\\%")
        .replace('_', "\\_");
    format!("%{escaped}%")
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

fn parse_date(value: &str, label: &str) -> Result<String, AppError> {
    let trimmed = value.trim();
    let date = NaiveDate::parse_from_str(trimmed, "%Y-%m-%d").map_err(|_| {
        AppError::validation(format!(
            "La date « {label} » doit respecter le format AAAA-MM-JJ."
        ))
    })?;
    Ok(date.format("%Y-%m-%d").to_string())
}

fn validate_dates(entree: &str, sortie: &Option<String>) -> Result<(), AppError> {
    if let Some(sortie) = sortie {
        let entree_date = NaiveDate::parse_from_str(entree, "%Y-%m-%d")
            .map_err(|_| AppError::validation("Date d'entrée invalide."))?;
        let sortie_date = NaiveDate::parse_from_str(sortie, "%Y-%m-%d")
            .map_err(|_| AppError::validation("Date de sortie invalide."))?;
        if sortie_date < entree_date {
            return Err(AppError::validation(
                "La date de sortie ne peut pas précéder la date d'entrée.",
            ));
        }
    }
    Ok(())
}

/// Vérifie que l'atelier existe et qu'il gère bien le stock de matériel.
fn ensure_service(conn: &Connection, service_id: i64) -> Result<(), AppError> {
    let gestion_stock: Option<i64> = conn
        .query_row(
            "SELECT gestion_stock FROM services WHERE id = ?1",
            params![service_id],
            |row| row.get(0),
        )
        .optional()?;
    match gestion_stock {
        None => Err(AppError::validation(
            "L'atelier sélectionné est introuvable.",
        )),
        Some(0) => Err(AppError::validation(
            "Cet atelier ne gère pas le stock de matériel.",
        )),
        Some(_) => Ok(()),
    }
}

pub(crate) struct CleanEquipement {
    service_id: i64,
    numero_reparation: String,
    reference: String,
    nom_materiel: String,
    marque: String,
    modele: String,
    numero_serie: String,
    quantite: i64,
    unite: String,
    etat_materiel: String,
    date_entree: String,
    date_sortie: Option<String>,
    technicien_responsable: String,
    observation: Option<String>,
}

pub(crate) fn clean_payload(
    payload: &EquipementPayload,
) -> Result<CleanEquipement, AppError> {
    let numero_reparation = required(&payload.numero_reparation, "N° réparation", 100)?;
    let reference = required(&payload.reference, "Référence", 150)?;
    let nom_materiel = required(&payload.nom_materiel, "Nom du matériel", 200)?;
    let marque = required(&payload.marque, "Marque", 100)?;
    let modele = required(&payload.modele, "Modèle", 100)?;
    let numero_serie = required(&payload.numero_serie, "N° série", 150)?;
    let unite = required(&payload.unite, "Unité", 50)?;
    let technicien_responsable = required(
        &payload.technicien_responsable,
        "Technicien responsable",
        150,
    )?;

    if !(1..=1_000_000).contains(&payload.quantite) {
        return Err(AppError::validation(
            "La quantité doit être comprise entre 1 et 1 000 000.",
        ));
    }

    let etat_materiel = payload.etat_materiel.trim().to_string();
    if !ETATS.contains(&etat_materiel.as_str()) {
        return Err(AppError::validation("L'état du matériel est invalide."));
    }

    let date_entree = parse_date(&payload.date_entree, "Date d'entrée")?;
    let date_sortie = match payload
        .date_sortie
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        Some(value) => Some(parse_date(value, "Date de sortie")?),
        None => None,
    };
    validate_dates(&date_entree, &date_sortie)?;

    let observation = optional(&payload.observation, 2000, "Observation")?;

    Ok(CleanEquipement {
        service_id: payload.service_id,
        numero_reparation,
        reference,
        nom_materiel,
        marque,
        modele,
        numero_serie,
        quantite: payload.quantite,
        unite,
        etat_materiel,
        date_entree,
        date_sortie,
        technicien_responsable,
        observation,
    })
}

/// Refuse un doublon de n° de réparation dans le même atelier ou de n° de
/// série (les numéros de série sont uniques, tous ateliers confondus). La
/// comparaison est insensible à la casse. `exclude_id` permet de modifier une
/// fiche sans la détecter elle-même.
pub(crate) fn ensure_not_duplicate(
    conn: &Connection,
    service_id: i64,
    numero_reparation: &str,
    numero_serie: &str,
    exclude_id: Option<i64>,
) -> Result<(), AppError> {
    let duplicate = conn
        .query_row(
            "SELECT e.id, s.nom, e.numero_reparation, e.numero_serie, e.nom_materiel
             FROM equipements e
             JOIN services s ON s.id = e.service_id
             WHERE (?1 IS NULL OR e.id <> ?1)
               AND (
                   (e.service_id = ?2 AND e.numero_reparation = ?3 COLLATE NOCASE)
                   OR e.numero_serie = ?4 COLLATE NOCASE
               )
             ORDER BY e.id
             LIMIT 1",
            params![exclude_id, service_id, numero_reparation, numero_serie],
            |row| {
                Ok((
                    row.get::<_, i64>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                ))
            },
        )
        .optional()?;

    let Some((id, service_nom, existing_numero, existing_serie, existing_nom)) = duplicate else {
        return Ok(());
    };

    if existing_numero.eq_ignore_ascii_case(numero_reparation) {
        return Err(AppError::duplicate(format!(
            "Doublon détecté : le n° de réparation « {numero_reparation} » existe déjà dans l'atelier « {service_nom} » (fiche #{id}, « {existing_nom} »)."
        )));
    }

    Err(AppError::duplicate(format!(
        "Doublon détecté : le n° de série « {existing_serie} » est déjà enregistré (fiche #{id}, « {existing_nom} », atelier « {service_nom} »)."
    )))
}

pub fn query_equipements(
    conn: &Connection,
    user: &AuthUser,
    filters: &EquipementFilters,
    limit: Option<usize>,
) -> Result<Vec<Equipement>, AppError> {
    let mut sql = String::from(EQUIPEMENT_SELECT);
    sql.push_str(" WHERE 1 = 1");
    let mut values: Vec<Value> = Vec::new();

    if user.role.has_global_scope() {
        if let Some(service_id) = filters.service_id {
            sql.push_str(" AND e.service_id = ?");
            values.push(Value::Integer(service_id));
        }
    } else {
        let service_id = user
            .service_id
            .ok_or_else(|| AppError::forbidden("Aucun atelier n'est associé à votre compte."))?;
        sql.push_str(" AND e.service_id = ?");
        values.push(Value::Integer(service_id));
    }

    if let Some(etat) = normalize_filter(&filters.etat, &ETATS, "état")? {
        sql.push_str(" AND e.etat_materiel = ?");
        values.push(Value::Text(etat));
    }

    // Période sur la date d'entrée, bornes incluses. Les dates sont validées
    // côté serveur pour qu'un export ne puisse pas contourner le filtre.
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
        sql.push_str(" AND e.date_entree >= ?");
        values.push(Value::Text(from));
    }
    if let Some(to) = date_to {
        sql.push_str(" AND e.date_entree <= ?");
        values.push(Value::Text(to));
    }

    if let Some(search) = filters
        .search
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        // Refuse explicitement une recherche trop longue au lieu de l'ignorer
        // silencieusement (sinon l'export porterait sur tout le parc).
        if search.chars().count() > 200 {
            return Err(AppError::validation(
                "La recherche est limitée à 200 caractères.",
            ));
        }
        let pattern = like_pattern(search);
        sql.push_str(
            " AND (e.numero_reparation LIKE ? ESCAPE '\\'
                OR e.reference LIKE ? ESCAPE '\\'
                OR e.numero_serie LIKE ? ESCAPE '\\'
                OR e.nom_materiel LIKE ? ESCAPE '\\'
                OR e.technicien_responsable LIKE ? ESCAPE '\\')",
        );
        for _ in 0..5 {
            values.push(Value::Text(pattern.clone()));
        }
    }

    sql.push_str(" ORDER BY e.date_entree DESC, e.id DESC");
    if let Some(limit) = limit {
        sql.push_str(&format!(" LIMIT {limit}"));
    }

    let mut stmt = conn.prepare(&sql)?;
    let rows = stmt.query_map(params_from_iter(values.iter()), map_equipement)?;
    let mut equipements = Vec::new();
    for row in rows {
        equipements.push(row?);
    }
    Ok(equipements)
}

pub(crate) fn get_equipement_scoped(
    conn: &Connection,
    user: &AuthUser,
    id: i64,
) -> Result<Equipement, AppError> {
    let mut sql = format!("{EQUIPEMENT_SELECT} WHERE e.id = ?1");
    if !user.role.has_global_scope() {
        sql.push_str(" AND e.service_id = ?2");
    }

    let result = if user.role.has_global_scope() {
        conn.query_row(&sql, params![id], map_equipement)
    } else {
        let service_id = user
            .service_id
            .ok_or_else(|| AppError::forbidden("Aucun atelier n'est associé à votre compte."))?;
        conn.query_row(&sql, params![id, service_id], map_equipement)
    };

    match result {
        Ok(equipement) => Ok(equipement),
        Err(rusqlite::Error::QueryReturnedNoRows) => Err(AppError::not_found(
            "Ce matériel est introuvable ou n'appartient pas à votre atelier.",
        )),
        // Une vraie erreur SQL ne doit pas être déguisée en « introuvable ».
        Err(err) => Err(err.into()),
    }
}

#[tauri::command]
pub fn list_equipements(
    filters: Option<EquipementFilters>,
    state: State<'_, AppState>,
) -> Result<Vec<Equipement>, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_ready_user(&conn, &state.sessions)?;
    query_equipements(&conn, &user, &filters.unwrap_or_default(), None)
}

#[tauri::command]
pub fn get_equipement(id: i64, state: State<'_, AppState>) -> Result<Equipement, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_ready_user(&conn, &state.sessions)?;
    get_equipement_scoped(&conn, &user, id)
}

pub(crate) fn create_equipement_core(
    conn: &mut Connection,
    user: &AuthUser,
    payload: &EquipementPayload,
) -> Result<Equipement, AppError> {
    auth::ensure_write_access(user)?;
    let mut clean = clean_payload(payload)?;
    // Un utilisateur standard ne peut ajouter du matériel que dans son propre
    // atelier.
    if !user.role.has_global_scope() {
        clean.service_id = user
            .service_id
            .ok_or_else(|| AppError::forbidden("Aucun atelier n'est associé à votre compte."))?;
    }
    ensure_service(conn, clean.service_id)?;
    ensure_not_duplicate(
        conn,
        clean.service_id,
        &clean.numero_reparation,
        &clean.numero_serie,
        None,
    )?;

    let tx = conn.transaction()?;
    tx.execute(
        "INSERT INTO equipements (
            service_id, numero_reparation, reference, nom_materiel, marque, modele,
            numero_serie, quantite, unite, etat_materiel, date_entree, date_sortie,
            technicien_responsable, observation, created_by, updated_at
         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
        params![
            clean.service_id,
            clean.numero_reparation,
            clean.reference,
            clean.nom_materiel,
            clean.marque,
            clean.modele,
            clean.numero_serie,
            clean.quantite,
            clean.unite,
            clean.etat_materiel,
            clean.date_entree,
            clean.date_sortie,
            clean.technicien_responsable,
            clean.observation,
            user.id,
            audit::now_iso(),
        ],
    )?;
    let id = tx.last_insert_rowid();
    let created = get_equipement_scoped(&tx, user, id)?;

    audit::record(
        &tx,
        Some(user.id),
        "CREATE_EQUIPEMENT",
        Some(id),
        format!(
            "Création de « {} » (n° {}, réf. {}) — atelier {}",
            clean.nom_materiel, clean.numero_reparation, clean.reference, created.service_nom
        ),
    )?;

    tx.commit()?;
    Ok(created)
}

#[tauri::command]
pub fn create_equipement(
    payload: EquipementPayload,
    state: State<'_, AppState>,
) -> Result<Equipement, AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_ready_user(&conn, &state.sessions)?;
    create_equipement_core(&mut conn, &user, &payload)
}

pub(crate) fn update_equipement_core(
    conn: &mut Connection,
    user: &AuthUser,
    payload: &EquipementPayload,
) -> Result<Equipement, AppError> {
    auth::ensure_write_access(user)?;
    auth::ensure_validation_access(user)?;
    let id = payload
        .id
        .ok_or_else(|| AppError::validation("L'identifiant du matériel est manquant."))?;
    let existing = get_equipement_scoped(conn, user, id)?;
    let clean = clean_payload(payload)?;
    ensure_service(conn, clean.service_id)?;
    ensure_not_duplicate(
        conn,
        clean.service_id,
        &clean.numero_reparation,
        &clean.numero_serie,
        Some(id),
    )?;

    // Détail des champs réellement modifiés pour le journal d'audit.
    let mut changes: Vec<&str> = Vec::new();
    if existing.service_id != clean.service_id {
        changes.push("atelier");
    }
    if existing.numero_reparation != clean.numero_reparation {
        changes.push("n° réparation");
    }
    if existing.reference != clean.reference {
        changes.push("référence");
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
    if existing.etat_materiel != clean.etat_materiel {
        changes.push("état");
    }
    if existing.date_entree != clean.date_entree {
        changes.push("date d'entrée");
    }
    if existing.date_sortie != clean.date_sortie {
        changes.push("date de sortie");
    }
    if existing.technicien_responsable != clean.technicien_responsable {
        changes.push("technicien");
    }
    if existing.observation != clean.observation {
        changes.push("observation");
    }
    let diff = if changes.is_empty() {
        "aucun champ modifié".to_string()
    } else {
        format!("champs modifiés: {}", changes.join(", "))
    };

    let tx = conn.transaction()?;
    tx.execute(
        "UPDATE equipements SET
            service_id = ?1, numero_reparation = ?2, reference = ?3,
            nom_materiel = ?4, marque = ?5, modele = ?6, numero_serie = ?7,
            quantite = ?8, unite = ?9, etat_materiel = ?10, date_entree = ?11,
            date_sortie = ?12, technicien_responsable = ?13, observation = ?14,
            updated_at = ?15
         WHERE id = ?16",
        params![
            clean.service_id,
            clean.numero_reparation,
            clean.reference,
            clean.nom_materiel,
            clean.marque,
            clean.modele,
            clean.numero_serie,
            clean.quantite,
            clean.unite,
            clean.etat_materiel,
            clean.date_entree,
            clean.date_sortie,
            clean.technicien_responsable,
            clean.observation,
            audit::now_iso(),
            id,
        ],
    )?;

    let updated = get_equipement_scoped(&tx, user, id)?;

    audit::record(
        &tx,
        Some(user.id),
        "UPDATE_EQUIPEMENT",
        Some(id),
        format!(
            "Modification de « {} » (n° {}, réf. {}) — atelier {} — {}",
            clean.nom_materiel, clean.numero_reparation, clean.reference, updated.service_nom, diff
        ),
    )?;

    tx.commit()?;
    Ok(updated)
}

#[tauri::command]
pub fn update_equipement(
    payload: EquipementPayload,
    state: State<'_, AppState>,
) -> Result<Equipement, AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_supervisor(&conn, &state.sessions)?;
    update_equipement_core(&mut conn, &user, &payload)
}

pub(crate) fn update_intervention_core(
    conn: &mut Connection,
    user: &AuthUser,
    payload: &InterventionPayload,
) -> Result<Equipement, AppError> {
    auth::ensure_write_access(user)?;
    let existing = get_equipement_scoped(conn, user, payload.id)?;

    let etat_materiel = payload.etat_materiel.trim().to_string();
    if !ETATS.contains(&etat_materiel.as_str()) {
        return Err(AppError::validation("L'état du matériel est invalide."));
    }

    let technicien_responsable = required(
        &payload.technicien_responsable,
        "Technicien responsable",
        150,
    )?;
    let observation = optional(&payload.observation, 2000, "Observation")?;

    let date_sortie = match payload
        .date_sortie
        .as_deref()
        .map(str::trim)
        .filter(|v| !v.is_empty())
    {
        Some(value) => Some(parse_date(value, "Date de sortie")?),
        None => None,
    };
    validate_dates(&existing.date_entree, &date_sortie)?;

    let mut changes: Vec<String> = Vec::new();
    if existing.etat_materiel != etat_materiel {
        changes.push(format!(
            "état: {} → {}",
            existing.etat_materiel, etat_materiel
        ));
    }
    if existing.date_sortie != date_sortie {
        changes.push(format!(
            "date de sortie: {} → {}",
            existing.date_sortie.as_deref().unwrap_or("—"),
            date_sortie.as_deref().unwrap_or("—")
        ));
    }
    if existing.technicien_responsable != technicien_responsable {
        changes.push(format!(
            "technicien: {} → {}",
            existing.technicien_responsable, technicien_responsable
        ));
    }
    if existing.observation != observation {
        changes.push("observation modifiée".to_string());
    }
    let summary = if changes.is_empty() {
        "Aucune valeur modifiée".to_string()
    } else {
        changes.join(" ; ")
    };

    let tx = conn.transaction()?;
    let affected = tx.execute(
        "UPDATE equipements SET
            etat_materiel = ?1, date_sortie = ?2, technicien_responsable = ?3,
            observation = ?4, updated_at = ?5
         WHERE id = ?6",
        params![
            etat_materiel,
            date_sortie,
            technicien_responsable,
            observation,
            audit::now_iso(),
            payload.id,
        ],
    )?;
    // Défense en profondeur : la ligne a déjà été chargée avec contrôle
    // d'atelier, mais on vérifie qu'exactement une ligne a été mise à jour.
    if affected != 1 {
        return Err(AppError::not_found(
            "Ce matériel est introuvable ou n'appartient pas à votre atelier.",
        ));
    }

    audit::record(
        &tx,
        Some(user.id),
        "UPDATE_INTERVENTION",
        Some(payload.id),
        format!(
            "Intervention sur « {} » (n° {}) — {}",
            existing.nom_materiel, existing.numero_reparation, summary
        ),
    )?;

    let updated = get_equipement_scoped(&tx, user, payload.id)?;
    tx.commit()?;
    Ok(updated)
}

#[tauri::command]
pub fn update_intervention(
    payload: InterventionPayload,
    state: State<'_, AppState>,
) -> Result<Equipement, AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_ready_user(&conn, &state.sessions)?;
    update_intervention_core(&mut conn, &user, &payload)
}

#[tauri::command]
pub fn delete_equipement(id: i64, state: State<'_, AppState>) -> Result<(), AppError> {
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_admin(&conn, &state.sessions)?;
    delete_equipement_core(&mut conn, &user, id)
}

pub(crate) fn delete_equipement_core(
    conn: &mut Connection,
    user: &AuthUser,
    id: i64,
) -> Result<(), AppError> {
    if !user.role.can_delete() {
        return Err(AppError::forbidden(
            "La suppression est réservée aux administrateurs.",
        ));
    }
    let existing = get_equipement_scoped(conn, user, id)?;

    let tx = conn.transaction()?;
    tx.execute("DELETE FROM equipements WHERE id = ?1", params![id])?;
    // Le journal ne possède volontairement pas de FK vers equipements afin de
    // conserver la trace même après suppression définitive.
    audit::record(
        &tx,
        Some(user.id),
        "DELETE_EQUIPEMENT",
        Some(id),
        format!(
            "Suppression de « {} » (n° {}, réf. {}) — atelier {}",
            existing.nom_materiel,
            existing.numero_reparation,
            existing.reference,
            existing.service_nom
        ),
    )?;
    tx.commit()?;
    Ok(())
}

fn csv_cell(value: &str) -> String {
    // Neutralise les formules qu'un tableur pourrait interpréter à l'ouverture
    // du CSV (injection de formule via un champ saisi par un utilisateur).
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
        "materiel".to_string()
    } else {
        slug
    }
}

/// Résume la portée d'un export (atelier + filtres actifs) pour le journal
/// d'audit, afin de savoir précisément quelles données ont quitté l'application.
fn describe_export_scope(filters: &EquipementFilters, user: &AuthUser) -> String {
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
    if let Some(etat) = filters
        .etat
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        parts.push(format!("état={etat}"));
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
    filters: &EquipementFilters,
) -> Result<(Vec<u8>, usize, String), AppError> {
    let equipements = query_equipements(conn, user, filters, None)?;

    let mut content = String::from("\u{feff}");
    content.push_str(
        "Service;N° réparation;Référence;Nom du matériel;Marque;Modèle;N° série;Quantité;Unité;\
État du matériel;Date d'entrée;Date de sortie;Technicien responsable;Observation;\
Créé par;Dernière modification\n",
    );

    for e in &equipements {
        let cells = [
            e.service_nom.clone(),
            e.numero_reparation.clone(),
            e.reference.clone(),
            e.nom_materiel.clone(),
            e.marque.clone(),
            e.modele.clone(),
            e.numero_serie.clone(),
            e.quantite.to_string(),
            e.unite.clone(),
            e.etat_materiel.clone(),
            e.date_entree.clone(),
            e.date_sortie.clone().unwrap_or_default(),
            e.technicien_responsable.clone(),
            e.observation.clone().unwrap_or_default(),
            e.created_by_nom.clone().unwrap_or_else(|| "—".to_string()),
            e.updated_at.clone().unwrap_or_default(),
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
        "materiel_{}_{}.csv",
        scope,
        Local::now().format("%Y%m%d_%H%M%S")
    );

    let count = equipements.len();
    audit::record(
        conn,
        Some(user.id),
        "EXPORT_CSV",
        None,
        format!(
            "Export CSV de {count} équipement(s) — {}",
            describe_export_scope(filters, user)
        ),
    )?;

    Ok((content.into_bytes(), count, filename))
}

#[tauri::command]
pub fn export_equipements_csv(
    filters: Option<EquipementFilters>,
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
    filters: &EquipementFilters,
) -> Result<(Vec<u8>, usize, String), AppError> {
    use rust_xlsxwriter::{Color, Format, FormatAlign, FormatBorder, Workbook};

    let equipements = query_equipements(conn, user, filters, None)?;

    let headers = [
        "Service",
        "N° réparation",
        "Référence",
        "Nom du matériel",
        "Marque",
        "Modèle",
        "N° série",
        "Quantité",
        "Unité",
        "État du matériel",
        "Date d'entrée",
        "Date de sortie",
        "Technicien responsable",
        "Observation",
        "Créé par",
        "Dernière modification",
    ];
    let widths: [f64; 16] = [
        22.0, 18.0, 18.0, 30.0, 14.0, 16.0, 20.0, 10.0, 10.0, 16.0, 13.0, 13.0, 22.0, 40.0,
        20.0, 22.0,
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
    worksheet.set_name("Matériel")?;
    worksheet.set_freeze_panes(1, 0)?;
    worksheet.set_row_height(0, 24.0)?;

    for (col, header) in headers.iter().enumerate() {
        worksheet.write_string_with_format(0, col as u16, *header, &header_format)?;
        worksheet.set_column_width(col as u16, widths[col])?;
    }

    for (index, e) in equipements.iter().enumerate() {
        let row = (index + 1) as u32;
        let values = [
            e.service_nom.clone(),
            e.numero_reparation.clone(),
            e.reference.clone(),
            e.nom_materiel.clone(),
            e.marque.clone(),
            e.modele.clone(),
            e.numero_serie.clone(),
            e.unite.clone(),
            e.etat_materiel.clone(),
            e.date_entree.clone(),
            e.date_sortie.clone().unwrap_or_default(),
            e.technicien_responsable.clone(),
            e.observation.clone().unwrap_or_default(),
            e.created_by_nom.clone().unwrap_or_else(|| "—".to_string()),
            e.updated_at.clone().unwrap_or_default(),
        ];
        for (col, value) in values.iter().enumerate() {
            let target_col = if col < 7 { col } else { col + 1 };
            let format = if target_col == 13 {
                &wrap_format
            } else {
                &body_format
            };
            worksheet.write_string_with_format(row, target_col as u16, value.as_str(), format)?;
        }
        worksheet.write_number_with_format(row, 7, e.quantite as f64, &number_format)?;
    }

    if !equipements.is_empty() {
        worksheet.autofilter(0, 0, equipements.len() as u32, (headers.len() - 1) as u16)?;
    }

    let scope = if user.role.has_global_scope() {
        "tous-ateliers".to_string()
    } else {
        slugify(user.service_nom.as_deref().unwrap_or("atelier"))
    };
    let filename = format!(
        "materiel_{}_{}.xlsx",
        scope,
        Local::now().format("%Y%m%d_%H%M%S")
    );

    let bytes = workbook.save_to_buffer()?;

    let count = equipements.len();
    audit::record(
        conn,
        Some(user.id),
        "EXPORT_EXCEL",
        None,
        format!(
            "Export Excel de {count} équipement(s) — {}",
            describe_export_scope(filters, user)
        ),
    )?;

    Ok((bytes, count, filename))
}

#[tauri::command]
pub fn export_equipements_excel(
    filters: Option<EquipementFilters>,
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

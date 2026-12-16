use std::collections::HashMap;

use rusqlite::{params, Connection};
use tauri::State;

use crate::auth;
use crate::equipements::{query_equipements, ETATS};
use crate::error::AppError;
use crate::models::{
    AuthUser, DashboardStats, EquipementFilters, EtatRepartition, GlobalStats, ServiceStats,
};
use crate::AppState;

fn service_stats(
    conn: &Connection,
    service_id: i64,
    nom: &str,
    description: &str,
) -> Result<ServiceStats, AppError> {
    let (total, quantite_totale): (i64, i64) = conn.query_row(
        "SELECT COUNT(*), COALESCE(SUM(quantite), 0)
         FROM equipements WHERE service_id = ?1",
        params![service_id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;

    let mut etats: HashMap<String, i64> = ETATS.iter().map(|e| (e.to_string(), 0)).collect();
    {
        let mut stmt = conn.prepare(
            "SELECT etat_materiel, COUNT(*) FROM equipements
             WHERE service_id = ?1 GROUP BY etat_materiel",
        )?;
        let rows = stmt.query_map(params![service_id], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        })?;
        for row in rows {
            let (etat, count) = row?;
            etats.insert(etat, count);
        }
    }

    let get = |map: &HashMap<String, i64>, key: &str| *map.get(key).unwrap_or(&0);

    Ok(ServiceStats {
        service_id,
        nom: nom.to_string(),
        description: description.to_string(),
        total,
        quantite_totale,
        fonctionnels: get(&etats, "Fonctionnel"),
        en_panne: get(&etats, "En panne"),
        en_reparation: get(&etats, "En réparation"),
        en_attente: get(&etats, "En attente"),
        reformes: get(&etats, "Réformé"),
        par_etat: ETATS
            .iter()
            .map(|etat| EtatRepartition {
                etat: etat.to_string(),
                count: get(&etats, etat),
            })
            .collect(),
    })
}

fn combine(services: &[ServiceStats]) -> GlobalStats {
    let mut par_etat: HashMap<String, i64> = ETATS.iter().map(|e| (e.to_string(), 0)).collect();

    for service in services {
        for item in &service.par_etat {
            *par_etat.entry(item.etat.clone()).or_insert(0) += item.count;
        }
    }

    let get = |map: &HashMap<String, i64>, key: &str| *map.get(key).unwrap_or(&0);

    GlobalStats {
        total: services.iter().map(|s| s.total).sum(),
        quantite_totale: services.iter().map(|s| s.quantite_totale).sum(),
        fonctionnels: services.iter().map(|s| s.fonctionnels).sum(),
        en_panne: services.iter().map(|s| s.en_panne).sum(),
        en_reparation: services.iter().map(|s| s.en_reparation).sum(),
        en_attente: services.iter().map(|s| s.en_attente).sum(),
        reformes: services.iter().map(|s| s.reformes).sum(),
        par_etat: ETATS
            .iter()
            .map(|etat| EtatRepartition {
                etat: etat.to_string(),
                count: get(&par_etat, etat),
            })
            .collect(),
    }
}

pub(crate) fn dashboard_stats(
    conn: &Connection,
    user: &AuthUser,
) -> Result<DashboardStats, AppError> {
    let mut stmt = conn.prepare("SELECT id, nom, description FROM services ORDER BY id")?;
    let rows = stmt.query_map([], |row| {
        Ok((
            row.get::<_, i64>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, String>(2)?,
        ))
    })?;

    let mut services: Vec<ServiceStats> = Vec::new();
    for row in rows {
        let (id, nom, description) = row?;
        if !user.role.has_global_scope() && Some(id) != user.service_id {
            continue;
        }
        services.push(service_stats(conn, id, &nom, &description)?);
    }

    if !user.role.has_global_scope() && services.is_empty() {
        return Err(AppError::forbidden(
            "Aucun atelier n'est associé à votre compte.",
        ));
    }

    let global = combine(&services);
    let derniers = query_equipements(conn, user, &EquipementFilters::default(), Some(6))?;
    let reparations = crate::reparations::reparation_stats(conn, user)?;

    Ok(DashboardStats {
        services,
        global,
        derniers,
        reparations,
    })
}

#[tauri::command]
pub fn get_dashboard_stats(state: State<'_, AppState>) -> Result<DashboardStats, AppError> {
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let user = auth::require_ready_user(&conn, &state.sessions)?;
    dashboard_stats(&conn, &user)
}

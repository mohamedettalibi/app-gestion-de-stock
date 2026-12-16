mod audit;
mod auth;
mod backup;
mod db;
mod equipements;
mod error;
mod models;
mod reparations;
mod stats;
mod users;

#[cfg(feature = "server")]
mod http;

use std::path::PathBuf;
use std::sync::Mutex;

use rusqlite::Connection;
use tauri::Manager;

/// Lance le serveur HTTP (mode web, derrière nginx). Compilé uniquement avec la
/// feature `server` : `cargo run --features server --bin atelierpro-server`.
#[cfg(feature = "server")]
pub fn serve_http() -> Result<(), String> {
    http::serve()
}

pub struct AppState {
    pub conn: Mutex<Connection>,
    pub sessions: auth::SessionStore,
    /// Dossier contenant la base et le sous-dossier `backups/`.
    pub data_dir: PathBuf,
}

impl AppState {
    fn new(conn: Connection, data_dir: PathBuf) -> Self {
        Self {
            conn: Mutex::new(conn),
            sessions: auth::SessionStore::default(),
            data_dir,
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = db::data_dir(app.handle())?;
            let conn = db::init_at(&data_dir)?;
            // Préchauffe le hash Argon2 factice (évite un pic de coût au
            // premier échec de connexion sur un identifiant inconnu).
            auth::warm_up();
            app.manage(AppState::new(conn, data_dir));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            auth::login,
            auth::logout,
            auth::get_session,
            auth::change_own_password,
            auth::list_services,
            auth::create_service,
            equipements::list_equipements,
            equipements::get_equipement,
            equipements::create_equipement,
            equipements::update_equipement,
            equipements::update_intervention,
            equipements::delete_equipement,
            equipements::export_equipements_csv,
            equipements::export_equipements_excel,
            reparations::create_reparation,
            reparations::update_reparation,
            reparations::change_reparation_statut,
            reparations::expedier_reparation,
            reparations::delete_reparation,
            reparations::export_reparations_csv,
            reparations::export_reparations_excel,
            stats::get_dashboard_stats,
            users::list_users,
            users::create_user,
            users::update_user,
            users::reset_password,
            users::set_user_actif,
            users::unlock_user,
            users::delete_user,
            audit::list_audit_logs,
            backup::list_backups_command,
            backup::create_backup_command,
            backup::restore_backup_command,
            backup::delete_backup_command,
            backup::export_backup_command,
        ])
        .run(tauri::generate_context!())
        .expect("Erreur au lancement de l'application AtelierPro");
}

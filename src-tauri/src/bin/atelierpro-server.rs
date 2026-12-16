//! Serveur HTTP autonome (déploiement web).
//!
//! Compilation : `cargo build --release --features server --bin atelierpro-server`
//! Lancement    : `ATELIERPRO_DATA_DIR=/var/lib/atelierpro atelierpro-server`
//!
//! Le frontend statique est servi par nginx qui relaie `/api` vers ce serveur.

fn main() {
    if let Err(err) = gestion_materiel_lib::serve_http() {
        eprintln!("[atelierpro] arrêt du serveur : {err}");
        std::process::exit(1);
    }
}

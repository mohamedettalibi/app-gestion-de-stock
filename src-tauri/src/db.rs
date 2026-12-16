use std::fs;
use std::path::{Path, PathBuf};

use rand_core::{OsRng, RngCore};
use rusqlite::{params, Connection, OptionalExtension};
use tauri::{AppHandle, Manager};

use crate::auth;
use crate::error::AppError;

const DB_FILE_NAME: &str = "atelierpro.db";

pub fn data_dir(app: &AppHandle) -> Result<PathBuf, AppError> {
    app.path().app_data_dir().map_err(|err| {
        eprintln!("[ateliermgr][path] {err}");
        AppError::internal("Impossible de localiser le dossier de données.")
    })
}

/// Initialise la base dans un dossier donné. Utilisé par l'application desktop
/// (via `app_data_dir`) et par le serveur HTTP (via `ATELIERPRO_DATA_DIR`).
pub fn init_at(data_dir: &Path) -> Result<Connection, AppError> {
    fs::create_dir_all(data_dir)?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // Dossier privé (0700) : protège aussi les fichiers -wal/-shm créés
        // par SQLite, pas seulement la base principale.
        let _ = fs::set_permissions(data_dir, fs::Permissions::from_mode(0o700));
    }

    let db_path: PathBuf = data_dir.join(DB_FILE_NAME);

    let conn = Connection::open(&db_path)?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&db_path, fs::Permissions::from_mode(0o600));
    }

    conn.execute_batch(
        "PRAGMA journal_mode = WAL;
         PRAGMA foreign_keys = ON;
         PRAGMA busy_timeout = 5000;
         PRAGMA synchronous = NORMAL;",
    )?;

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        // Les fichiers annexes WAL/SHM contiennent aussi des données métier.
        for suffix in ["-wal", "-shm"] {
            let side = data_dir.join(format!("{DB_FILE_NAME}{suffix}"));
            if side.exists() {
                let _ = fs::set_permissions(&side, fs::Permissions::from_mode(0o600));
            }
        }
    }

    create_schema(&conn)?;
    migrate_schema(&conn)?;
    seed(&conn)?;

    Ok(conn)
}

fn create_schema(conn: &Connection) -> Result<(), AppError> {
    conn.execute_batch(
        r#"
        CREATE TABLE IF NOT EXISTS services (
            id          INTEGER PRIMARY KEY AUTOINCREMENT,
            nom         TEXT NOT NULL UNIQUE,
            description TEXT NOT NULL DEFAULT '',
            gestion_stock      INTEGER NOT NULL DEFAULT 1
                                CHECK (gestion_stock IN (0, 1)),
            gestion_reparation INTEGER NOT NULL DEFAULT 1
                                CHECK (gestion_reparation IN (0, 1))
        );

        CREATE TABLE IF NOT EXISTS users (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            username      TEXT NOT NULL COLLATE NOCASE UNIQUE,
            nom_complet   TEXT NOT NULL,
            password_hash TEXT NOT NULL,
            role          TEXT NOT NULL
                            CHECK (role IN ('ADMIN', 'MANAGER', 'USER', 'DASHBOARD')),
            service_id    INTEGER REFERENCES services(id) ON DELETE RESTRICT,
            actif         INTEGER NOT NULL DEFAULT 1 CHECK (actif IN (0, 1)),
            must_change_password INTEGER NOT NULL DEFAULT 0
                                    CHECK (must_change_password IN (0, 1)),
            failed_login_attempts INTEGER NOT NULL DEFAULT 0
                                    CHECK (failed_login_attempts >= 0),
            locked_until  TEXT,
            created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
            CHECK (role IN ('ADMIN', 'MANAGER', 'DASHBOARD') OR service_id IS NOT NULL)
        );

        CREATE TABLE IF NOT EXISTS equipements (
            id                    INTEGER PRIMARY KEY AUTOINCREMENT,
            service_id            INTEGER NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
            numero_reparation     TEXT NOT NULL,
            reference             TEXT NOT NULL,
            nom_materiel          TEXT NOT NULL,
            marque                TEXT NOT NULL,
            modele                TEXT NOT NULL,
            numero_serie          TEXT NOT NULL,
            quantite              INTEGER NOT NULL DEFAULT 1 CHECK (quantite > 0),
            unite                 TEXT NOT NULL,
            etat_materiel         TEXT NOT NULL CHECK (etat_materiel IN
                                    ('Fonctionnel', 'En panne', 'En réparation', 'En attente', 'Réformé')),
            date_entree           TEXT NOT NULL,
            date_sortie           TEXT,
            technicien_responsable TEXT NOT NULL,
            observation           TEXT,
            created_by            INTEGER REFERENCES users(id) ON DELETE SET NULL,
            updated_at            TEXT
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
            id             INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id        INTEGER,
            action         TEXT NOT NULL,
            equipement_id  INTEGER,
            reparation_id  INTEGER,
            details        TEXT,
            timestamp      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
        );

        -- Dossiers de réparation : flux distinct du stock, avec un lien
        -- facultatif vers un équipement du stock. Les 14 champs historiques de
        -- `equipements` restent inchangés.
        CREATE TABLE IF NOT EXISTS reparations (
            id                    INTEGER PRIMARY KEY AUTOINCREMENT,
            service_id            INTEGER NOT NULL REFERENCES services(id) ON DELETE RESTRICT,
            equipement_id         INTEGER REFERENCES equipements(id) ON DELETE SET NULL,
            numero_reparation     TEXT NOT NULL,
            provenance            TEXT NOT NULL,
            date_reception        TEXT NOT NULL,
            panne_declaree        TEXT NOT NULL,
            nom_materiel          TEXT NOT NULL,
            marque                TEXT NOT NULL DEFAULT '',
            modele                TEXT NOT NULL DEFAULT '',
            numero_serie          TEXT NOT NULL DEFAULT '',
            quantite              INTEGER NOT NULL DEFAULT 1 CHECK (quantite > 0),
            unite                 TEXT NOT NULL DEFAULT 'Unité',
            statut_reparation     TEXT NOT NULL DEFAULT 'EN_ATTENTE_DIAGNOSTIC'
                                    CHECK (statut_reparation IN
                                        ('EN_ATTENTE_DIAGNOSTIC', 'EN_COURS_REPARATION',
                                         'EN_ATTENTE_PIECES', 'REPARE', 'IRREPARABLE',
                                         'EXPEDIE_RETOURNE')),
            diagnostic_technicien TEXT,
            travaux_effectues     TEXT,
            pieces_remplacees     TEXT,
            technicien_responsable TEXT NOT NULL,
            priorite              TEXT NOT NULL DEFAULT 'NORMALE'
                                    CHECK (priorite IN ('NORMALE', 'URGENTE', 'CRITIQUE')),
            date_fin_reparation   TEXT,
            date_sortie           TEXT,
            destinataire_retour   TEXT,
            bon_sortie            TEXT,
            created_by            INTEGER REFERENCES users(id) ON DELETE SET NULL,
            created_at            TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
            updated_at            TEXT
        );

        -- Historique détaillé des changements de statut et des actions du
        -- dossier (timeline affichée dans la fiche de réparation).
        CREATE TABLE IF NOT EXISTS reparation_events (
            id            INTEGER PRIMARY KEY AUTOINCREMENT,
            reparation_id INTEGER NOT NULL REFERENCES reparations(id) ON DELETE CASCADE,
            user_id       INTEGER,
            action        TEXT NOT NULL,
            ancien_statut TEXT,
            nouveau_statut TEXT,
            details       TEXT,
            created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
        );

        CREATE INDEX IF NOT EXISTS idx_equipements_service
            ON equipements(service_id);
        CREATE INDEX IF NOT EXISTS idx_equipements_etat
            ON equipements(etat_materiel);
        CREATE INDEX IF NOT EXISTS idx_equipements_date_entree
            ON equipements(date_entree DESC);
        CREATE INDEX IF NOT EXISTS idx_audit_timestamp
            ON audit_logs(timestamp DESC);
        CREATE INDEX IF NOT EXISTS idx_users_service
            ON users(service_id);
        CREATE INDEX IF NOT EXISTS idx_reparations_statut
            ON reparations(statut_reparation);
        CREATE INDEX IF NOT EXISTS idx_reparations_priorite
            ON reparations(priorite);
        CREATE INDEX IF NOT EXISTS idx_reparations_date_reception
            ON reparations(date_reception DESC);
        CREATE INDEX IF NOT EXISTS idx_reparation_events_dossier
            ON reparation_events(reparation_id, id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_reparations_numero_service
            ON reparations(service_id, numero_reparation COLLATE NOCASE);

        -- Planification des sauvegardes SQLite : une seule ligne de réglage,
        -- modifiable uniquement par un administrateur.
        CREATE TABLE IF NOT EXISTS backup_schedule (
            id                   INTEGER PRIMARY KEY CHECK (id = 1),
            enabled              INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
            frequency            TEXT NOT NULL DEFAULT 'WEEKLY'
                                 CHECK (frequency IN ('WEEKLY', 'BIWEEKLY', 'MONTHLY', 'CUSTOM')),
            custom_days          INTEGER
                                 CHECK (custom_days IS NULL OR (custom_days >= 1 AND custom_days <= 3650)),
            next_run_at          TEXT,
            last_run_at          TEXT,
            last_backup_filename TEXT,
            updated_at           TEXT,
            updated_by           INTEGER
        );
        INSERT OR IGNORE INTO backup_schedule (id, enabled, frequency)
        VALUES (1, 0, 'WEEKLY');

        PRAGMA user_version = 7;
        "#,
    )?;
    Ok(())
}

/// Migration compatible avec les bases créées avant l'ajout du verrouillage et
/// du changement de mot de passe obligatoire. `ALTER TABLE ... ADD COLUMN` est
/// idempotent ici car chaque colonne est testée avant d'être ajoutée.
pub(crate) fn migrate_schema(conn: &Connection) -> Result<(), AppError> {
    let mut columns = std::collections::HashSet::new();
    {
        let mut stmt = conn.prepare("PRAGMA table_info(users)")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
        for row in rows {
            columns.insert(row?);
        }
    }

    if !columns.contains("must_change_password") {
        conn.execute_batch(
            "ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0
                CHECK (must_change_password IN (0, 1));",
        )?;
    }
    if !columns.contains("failed_login_attempts") {
        conn.execute_batch(
            "ALTER TABLE users ADD COLUMN failed_login_attempts INTEGER NOT NULL DEFAULT 0
                CHECK (failed_login_attempts >= 0);",
        )?;
    }
    if !columns.contains("locked_until") {
        conn.execute_batch("ALTER TABLE users ADD COLUMN locked_until TEXT;")?;
    }

    // Rôles étendus (MANAGER et DASHBOARD) : SQLite ne sait pas modifier une
    // contrainte CHECK. La table est reconstruite sans perte de données, puis
    // les index et clés étrangères sont rétablis.
    let users_sql: Option<String> = conn
        .query_row(
            "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'users'",
            [],
            |row| row.get(0),
        )
        .optional()?;
    let needs_role_migration = users_sql
        .as_deref()
        .map(|sql| !sql.contains("'MANAGER'") || !sql.contains("'DASHBOARD'"))
        .unwrap_or(false);

    if needs_role_migration {
        conn.execute_batch("PRAGMA foreign_keys = OFF;")?;
        let migration = (|| -> Result<(), AppError> {
            let tx = conn.unchecked_transaction()?;
            tx.execute_batch(
                r#"
                CREATE TABLE users_new (
                    id            INTEGER PRIMARY KEY AUTOINCREMENT,
                    username      TEXT NOT NULL COLLATE NOCASE UNIQUE,
                    nom_complet   TEXT NOT NULL,
                    password_hash TEXT NOT NULL,
                    role          TEXT NOT NULL
                                    CHECK (role IN ('ADMIN', 'MANAGER', 'USER', 'DASHBOARD')),
                    service_id    INTEGER REFERENCES services(id) ON DELETE RESTRICT,
                    actif         INTEGER NOT NULL DEFAULT 1 CHECK (actif IN (0, 1)),
                    must_change_password INTEGER NOT NULL DEFAULT 0
                                            CHECK (must_change_password IN (0, 1)),
                    failed_login_attempts INTEGER NOT NULL DEFAULT 0
                                            CHECK (failed_login_attempts >= 0),
                    locked_until  TEXT,
                    created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
                    CHECK (role IN ('ADMIN', 'MANAGER', 'DASHBOARD') OR service_id IS NOT NULL)
                );
                INSERT INTO users_new (
                    id, username, nom_complet, password_hash, role, service_id, actif,
                    must_change_password, failed_login_attempts, locked_until, created_at
                )
                SELECT id, username, nom_complet, password_hash, role, service_id, actif,
                       must_change_password, failed_login_attempts, locked_until, created_at
                FROM users;
                DROP TABLE users;
                ALTER TABLE users_new RENAME TO users;
                CREATE INDEX IF NOT EXISTS idx_users_service ON users(service_id);
                "#,
            )?;
            tx.commit()?;
            Ok(())
        })();
        conn.execute_batch("PRAGMA foreign_keys = ON;")?;
        migration?;
    }

    // Activités proposées par chaque atelier (stock, réparation ou les deux).
    // Les ateliers existants conservent le comportement historique : les deux.
    let mut service_columns = std::collections::HashSet::new();
    {
        let mut stmt = conn.prepare("PRAGMA table_info(services)")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
        for row in rows {
            service_columns.insert(row?);
        }
    }
    if !service_columns.contains("gestion_stock") {
        conn.execute_batch(
            "ALTER TABLE services ADD COLUMN gestion_stock INTEGER NOT NULL DEFAULT 1;",
        )?;
    }
    if !service_columns.contains("gestion_reparation") {
        conn.execute_batch(
            "ALTER TABLE services ADD COLUMN gestion_reparation INTEGER NOT NULL DEFAULT 1;",
        )?;
    }

    // Journal d'audit : colonne dédiée aux dossiers de réparation (les bases
    // antérieures ne l'ont pas encore). Les événements restent lisibles même
    // après suppression du dossier : aucune clé étrangère n'est posée.
    let mut audit_columns = std::collections::HashSet::new();
    {
        let mut stmt = conn.prepare("PRAGMA table_info(audit_logs)")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
        for row in rows {
            audit_columns.insert(row?);
        }
    }
    if !audit_columns.contains("reparation_id") {
        conn.execute_batch("ALTER TABLE audit_logs ADD COLUMN reparation_id INTEGER;")?;
    }
    // L'index dépend de la colonne : il est créé après la migration ci-dessus,
    // y compris pour les bases antérieures à l'ajout des réparations.
    conn.execute_batch(
        "CREATE INDEX IF NOT EXISTS idx_audit_reparation
            ON audit_logs(reparation_id);",
    )?;
    // Index redondant : l'index unique (service_id, numero_reparation) couvre
    // déjà les recherches par atelier. On l'enlève des bases existantes.
    conn.execute_batch("DROP INDEX IF EXISTS idx_reparations_service;")?;

    // Suppression du champ de validation : SQLite reconstruit la définition
    // des tables concernées. L'index dépendant de la colonne est retiré avant.
    let mut equipement_columns = std::collections::HashSet::new();
    {
        let mut stmt = conn.prepare("PRAGMA table_info(equipements)")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
        for row in rows {
            equipement_columns.insert(row?);
        }
    }
    if equipement_columns.contains("validation") {
        conn.execute_batch(
            "DROP INDEX IF EXISTS idx_equipements_validation;
             ALTER TABLE equipements DROP COLUMN validation;",
        )?;
    }

    let mut reparation_columns = std::collections::HashSet::new();
    {
        let mut stmt = conn.prepare("PRAGMA table_info(reparations)")?;
        let rows = stmt.query_map([], |row| row.get::<_, String>(1))?;
        for row in rows {
            reparation_columns.insert(row?);
        }
    }
    if reparation_columns.contains("validation") {
        conn.execute_batch("ALTER TABLE reparations DROP COLUMN validation;")?;
    }

    // Planification des sauvegardes : table créée aussi après restauration
    // d'une sauvegarde produite par une version antérieure.
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS backup_schedule (
            id                   INTEGER PRIMARY KEY CHECK (id = 1),
            enabled              INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
            frequency            TEXT NOT NULL DEFAULT 'WEEKLY'
                                 CHECK (frequency IN ('WEEKLY', 'BIWEEKLY', 'MONTHLY', 'CUSTOM')),
            custom_days          INTEGER
                                 CHECK (custom_days IS NULL OR (custom_days >= 1 AND custom_days <= 3650)),
            next_run_at          TEXT,
            last_run_at          TEXT,
            last_backup_filename TEXT,
            updated_at           TEXT,
            updated_by           INTEGER
        );
        INSERT OR IGNORE INTO backup_schedule (id, enabled, frequency)
        VALUES (1, 0, 'WEEKLY');
        PRAGMA user_version = 7;",
    )?;
    Ok(())
}

/// Génère un mot de passe initial aléatoire (aucun secret en dur).
/// Sélection sans biais modulo sur un alphabet sans caractères ambigus.
fn generate_admin_password() -> String {
    const ALPHABET: &[u8] = b"ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#%*";
    const LEN: usize = 24;
    let cap = ALPHABET.len() as u16;
    let max = (256 / cap) * cap;
    let mut out = String::with_capacity(LEN);
    let mut bytes = [0u8; 32];
    while out.len() < LEN {
        OsRng.fill_bytes(&mut bytes);
        for &byte in &bytes {
            if (byte as u16) < max {
                out.push(ALPHABET[(byte as u16 % cap) as usize] as char);
                if out.len() == LEN {
                    break;
                }
            }
        }
    }
    out
}

/// Chemin du fichier contenant le mot de passe initial généré. Il vit à côté
/// de la base, dans le dossier de données déjà protégé en 0700/0600.
pub(crate) fn initial_password_path(conn: &Connection) -> Option<PathBuf> {
    conn.path()
        .and_then(|path| Path::new(path).parent())
        .map(|dir| dir.join("admin-initial-password.txt"))
}

/// Écrit (en 0600) le mot de passe initial généré pour que l'utilisateur
/// puisse le récupérer même en mode desktop, où les logs ne sont pas visibles.
fn write_initial_password_file(conn: &Connection, password: &str) -> Option<PathBuf> {
    let path = initial_password_path(conn)?;
    let content = format!(
        "AtelierPro - mot de passe initial du compte administrateur\n\
         \n\
         Identifiant : admin\n\
         Mot de passe : {password}\n\
         \n\
         Ce mot de passe doit être changé dès la première connexion.\n\
         Ce fichier est supprimé automatiquement après ce changement.\n"
    );
    if fs::write(&path, content).is_err() {
        return None;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }
    Some(path)
}

/// Supprime le fichier du mot de passe initial une fois celui-ci remplacé.
pub(crate) fn remove_initial_password_file(conn: &Connection) {
    if let Some(path) = initial_password_path(conn) {
        let _ = fs::remove_file(path);
    }
}

pub(crate) fn seed(conn: &Connection) -> Result<(), AppError> {
    conn.execute(
        "INSERT OR IGNORE INTO services (nom, description) VALUES (?1, ?2)",
        params![
            "Atelier Radar",
            "Maintenance et suivi du matériel radar et des équipements associés."
        ],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO services (nom, description) VALUES (?1, ?2)",
        params![
            "Atelier Radio",
            "Maintenance et suivi du matériel radio, des postes et des accessoires."
        ],
    )?;
    conn.execute(
        "INSERT OR IGNORE INTO services (nom, description) VALUES (?1, ?2)",
        params![
            "Atelier Informatique",
            "Maintenance et suivi du parc informatique, des serveurs et des périphériques."
        ],
    )?;

    // Le compte initial n'est créé que si la base ne contient encore aucun
    // utilisateur. Vérifier le seul nom « admin » recréerait un compte par
    // défaut avec un mot de passe connu dès que l'administrateur est renommé
    // ou supprimé.
    let user_count: i64 = conn.query_row("SELECT COUNT(*) FROM users", [], |row| row.get(0))?;

    if user_count == 0 {
        // Aucun mot de passe n'est écrit en dur : on lit
        // ATELIERPRO_ADMIN_PASSWORD, sinon on génère un secret aléatoire
        // affiché une seule fois au démarrage.
        let configured = std::env::var("ATELIERPRO_ADMIN_PASSWORD").ok();
        let generated = configured.is_none();
        let password = match configured {
            Some(value) => {
                let value = value.trim().to_string();
                if value.chars().count() < 8 {
                    return Err(AppError::validation(
                        "ATELIERPRO_ADMIN_PASSWORD doit contenir au moins 8 caractères.",
                    ));
                }
                value
            }
            None => generate_admin_password(),
        };
        let password_hash = auth::hash_password(&password)?;
        conn.execute(
            "INSERT INTO users (
                username, nom_complet, password_hash, role, service_id, actif,
                must_change_password
             ) VALUES ('admin', 'Administrateur', ?1, 'ADMIN', NULL, 1, 1)",
            params![password_hash],
        )?;
        if generated {
            eprintln!("[atelierpro] Compte admin créé. Mot de passe initial généré : {password}");
            eprintln!(
                "[atelierpro] Ce mot de passe n'est affiché qu'une fois ; le changement est obligatoire à la première connexion."
            );
            if let Some(path) = write_initial_password_file(conn, &password) {
                eprintln!(
                    "[atelierpro] Mot de passe également écrit dans {} (supprimé au premier changement).",
                    path.display()
                );
            }
        }
    }

    Ok(())
}

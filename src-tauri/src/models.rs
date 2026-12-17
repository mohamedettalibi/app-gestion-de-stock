use serde::{Deserialize, Serialize};

/// Rôle applicatif. Les valeurs sérialisées correspondent exactement à la base.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Role {
    Admin,
    Manager,
    User,
    Dashboard,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Role::Admin => "ADMIN",
            Role::Manager => "MANAGER",
            Role::User => "USER",
            Role::Dashboard => "DASHBOARD",
        }
    }

    pub fn from_db(value: &str) -> Option<Self> {
        match value {
            "ADMIN" => Some(Role::Admin),
            "MANAGER" => Some(Role::Manager),
            "USER" => Some(Role::User),
            "DASHBOARD" => Some(Role::Dashboard),
            _ => None,
        }
    }

    /// Accès complet : comptes, ateliers, sauvegardes et journal d'audit.
    pub fn is_admin(self) -> bool {
        matches!(self, Role::Admin)
    }

    /// Les rôles globaux consultent tous les ateliers ; seul `USER` est
    /// cloisonné à son atelier de rattachement.
    pub fn has_global_scope(self) -> bool {
        !matches!(self, Role::User)
    }

    /// Un compte de consultation ne peut effectuer aucune écriture métier.
    pub fn can_write(self) -> bool {
        !matches!(self, Role::Dashboard)
    }

    /// Droits de supervision : modification du matériel.
    pub fn can_validate(self) -> bool {
        matches!(self, Role::Admin | Role::Manager)
    }

    /// Suppression définitive de données : réservée aux administrateurs.
    pub fn can_delete(self) -> bool {
        matches!(self, Role::Admin)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Service {
    pub id: i64,
    pub nom: String,
    pub description: String,
    /// L'atelier gère-t-il le stock de matériel ?
    pub gestion_stock: bool,
    /// L'atelier traite-t-il des dossiers de réparation ?
    pub gestion_reparation: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateServicePayload {
    pub nom: String,
    pub description: String,
    pub gestion_stock: bool,
    pub gestion_reparation: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthUser {
    pub id: i64,
    pub username: String,
    pub nom_complet: String,
    pub role: Role,
    pub service_id: Option<i64>,
    pub service_nom: Option<String>,
    /// Capacités de l'atelier de rattachement (`None` pour un admin global).
    pub service_gestion_stock: Option<bool>,
    pub service_gestion_reparation: Option<bool>,
    pub actif: bool,
    pub created_at: String,
    /// Vrai lorsqu'un administrateur a défini un mot de passe temporaire ou
    /// lorsque le compte initial n'a pas encore été sécurisé.
    pub must_change_password: bool,
    /// Nombre d'échecs consécutifs depuis la dernière connexion réussie.
    pub failed_login_attempts: i64,
    /// Date ISO de fin de verrouillage, `None` si le compte n'est pas bloqué.
    pub locked_until: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Equipement {
    pub id: i64,
    pub service_id: i64,
    pub service_nom: String,
    pub numero_reparation: String,
    pub reference: String,
    pub nom_materiel: String,
    pub marque: String,
    pub modele: String,
    pub numero_serie: String,
    pub quantite: i64,
    pub unite: String,
    pub etat_materiel: String,
    pub date_entree: String,
    pub date_sortie: Option<String>,
    pub technicien_responsable: String,
    pub observation: Option<String>,
    pub created_by: Option<i64>,
    pub created_by_nom: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipementFilters {
    pub search: Option<String>,
    pub etat: Option<String>,
    pub service_id: Option<i64>,
    /// Période sur la date d'entrée (format AAAA-MM-JJ, bornes incluses).
    pub date_from: Option<String>,
    pub date_to: Option<String>,
}

impl Default for EquipementFilters {
    fn default() -> Self {
        Self {
            search: None,
            etat: None,
            service_id: None,
            date_from: None,
            date_to: None,
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquipementPayload {
    /// Renseigné uniquement en modification.
    pub id: Option<i64>,
    pub service_id: i64,
    pub numero_reparation: String,
    pub reference: String,
    pub nom_materiel: String,
    pub marque: String,
    pub modele: String,
    pub numero_serie: String,
    pub quantite: i64,
    pub unite: String,
    pub etat_materiel: String,
    pub date_entree: String,
    pub date_sortie: Option<String>,
    pub technicien_responsable: String,
    pub observation: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InterventionPayload {
    pub id: i64,
    pub etat_materiel: String,
    pub date_sortie: Option<String>,
    pub technicien_responsable: String,
    pub observation: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EtatRepartition {
    pub etat: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServiceStats {
    pub service_id: i64,
    pub nom: String,
    pub description: String,
    pub total: i64,
    pub quantite_totale: i64,
    pub fonctionnels: i64,
    pub en_panne: i64,
    pub en_reparation: i64,
    pub en_attente: i64,
    pub reformes: i64,
    pub par_etat: Vec<EtatRepartition>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GlobalStats {
    pub total: i64,
    pub quantite_totale: i64,
    pub fonctionnels: i64,
    pub en_panne: i64,
    pub en_reparation: i64,
    pub en_attente: i64,
    pub reformes: i64,
    pub par_etat: Vec<EtatRepartition>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DashboardStats {
    pub services: Vec<ServiceStats>,
    pub global: GlobalStats,
    pub derniers: Vec<Equipement>,
    pub reparations: ReparationStats,
}

/* -------------------------------------------------------------------------- */
/*                          Réparations (flux dédié)                          */
/* -------------------------------------------------------------------------- */

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reparation {
    pub id: i64,
    pub service_id: i64,
    pub service_nom: String,
    pub numero_ordre: i64,
    pub date_perception: String,
    pub reference: String,
    pub numero_fiche_arrivee: String,
    pub designation_materiel: String,
    pub numero_serie: String,
    pub unite: String,
    pub panne_signalee: String,
    pub diagnostic_interne: String,
    pub nature_intervention: Option<String>,
    pub numero_fiche_diagnostic: String,
    pub date_envoi: Option<String>,
    pub situation_actuelle: Option<String>,
    pub date_reversement: Option<String>,
    pub reference_reversement: String,
    pub observation: String,
    pub created_by: Option<i64>,
    pub created_by_nom: Option<String>,
    pub created_at: String,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReparationFilters {
    pub search: Option<String>,
    pub situation: Option<String>,
    pub nature: Option<String>,
    pub service_id: Option<i64>,
    pub date_from: Option<String>,
    pub date_to: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReparationPayload {
    pub id: Option<i64>,
    pub service_id: i64,
    pub numero_ordre: Option<i64>,
    pub date_perception: String,
    #[serde(default)]
    pub reference: String,
    #[serde(default)]
    pub numero_fiche_arrivee: String,
    pub designation_materiel: String,
    #[serde(default)]
    pub numero_serie: String,
    #[serde(default)]
    pub unite: String,
    #[serde(default)]
    pub panne_signalee: String,
    #[serde(default)]
    pub diagnostic_interne: String,
    pub nature_intervention: Option<String>,
    #[serde(default)]
    pub numero_fiche_diagnostic: String,
    pub date_envoi: Option<String>,
    pub situation_actuelle: Option<String>,
    pub date_reversement: Option<String>,
    #[serde(default)]
    pub reference_reversement: String,
    #[serde(default)]
    pub observation: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReparationImportIssue {
    pub row: i64,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReparationImportPreviewRow {
    pub numero_ordre: Option<i64>,
    pub date_perception: String,
    pub reference: String,
    pub numero_fiche_arrivee: String,
    pub designation_materiel: String,
    pub numero_serie: String,
    pub unite: String,
    pub panne_signalee: String,
    pub diagnostic_interne: String,
    pub nature_intervention: Option<String>,
    pub numero_fiche_diagnostic: String,
    pub date_envoi: Option<String>,
    pub situation_actuelle: Option<String>,
    pub date_reversement: Option<String>,
    pub reference_reversement: String,
    pub observation: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReparationImportPreview {
    pub file_name: String,
    pub service_id: i64,
    pub service_nom: String,
    pub columns_detected: Vec<String>,
    pub total_rows: i64,
    pub valid_rows: i64,
    pub duplicate_rows: i64,
    pub error_rows: i64,
    pub errors: Vec<ReparationImportIssue>,
    pub duplicates: Vec<ReparationImportIssue>,
    pub rows: Vec<ReparationImportPreviewRow>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReparationImportReport {
    pub service_id: i64,
    pub total_rows: i64,
    pub imported: i64,
    pub skipped_duplicates: i64,
    pub skipped_errors: i64,
    pub errors: Vec<ReparationImportIssue>,
    pub duplicates: Vec<ReparationImportIssue>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReparationEvent {
    pub id: i64,
    pub reparation_id: i64,
    pub user_id: Option<i64>,
    pub username: Option<String>,
    pub action: String,
    pub ancien_statut: Option<String>,
    pub nouveau_statut: Option<String>,
    pub details: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReparationDetail {
    pub reparation: Reparation,
    pub events: Vec<ReparationEvent>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReparationStatutRepartition {
    pub statut: String,
    pub count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReparationServiceStats {
    pub service_id: i64,
    pub nom: String,
    pub total: i64,
    pub repare: i64,
    pub non_repare: i64,
    pub instance: i64,
    pub reforme: i64,
    pub en_cours: i64,
    pub taux_reparation: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReparationStats {
    pub total: i64,
    pub repare: i64,
    pub non_repare: i64,
    pub instance: i64,
    pub reforme: i64,
    pub en_cours: i64,
    pub taux_reparation: f64,
    pub par_situation: Vec<ReparationStatutRepartition>,
    pub services: Vec<ReparationServiceStats>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateUserPayload {
    pub username: String,
    pub nom_complet: String,
    pub password: String,
    pub role: Role,
    pub service_id: Option<i64>,
    #[serde(default = "default_true")]
    pub actif: bool,
    #[serde(default = "default_true")]
    pub must_change_password: bool,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateUserPayload {
    pub id: i64,
    pub username: String,
    pub nom_complet: String,
    pub role: Role,
    pub service_id: Option<i64>,
    pub actif: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResetPasswordPayload {
    pub id: i64,
    pub password: String,
    #[serde(default = "default_true")]
    pub must_change_password: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetUserActifPayload {
    pub id: i64,
    pub actif: bool,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChangePasswordPayload {
    pub current_password: String,
    pub new_password: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditLog {
    pub id: i64,
    pub user_id: Option<i64>,
    pub username: Option<String>,
    pub action: String,
    pub equipement_id: Option<i64>,
    pub reparation_id: Option<i64>,
    pub details: Option<String>,
    pub timestamp: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditFilters {
    pub search: Option<String>,
    pub action: Option<String>,
    pub limit: Option<i64>,
    pub offset: Option<i64>,
}

impl Default for AuditFilters {
    fn default() -> Self {
        Self {
            search: None,
            action: None,
            limit: None,
            offset: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditPage {
    pub logs: Vec<AuditLog>,
    pub total: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub path: String,
    pub count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupInfo {
    pub filename: String,
    pub size_bytes: u64,
    pub created_at: String,
}

/// Périodicité choisie par l'administrateur pour les sauvegardes automatiques.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum BackupFrequency {
    Weekly,
    Biweekly,
    Monthly,
    Custom,
}

impl BackupFrequency {
    pub fn as_str(self) -> &'static str {
        match self {
            BackupFrequency::Weekly => "WEEKLY",
            BackupFrequency::Biweekly => "BIWEEKLY",
            BackupFrequency::Monthly => "MONTHLY",
            BackupFrequency::Custom => "CUSTOM",
        }
    }

    pub fn from_db(value: &str) -> Option<Self> {
        match value {
            "WEEKLY" => Some(BackupFrequency::Weekly),
            "BIWEEKLY" => Some(BackupFrequency::Biweekly),
            "MONTHLY" => Some(BackupFrequency::Monthly),
            "CUSTOM" => Some(BackupFrequency::Custom),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupSchedule {
    pub enabled: bool,
    pub frequency: BackupFrequency,
    /// Nombre de jours pour la périodicité personnalisée (`None` sinon).
    pub custom_days: Option<i64>,
    /// Prochaine échéance planifiée (RFC 3339 UTC), `None` si désactivée.
    pub next_run_at: Option<String>,
    pub last_run_at: Option<String>,
    pub last_backup_filename: Option<String>,
    pub updated_at: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateBackupSchedulePayload {
    pub enabled: bool,
    pub frequency: BackupFrequency,
    #[serde(default)]
    pub custom_days: Option<i64>,
}

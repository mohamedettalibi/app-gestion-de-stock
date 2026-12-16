use serde::Serialize;

/// Erreur homogène renvoyée au frontend.
///
/// Les détails SQL ne sont jamais exposés à l'interface : ils sont journalisés
/// côté terminal et remplacés par un message générique.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: String,
    pub message: String,
}

impl AppError {
    pub fn new(code: impl Into<String>, message: impl Into<String>) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
        }
    }

    pub fn unauthorized(message: impl Into<String>) -> Self {
        Self::new("UNAUTHORIZED", message)
    }

    pub fn forbidden(message: impl Into<String>) -> Self {
        Self::new("FORBIDDEN", message)
    }

    pub fn validation(message: impl Into<String>) -> Self {
        Self::new("VALIDATION", message)
    }

    pub fn not_found(message: impl Into<String>) -> Self {
        Self::new("NOT_FOUND", message)
    }

    pub fn conflict(message: impl Into<String>) -> Self {
        Self::new("CONFLICT", message)
    }

    pub fn duplicate(message: impl Into<String>) -> Self {
        Self::new("DUPLICATE", message)
    }

    /// Compte temporairement verrouillé après trop d'échecs de connexion.
    pub fn locked(message: impl Into<String>) -> Self {
        Self::new("LOCKED", message)
    }

    /// L'utilisateur doit changer son mot de passe avant toute autre action.
    pub fn password_change_required(message: impl Into<String>) -> Self {
        Self::new("PASSWORD_CHANGE_REQUIRED", message)
    }

    pub fn internal(message: impl Into<String>) -> Self {
        Self::new("INTERNAL", message)
    }
}

impl std::fmt::Display for AppError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "[{}] {}", self.code, self.message)
    }
}

impl std::error::Error for AppError {}

impl From<rusqlite::Error> for AppError {
    fn from(value: rusqlite::Error) -> Self {
        eprintln!("[ateliermgr][sqlite] {value}");
        AppError::internal("Une erreur interne de la base de données est survenue.")
    }
}

impl From<argon2::password_hash::Error> for AppError {
    fn from(value: argon2::password_hash::Error) -> Self {
        eprintln!("[ateliermgr][argon2] {value}");
        AppError::internal("Impossible de traiter le mot de passe.")
    }
}

impl From<std::io::Error> for AppError {
    fn from(value: std::io::Error) -> Self {
        eprintln!("[ateliermgr][io] {value}");
        AppError::internal("Impossible d'écrire le fichier demandé.")
    }
}

impl From<rust_xlsxwriter::XlsxError> for AppError {
    fn from(value: rust_xlsxwriter::XlsxError) -> Self {
        eprintln!("[ateliermgr][xlsx] {value}");
        AppError::internal("Impossible de générer le fichier Excel.")
    }
}

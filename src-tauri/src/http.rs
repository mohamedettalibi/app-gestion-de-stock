//! Backend HTTP pour le déploiement web (frontend servi par nginx).
//!
//! Réutilise exactement la même logique métier que les commandes Tauri :
//! mêmes contrôles de rôle, même cloisonnement par atelier, même journal
//! d'audit. Seule la couche de transport change (HTTP + cookie de session au
//! lieu de l'IPC Tauri et de la session mémoire mono-utilisateur).

use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::extract::{Multipart, Path, Query, Request, State};
use axum::http::{header, HeaderMap, HeaderValue, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post, put};
use axum::{Json, Router};
use rand_core::{OsRng, RngCore};
use serde::Deserialize;

use crate::auth;
use crate::error::AppError;
use crate::models::{
    AuditFilters, AuditPage, AuthUser, BackupInfo, BackupSchedule, ChangePasswordPayload,
    CreateServicePayload, CreateUserPayload, DashboardStats, Equipement, EquipementFilters,
    EquipementPayload, InterventionPayload, Reparation, ReparationDetail,
    ReparationFilters, ReparationImportPreview, ReparationImportReport, ReparationPayload,
    ResetPasswordPayload, Service, SetUserActifPayload, UpdateBackupSchedulePayload,
    UpdateUserPayload,
};

const SESSION_TTL: Duration = Duration::from_secs(12 * 60 * 60);
const COOKIE_NAME: &str = "atelierpro_session";

struct SessionEntry {
    user_id: i64,
    last_seen: Instant,
}

#[derive(Clone)]
struct ApiState {
    conn: Arc<Mutex<rusqlite::Connection>>,
    sessions: Arc<Mutex<HashMap<String, SessionEntry>>>,
    data_dir: PathBuf,
}

type ApiResult<T> = Result<T, AppError>;

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let status = match self.code.as_str() {
            "UNAUTHORIZED" => StatusCode::UNAUTHORIZED,
            "FORBIDDEN" => StatusCode::FORBIDDEN,
            "PASSWORD_CHANGE_REQUIRED" => StatusCode::FORBIDDEN,
            "VALIDATION" => StatusCode::BAD_REQUEST,
            "NOT_FOUND" => StatusCode::NOT_FOUND,
            "CONFLICT" | "DUPLICATE" => StatusCode::CONFLICT,
            "LOCKED" => StatusCode::LOCKED,
            _ => StatusCode::INTERNAL_SERVER_ERROR,
        };
        (status, Json(self)).into_response()
    }
}

fn resolve_data_dir() -> PathBuf {
    if let Ok(dir) = std::env::var("ATELIERPRO_DATA_DIR") {
        if !dir.trim().is_empty() {
            return PathBuf::from(dir);
        }
    }
    // Windows : dossier de données utilisateur, cohérent avec le mode desktop
    // (Tauri stocke la base dans %APPDATA%\<identifiant>).
    if cfg!(windows) {
        for key in ["APPDATA", "LOCALAPPDATA"] {
            if let Ok(base) = std::env::var(key) {
                if !base.trim().is_empty() {
                    return PathBuf::from(base).join("com.ateliers.gestionmateriel");
                }
            }
        }
        return std::env::current_dir()
            .unwrap_or_else(|_| PathBuf::from("."))
            .join("data");
    }
    let base = std::env::var("XDG_DATA_HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|_| {
            let home = std::env::var("HOME").unwrap_or_else(|_| ".".to_string());
            PathBuf::from(home).join(".local").join("share")
        });
    base.join("com.ateliers.gestionmateriel")
}

/// Démarre le serveur HTTP et bloque jusqu'à son arrêt.
pub fn serve() -> Result<(), String> {
    let data_dir = resolve_data_dir();
    let conn = crate::db::init_at(&data_dir).map_err(|err| err.message)?;
    auth::warm_up();

    let state = ApiState {
        conn: Arc::new(Mutex::new(conn)),
        sessions: Arc::new(Mutex::new(HashMap::new())),
        data_dir: data_dir.clone(),
    };

    let bind = std::env::var("ATELIERPRO_BIND").unwrap_or_else(|_| "127.0.0.1:8080".to_string());
    let runtime = tokio::runtime::Runtime::new().map_err(|err| err.to_string())?;

    runtime.block_on(async move {
        let listener = tokio::net::TcpListener::bind(&bind)
            .await
            .map_err(|err| format!("Impossible d'écouter sur {bind} : {err}"))?;
        println!("[atelierpro] base de données : {}", data_dir.display());
        println!("[atelierpro] API HTTP à l'écoute sur http://{bind}");

        // Vérifie périodiquement la planification des sauvegardes. Un contrôle
        // immédiat rattrape une échéance dépassée pendant l'arrêt du serveur.
        let scheduler_state = state.clone();
        tokio::spawn(async move {
            loop {
                let conn = scheduler_state.conn.clone();
                let data_dir = scheduler_state.data_dir.clone();
                let result = tokio::task::spawn_blocking(move || {
                    let conn = conn
                        .lock()
                        .map_err(|_| AppError::internal("État de la base indisponible."))?;
                    crate::backup::run_due_scheduled_backup(&conn, &data_dir)
                })
                .await;
                match result {
                    Ok(Ok(Some(info))) => println!(
                        "[atelierpro] sauvegarde automatique créée : {}",
                        info.filename
                    ),
                    Ok(Ok(None)) => {}
                    Ok(Err(err)) => {
                        eprintln!("[atelierpro] sauvegarde planifiée : {}", err.message)
                    }
                    Err(err) => {
                        eprintln!("[atelierpro] tâche de sauvegarde interrompue : {err}")
                    }
                }
                tokio::time::sleep(Duration::from_secs(30)).await;
            }
        });

        axum::serve(listener, router(state))
            .await
            .map_err(|err| err.to_string())
    })
}

fn router(state: ApiState) -> Router {
    Router::new()
        .route("/api/health", get(health))
        .route("/api/login", post(login))
        .route("/api/logout", post(logout))
        .route("/api/session", get(session))
        .route("/api/change-password", post(change_password))
        .route("/api/services", get(services).post(create_service))
        .route(
            "/api/equipements",
            get(list_equipements).post(create_equipement),
        )
        .route("/api/equipements/export.csv", get(export_csv))
        .route("/api/equipements/export.xlsx", get(export_excel))
        .route(
            "/api/equipements/{id}",
            get(get_equipement)
                .put(update_equipement)
                .delete(delete_equipement),
        )
        .route(
            "/api/equipements/{id}/intervention",
            post(update_intervention),
        )
        .route(
            "/api/reparations",
            get(list_reparations).post(create_reparation),
        )
        .route("/api/reparations/export.csv", get(export_reparations_csv))
        .route(
            "/api/reparations/export.xlsx",
            get(export_reparations_excel),
        )
        .route(
            "/api/reparations/{id}",
            get(get_reparation)
                .put(update_reparation)
                .delete(delete_reparation),
        )
        .route(
            "/api/reparations/import/preview",
            post(preview_reparations_import),
        )
        .route("/api/reparations/import", post(import_reparations))
        .route("/api/stats", get(dashboard_stats))
        .route("/api/users", get(list_users).post(create_user))
        .route("/api/users/{id}", put(update_user).delete(delete_user))
        .route("/api/users/{id}/reset-password", post(reset_password))
        .route("/api/users/{id}/actif", post(set_user_actif))
        .route("/api/users/{id}/unlock", post(unlock_user))
        .route("/api/audit", get(list_audit_logs))
        .route("/api/backups", get(list_backups).post(create_backup))
        .route(
            "/api/backups/schedule",
            get(get_backup_schedule).put(update_backup_schedule),
        )
        .route(
            "/api/backups/{filename}",
            get(download_backup).delete(delete_backup),
        )
        .route("/api/backups/{filename}/restore", post(restore_backup))
        .layer(middleware::from_fn_with_state(
            state.clone(),
            harden_response,
        ))
        .with_state(state)
}

fn session_active(state: &ApiState, token: &str) -> bool {
    let Ok(sessions) = state.sessions.lock() else {
        return false;
    };
    sessions
        .get(token)
        .map(|entry| entry.last_seen.elapsed() <= SESSION_TTL)
        .unwrap_or(false)
}

/// Ajoute les en-têtes de sécurité et fait glisser l'expiration du cookie :
/// la session reste valide tant qu'elle est utilisée, et expire après 12 h
/// d'inactivité, comme en mode desktop.
async fn harden_response(State(state): State<ApiState>, request: Request, next: Next) -> Response {
    let token = read_token(request.headers());
    let refresh_cookie = token
        .as_deref()
        .map(|token| session_active(&state, token))
        .unwrap_or(false);

    let mut response = next.run(request).await;
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static("no-store, max-age=0"),
    );

    // Ne pas écraser le cookie posé par /login ou effacé par /logout.
    if refresh_cookie
        && response.status().is_success()
        && !response.headers().contains_key(header::SET_COOKIE)
    {
        if let Some(token) = token {
            if let Ok(value) = HeaderValue::from_str(&session_cookie(&token)) {
                response.headers_mut().insert(header::SET_COOKIE, value);
            }
        }
    }

    response
}

fn new_token() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    let mut token = String::with_capacity(64);
    for byte in bytes {
        use std::fmt::Write;
        let _ = write!(token, "{byte:02x}");
    }
    token
}

fn session_cookie(token: &str) -> String {
    let secure = std::env::var("ATELIERPRO_SECURE_COOKIES")
        .map(|value| value == "1" || value.eq_ignore_ascii_case("true"))
        .unwrap_or(false);
    let mut cookie = format!(
        "{COOKIE_NAME}={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age={}",
        SESSION_TTL.as_secs()
    );
    if secure {
        cookie.push_str("; Secure");
    }
    cookie
}

fn read_token(headers: &HeaderMap) -> Option<String> {
    let cookie = headers.get(header::COOKIE)?.to_str().ok()?;
    cookie.split(';').find_map(|part| {
        part.trim()
            .strip_prefix(COOKIE_NAME)
            .and_then(|rest| rest.strip_prefix('='))
            .map(str::to_string)
    })
}

fn current_user_id(state: &ApiState, headers: &HeaderMap) -> Option<i64> {
    let token = read_token(headers)?;
    let mut sessions = state.sessions.lock().ok()?;
    let now = Instant::now();
    let entry = sessions.get(&token)?;
    if now.duration_since(entry.last_seen) > SESSION_TTL {
        sessions.remove(&token);
        return None;
    }
    let user_id = entry.user_id;
    if let Some(entry) = sessions.get_mut(&token) {
        entry.last_seen = now;
    }
    Some(user_id)
}

fn require_user(state: &ApiState, headers: &HeaderMap) -> Result<AuthUser, AppError> {
    let user_id = current_user_id(state, headers)
        .ok_or_else(|| AppError::unauthorized("Session expirée. Veuillez vous reconnecter."))?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    match auth::load_active_user(&conn, user_id) {
        Ok(user) => Ok(user),
        Err(err) => {
            if err.code == "UNAUTHORIZED" || err.code == "FORBIDDEN" {
                if let Ok(mut sessions) = state.sessions.lock() {
                    sessions.retain(|_, entry| entry.user_id != user_id);
                }
            }
            Err(err)
        }
    }
}

fn require_admin(state: &ApiState, headers: &HeaderMap) -> Result<AuthUser, AppError> {
    let user = require_ready_user(state, headers)?;
    if !user.role.is_admin() {
        return Err(AppError::forbidden(
            "Cette action est réservée aux administrateurs.",
        ));
    }
    Ok(user)
}

fn require_supervisor(state: &ApiState, headers: &HeaderMap) -> Result<AuthUser, AppError> {
    let user = require_ready_user(state, headers)?;
    auth::ensure_validation_access(&user)?;
    Ok(user)
}

fn require_ready_user(state: &ApiState, headers: &HeaderMap) -> Result<AuthUser, AppError> {
    let user = require_user(state, headers)?;
    if user.must_change_password {
        return Err(AppError::password_change_required(
            "Vous devez changer votre mot de passe avant d'accéder à l'application.",
        ));
    }
    Ok(user)
}

// ---------------------------------------------------------------------------
// Handlers
// ---------------------------------------------------------------------------

async fn health() -> Json<serde_json::Value> {
    Json(serde_json::json!({ "status": "ok" }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct LoginBody {
    username: String,
    password: String,
}

async fn login(State(state): State<ApiState>, Json(body): Json<LoginBody>) -> ApiResult<Response> {
    let token = new_token();
    let user = {
        let conn = state
            .conn
            .lock()
            .map_err(|_| AppError::internal("État de la base indisponible."))?;
        let user_id = auth::verify_credentials(&conn, &body.username, &body.password)?;
        crate::audit::record(&conn, Some(user_id), "LOGIN", None, "Connexion réussie")?;
        auth::load_active_user(&conn, user_id)?
    };

    {
        let mut sessions = state
            .sessions
            .lock()
            .map_err(|_| AppError::internal("État des sessions indisponible."))?;
        let now = Instant::now();
        sessions.retain(|_, entry| now.duration_since(entry.last_seen) <= SESSION_TTL);
        sessions.insert(
            token.clone(),
            SessionEntry {
                user_id: user.id,
                last_seen: now,
            },
        );
    }

    let mut response = Json(user).into_response();
    response.headers_mut().insert(
        header::SET_COOKIE,
        HeaderValue::from_str(&session_cookie(&token))
            .map_err(|_| AppError::internal("Cookie de session invalide."))?,
    );
    Ok(response)
}

async fn logout(State(state): State<ApiState>, headers: HeaderMap) -> ApiResult<Response> {
    let user_id = current_user_id(&state, &headers);
    if let Some(token) = read_token(&headers) {
        if let Ok(mut sessions) = state.sessions.lock() {
            sessions.remove(&token);
        }
    }
    if let Some(user_id) = user_id {
        if let Ok(conn) = state.conn.lock() {
            let _ = crate::audit::record(&conn, Some(user_id), "LOGOUT", None, "Déconnexion");
        }
    }
    let mut response = StatusCode::NO_CONTENT.into_response();
    response.headers_mut().insert(
        header::SET_COOKIE,
        HeaderValue::from_static(
            "atelierpro_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0",
        ),
    );
    Ok(response)
}

async fn session(
    State(state): State<ApiState>,
    headers: HeaderMap,
) -> ApiResult<Json<Option<AuthUser>>> {
    match require_user(&state, &headers) {
        Ok(user) => Ok(Json(Some(user))),
        Err(err) if err.code == "UNAUTHORIZED" || err.code == "FORBIDDEN" => Ok(Json(None)),
        Err(err) => Err(err),
    }
}

async fn change_password(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Json(payload): Json<ChangePasswordPayload>,
) -> ApiResult<StatusCode> {
    let user = require_user(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    auth::update_own_password(
        &conn,
        &user,
        &payload.current_password,
        &payload.new_password,
    )?;
    Ok(StatusCode::NO_CONTENT)
}

async fn services(
    State(state): State<ApiState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<Service>>> {
    require_user(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    Ok(Json(auth::list_services_core(&conn)?))
}

async fn create_service(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Json(payload): Json<CreateServicePayload>,
) -> ApiResult<Json<Service>> {
    let admin = require_admin(&state, &headers)?;
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    Ok(Json(auth::create_service_core(
        &mut conn, &admin, &payload,
    )?))
}

async fn list_equipements(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(filters): Query<EquipementFilters>,
) -> ApiResult<Json<Vec<Equipement>>> {
    let user = require_ready_user(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    Ok(Json(crate::equipements::query_equipements(
        &conn, &user, &filters, None,
    )?))
}

async fn get_equipement(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> ApiResult<Json<Equipement>> {
    let user = require_ready_user(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    Ok(Json(crate::equipements::get_equipement_scoped(
        &conn, &user, id,
    )?))
}

async fn create_equipement(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Json(payload): Json<EquipementPayload>,
) -> ApiResult<Json<Equipement>> {
    let user = require_ready_user(&state, &headers)?;
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let created = crate::equipements::create_equipement_core(&mut conn, &user, &payload)?;
    Ok(Json(created))
}

async fn update_equipement(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(mut payload): Json<EquipementPayload>,
) -> ApiResult<Json<Equipement>> {
    let user = require_supervisor(&state, &headers)?;
    payload.id = Some(id);
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let updated = crate::equipements::update_equipement_core(&mut conn, &user, &payload)?;
    Ok(Json(updated))
}

async fn update_intervention(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(mut payload): Json<InterventionPayload>,
) -> ApiResult<Json<Equipement>> {
    let user = require_ready_user(&state, &headers)?;
    payload.id = id;
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let updated = crate::equipements::update_intervention_core(&mut conn, &user, &payload)?;
    Ok(Json(updated))
}

async fn delete_equipement(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let user = require_admin(&state, &headers)?;
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    crate::equipements::delete_equipement_core(&mut conn, &user, id)?;
    Ok(StatusCode::NO_CONTENT)
}

// ---------------------------------------------------------------------------
// Réparations
// ---------------------------------------------------------------------------

async fn list_reparations(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(filters): Query<ReparationFilters>,
) -> ApiResult<Json<Vec<Reparation>>> {
    let user = require_ready_user(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    Ok(Json(crate::reparations::query_reparations(
        &conn, &user, &filters, None,
    )?))
}

async fn get_reparation(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> ApiResult<Json<ReparationDetail>> {
    let user = require_ready_user(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    Ok(Json(crate::reparations::get_reparation_detail(
        &conn, &user, id,
    )?))
}

async fn create_reparation(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Json(payload): Json<ReparationPayload>,
) -> ApiResult<Json<Reparation>> {
    let user = require_ready_user(&state, &headers)?;
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let created = crate::reparations::create_reparation_core(&mut conn, &user, &payload)?;
    Ok(Json(created))
}

async fn update_reparation(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(mut payload): Json<ReparationPayload>,
) -> ApiResult<Json<Reparation>> {
    let user = require_ready_user(&state, &headers)?;
    payload.id = Some(id);
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let updated = crate::reparations::update_reparation_core(&mut conn, &user, &payload)?;
    Ok(Json(updated))
}

async fn read_import_multipart(
    mut multipart: Multipart,
) -> ApiResult<(String, Vec<u8>, Option<i64>)> {
    let mut file_name: Option<String> = None;
    let mut bytes: Option<Vec<u8>> = None;
    let mut service_id: Option<i64> = None;
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|_| AppError::validation("Requête d'import invalide."))?
    {
        let name = field.name().unwrap_or("").to_string();
        match name.as_str() {
            "serviceId" => {
                let text = field
                    .text()
                    .await
                    .map_err(|_| AppError::validation("Atelier de destination invalide."))?;
                if !text.trim().is_empty() {
                    service_id = Some(text.trim().parse::<i64>().map_err(|_| {
                        AppError::validation("Atelier de destination invalide.")
                    })?);
                }
            }
            "file" => {
                let label = field
                    .file_name()
                    .map(|value| value.to_string())
                    .unwrap_or_else(|| "import.xlsx".to_string());
                let data = field
                    .bytes()
                    .await
                    .map_err(|_| AppError::validation("Fichier d'import illisible."))?;
                if data.len() > 20 * 1024 * 1024 {
                    return Err(AppError::validation(
                        "Le fichier dépasse la taille maximale autorisée (20 Mo).",
                    ));
                }
                file_name = Some(label);
                bytes = Some(data.to_vec());
            }
            _ => {}
        }
    }
    let file_name = file_name
        .filter(|value| !value.trim().is_empty())
        .ok_or_else(|| AppError::validation("Aucun fichier n'a été fourni."))?;
    let bytes = bytes
        .filter(|value| !value.is_empty())
        .ok_or_else(|| AppError::validation("Le fichier fourni est vide."))?;
    Ok((file_name, bytes, service_id))
}

async fn preview_reparations_import(
    State(state): State<ApiState>,
    headers: HeaderMap,
    multipart: Multipart,
) -> ApiResult<Json<ReparationImportPreview>> {
    let user = require_ready_user(&state, &headers)?;
    let (file_name, bytes, service_id) = read_import_multipart(multipart).await?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    Ok(Json(crate::reparations::preview_import_core(
        &conn,
        &user,
        service_id,
        &file_name,
        &bytes,
    )?))
}

async fn import_reparations(
    State(state): State<ApiState>,
    headers: HeaderMap,
    multipart: Multipart,
) -> ApiResult<Json<ReparationImportReport>> {
    let user = require_ready_user(&state, &headers)?;
    let (file_name, bytes, service_id) = read_import_multipart(multipart).await?;
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    Ok(Json(crate::reparations::import_core(
        &mut conn,
        &user,
        service_id,
        &file_name,
        &bytes,
    )?))
}

async fn delete_reparation(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let admin = require_admin(&state, &headers)?;
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    crate::reparations::delete_reparation_core(&mut conn, &admin, id)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn export_reparations_csv(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(filters): Query<ReparationFilters>,
) -> ApiResult<Response> {
    let user = require_ready_user(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let (bytes, count, filename) = crate::reparations::export_csv_bytes(&conn, &user, &filters)?;
    file_response(bytes, count, filename, "text/csv; charset=utf-8")
}

async fn export_reparations_excel(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(filters): Query<ReparationFilters>,
) -> ApiResult<Response> {
    let user = require_ready_user(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let (bytes, count, filename) = crate::reparations::export_excel_bytes(&conn, &user, &filters)?;
    file_response(
        bytes,
        count,
        filename,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
}

fn file_response(
    bytes: Vec<u8>,
    count: usize,
    filename: String,
    content_type: &str,
) -> ApiResult<Response> {
    let mut response = bytes.into_response();
    let headers = response.headers_mut();
    headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_str(content_type)
            .map_err(|_| AppError::internal("Type de contenu invalide."))?,
    );
    headers.insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_str(&format!("attachment; filename=\"{filename}\""))
            .map_err(|_| AppError::internal("Nom de fichier invalide."))?,
    );
    headers.insert(
        "x-export-count",
        HeaderValue::from_str(&count.to_string())
            .map_err(|_| AppError::internal("Compteur d'export invalide."))?,
    );
    Ok(response)
}

async fn export_csv(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(filters): Query<EquipementFilters>,
) -> ApiResult<Response> {
    let user = require_ready_user(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let (bytes, count, filename) = crate::equipements::export_csv_bytes(&conn, &user, &filters)?;
    file_response(bytes, count, filename, "text/csv; charset=utf-8")
}

async fn export_excel(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(filters): Query<EquipementFilters>,
) -> ApiResult<Response> {
    let user = require_ready_user(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let (bytes, count, filename) = crate::equipements::export_excel_bytes(&conn, &user, &filters)?;
    file_response(
        bytes,
        count,
        filename,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
}

async fn dashboard_stats(
    State(state): State<ApiState>,
    headers: HeaderMap,
) -> ApiResult<Json<DashboardStats>> {
    let user = require_ready_user(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    Ok(Json(crate::stats::dashboard_stats(&conn, &user)?))
}

async fn list_users(
    State(state): State<ApiState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<AuthUser>>> {
    require_admin(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    Ok(Json(crate::users::list_users_core(&conn)?))
}

async fn create_user(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Json(payload): Json<CreateUserPayload>,
) -> ApiResult<Json<AuthUser>> {
    let admin = require_admin(&state, &headers)?;
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let created = crate::users::create_user_core(&mut conn, &admin, &payload)?;
    Ok(Json(created))
}

async fn update_user(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(mut payload): Json<UpdateUserPayload>,
) -> ApiResult<Json<AuthUser>> {
    let admin = require_admin(&state, &headers)?;
    payload.id = id;
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let updated = crate::users::update_user_core(&mut conn, &admin, &payload)?;
    Ok(Json(updated))
}

async fn reset_password(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(mut payload): Json<ResetPasswordPayload>,
) -> ApiResult<StatusCode> {
    let admin = require_admin(&state, &headers)?;
    payload.id = id;
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    crate::users::reset_password_core(&mut conn, &admin, &payload)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn set_user_actif(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
    Json(mut payload): Json<SetUserActifPayload>,
) -> ApiResult<Json<AuthUser>> {
    let admin = require_admin(&state, &headers)?;
    payload.id = id;
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let updated = crate::users::set_user_actif_core(&mut conn, &admin, &payload)?;
    Ok(Json(updated))
}

async fn unlock_user(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> ApiResult<Json<AuthUser>> {
    let admin = require_admin(&state, &headers)?;
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let updated = crate::users::unlock_user_core(&mut conn, &admin, id)?;
    Ok(Json(updated))
}

async fn delete_user(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(id): Path<i64>,
) -> ApiResult<StatusCode> {
    let admin = require_admin(&state, &headers)?;
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    crate::users::delete_user_core(&mut conn, &admin, id)?;
    Ok(StatusCode::NO_CONTENT)
}

async fn list_audit_logs(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Query(filters): Query<AuditFilters>,
) -> ApiResult<Json<AuditPage>> {
    require_admin(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    Ok(Json(crate::audit::query_audit_logs(&conn, &filters)?))
}

// ---------------------------------------------------------------------------
// Sauvegarde / restauration SQLite (ADMIN)
// ---------------------------------------------------------------------------

async fn get_backup_schedule(
    State(state): State<ApiState>,
    headers: HeaderMap,
) -> ApiResult<Json<BackupSchedule>> {
    require_admin(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    Ok(Json(crate::backup::get_schedule(&conn)?))
}

async fn update_backup_schedule(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Json(payload): Json<UpdateBackupSchedulePayload>,
) -> ApiResult<Json<BackupSchedule>> {
    let admin = require_admin(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    Ok(Json(crate::backup::update_schedule(
        &conn, &payload, &admin,
    )?))
}

async fn list_backups(
    State(state): State<ApiState>,
    headers: HeaderMap,
) -> ApiResult<Json<Vec<BackupInfo>>> {
    require_admin(&state, &headers)?;
    Ok(Json(crate::backup::list_backups(&state.data_dir)?))
}

async fn create_backup(
    State(state): State<ApiState>,
    headers: HeaderMap,
) -> ApiResult<Json<BackupInfo>> {
    let admin = require_admin(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    let info = crate::backup::create_backup(&conn, &state.data_dir, &admin)?;
    Ok(Json(info))
}

async fn download_backup(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(filename): Path<String>,
) -> ApiResult<Response> {
    require_admin(&state, &headers)?;
    let bytes = crate::backup::read_backup(&state.data_dir, &filename)?;
    let mut response = bytes.into_response();
    let response_headers = response.headers_mut();
    response_headers.insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/x-sqlite3"),
    );
    response_headers.insert(
        header::CONTENT_DISPOSITION,
        HeaderValue::from_str(&format!("attachment; filename=\"{filename}\""))
            .map_err(|_| AppError::internal("Nom de fichier invalide."))?,
    );
    Ok(response)
}

async fn restore_backup(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(filename): Path<String>,
) -> ApiResult<StatusCode> {
    let admin = require_admin(&state, &headers)?;
    let mut conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    crate::backup::restore_backup(&mut conn, &state.data_dir, &filename, &admin)?;
    drop(conn);

    // La base restaurée peut contenir d'autres comptes : toutes les sessions
    // en cours sont invalidées par sécurité.
    if let Ok(mut sessions) = state.sessions.lock() {
        sessions.clear();
    }

    Ok(StatusCode::NO_CONTENT)
}

async fn delete_backup(
    State(state): State<ApiState>,
    headers: HeaderMap,
    Path(filename): Path<String>,
) -> ApiResult<StatusCode> {
    let admin = require_admin(&state, &headers)?;
    let conn = state
        .conn
        .lock()
        .map_err(|_| AppError::internal("État de la base indisponible."))?;
    crate::backup::delete_backup(&conn, &state.data_dir, &filename, &admin)?;
    Ok(StatusCode::NO_CONTENT)
}

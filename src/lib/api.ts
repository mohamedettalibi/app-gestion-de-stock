import { invoke } from "@tauri-apps/api/core";
import type {
  AuditFilters,
  AuditPage,
  AuthUser,
  BackupInfo,
  BackupSchedule,
  CreateServicePayload,
  CreateUserPayload,
  DashboardStats,
  Equipement,
  EquipementFilters,
  EquipementPayload,
  ExportResult,
  InterventionPayload,
  Reparation,
  ReparationDetail,
  ReparationFilters,
  ReparationImportPreview,
  ReparationImportReport,
  ReparationPayload,
  Service,
  UpdateBackupSchedulePayload,
  UpdateUserPayload,
} from "../types";

export class ApiError extends Error {
  code: string;

  constructor(message: string, code = "INTERNAL") {
    super(message);
    this.name = "ApiError";
    this.code = code;
  }
}

/**
 * Deux modes d'exécution partagent la même interface :
 * - desktop : commandes Tauri via `invoke` ;
 * - web : API HTTP servie par le backend Rust et relayée par nginx sous `/api`.
 */
const isDesktop =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

function normalizeError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (typeof error === "string") {
    return new ApiError(error);
  }
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    const message =
      typeof record.message === "string"
        ? record.message
        : "Une erreur inattendue est survenue.";
    const code = typeof record.code === "string" ? record.code : "INTERNAL";
    return new ApiError(message, code);
  }
  return new ApiError("Une erreur inattendue est survenue.");
}

function notifyUnauthorized(error: ApiError, silentAuth?: boolean) {
  if (!silentAuth && error.code === "UNAUTHORIZED") {
    window.dispatchEvent(new CustomEvent("atelierpro:unauthorized"));
  }
}

/** Construit une query string à partir de filtres optionnels. */
function queryString(filters?: object): string {
  if (!filters) return "";
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  const serialized = params.toString();
  return serialized ? `?${serialized}` : "";
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: "include",
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(
      "Impossible de joindre le serveur. Vérifiez votre connexion.",
      "NETWORK",
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  let payload: unknown;
  try {
    payload = text ? (JSON.parse(text) as unknown) : undefined;
  } catch {
    payload = undefined;
  }

  if (!response.ok) {
    throw normalizeError(
      payload ?? {
        message: `Le serveur a renvoyé une erreur (${response.status}).`,
        code: "INTERNAL",
      },
    );
  }
  return payload as T;
}

/** Télécharge un export et renvoie le nom de fichier proposé. */
async function downloadExport(
  path: string,
  filters: object,
  fallbackName: string,
): Promise<ExportResult> {
  let response: Response;
  try {
    response = await fetch(`${path}${queryString(filters)}`, {
      method: "GET",
      credentials: "include",
    });
  } catch {
    throw new ApiError(
      "Impossible de joindre le serveur. Vérifiez votre connexion.",
      "NETWORK",
    );
  }

  if (!response.ok) {
    const text = await response.text();
    let payload: unknown;
    try {
      payload = text ? JSON.parse(text) : undefined;
    } catch {
      payload = undefined;
    }
    throw normalizeError(payload);
  }

  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/i.exec(disposition);
  const filename = match?.[1] ?? fallbackName;
  const count = Number.parseInt(response.headers.get("x-export-count") ?? "0", 10);

  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  // Laisse au navigateur le temps de démarrer le téléchargement.
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);

  return { path: filename, count: Number.isFinite(count) ? count : 0 };
}

/** Télécharge une sauvegarde SQLite (web) ou la copie dans Téléchargements (desktop). */
async function downloadBackup(filename: string): Promise<ExportResult> {
  if (isDesktop) {
    return call<ExportResult>("export_backup_command", { filename });
  }

  let response: Response;
  try {
    response = await fetch(`/api/backups/${encodeURIComponent(filename)}`, {
      method: "GET",
      credentials: "include",
    });
  } catch {
    throw new ApiError(
      "Impossible de joindre le serveur. Vérifiez votre connexion.",
      "NETWORK",
    );
  }

  if (!response.ok) {
    const text = await response.text();
    let payload: unknown;
    try {
      payload = text ? JSON.parse(text) : undefined;
    } catch {
      payload = undefined;
    }
    throw normalizeError(payload);
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);

  return { path: filename, count: 1 };
}

async function callHttp(
  command: string,
  args: Record<string, unknown> = {},
): Promise<unknown> {
  const payload = args.payload as Record<string, unknown> | undefined;
  const filters = (args.filters ?? {}) as Record<string, unknown>;

  switch (command) {
    case "login":
      return request<AuthUser>("POST", "/api/login", {
        username: args.username,
        password: args.password,
      });
    case "logout":
      return request<void>("POST", "/api/logout");
    case "get_session":
      return request<AuthUser | null>("GET", "/api/session");
    case "change_own_password":
      return request<void>("POST", "/api/change-password", payload);
    case "list_services":
      return request<Service[]>("GET", "/api/services");
    case "create_service":
      return request<Service>("POST", "/api/services", payload);
    case "list_equipements":
      return request<Equipement[]>("GET", `/api/equipements${queryString(filters)}`);
    case "get_equipement":
      return request<Equipement>("GET", `/api/equipements/${args.id}`);
    case "create_equipement":
      return request<Equipement>("POST", "/api/equipements", payload);
    case "update_equipement":
      return request<Equipement>(
        "PUT",
        `/api/equipements/${(payload as unknown as EquipementPayload).id}`,
        payload,
      );
    case "update_intervention":
      return request<Equipement>(
        "POST",
        `/api/equipements/${(payload as unknown as InterventionPayload).id}/intervention`,
        payload,
      );
    case "delete_equipement":
      return request<void>("DELETE", `/api/equipements/${args.id}`);
    case "export_equipements_csv":
      return downloadExport(
        "/api/equipements/export.csv",
        filters,
        "materiel.csv",
      );
    case "export_equipements_excel":
      return downloadExport(
        "/api/equipements/export.xlsx",
        filters,
        "materiel.xlsx",
      );
    case "list_reparations":
      return request<Reparation[]>(
        "GET",
        `/api/reparations${queryString(filters)}`,
      );
    case "get_reparation":
      return request<ReparationDetail>("GET", `/api/reparations/${args.id}`);
    case "create_reparation":
      return request<Reparation>("POST", "/api/reparations", payload);
    case "update_reparation": {
      const reparation = payload as unknown as ReparationPayload;
      return request<Reparation>(
        "PUT",
        `/api/reparations/${reparation.id}`,
        payload,
      );
    }
    case "delete_reparation":
      return request<void>("DELETE", `/api/reparations/${args.id}`);
    case "export_reparations_csv":
      return downloadExport(
        "/api/reparations/export.csv",
        filters,
        "reparations.csv",
      );
    case "export_reparations_excel":
      return downloadExport(
        "/api/reparations/export.xlsx",
        filters,
        "reparations.xlsx",
      );
    case "get_dashboard_stats":
      return request<DashboardStats>("GET", "/api/stats");
    case "list_users":
      return request<AuthUser[]>("GET", "/api/users");
    case "create_user":
      return request<AuthUser>("POST", "/api/users", payload);
    case "update_user": {
      const user = payload as unknown as UpdateUserPayload;
      return request<AuthUser>("PUT", `/api/users/${user.id}`, payload);
    }
    case "reset_password": {
      const reset = payload as {
        id: number;
        password: string;
        mustChangePassword: boolean;
      };
      return request<void>("POST", `/api/users/${reset.id}/reset-password`, {
        id: reset.id,
        password: reset.password,
        mustChangePassword: reset.mustChangePassword,
      });
    }
    case "set_user_actif": {
      const actif = payload as { id: number; actif: boolean };
      return request<AuthUser>("POST", `/api/users/${actif.id}/actif`, {
        id: actif.id,
        actif: actif.actif,
      });
    }
    case "unlock_user":
      return request<AuthUser>("POST", `/api/users/${args.id}/unlock`);
    case "delete_user":
      return request<void>("DELETE", `/api/users/${args.id}`);
    case "list_audit_logs":
      return request<AuditPage>(
        "GET",
        `/api/audit${queryString(args.filters as AuditFilters)}`,
      );
    case "list_backups_command":
      return request<BackupInfo[]>("GET", "/api/backups");
    case "create_backup_command":
      return request<BackupInfo>("POST", "/api/backups");
    case "restore_backup_command":
      return request<void>(
        "POST",
        `/api/backups/${encodeURIComponent(String(args.filename))}/restore`,
      );
    case "delete_backup_command":
      return request<void>(
        "DELETE",
        `/api/backups/${encodeURIComponent(String(args.filename))}`,
      );
    case "get_backup_schedule_command":
      return request<BackupSchedule>("GET", "/api/backups/schedule");
    case "update_backup_schedule_command":
      return request<BackupSchedule>(
        "PUT",
        "/api/backups/schedule",
        payload,
      );
    default:
      throw new ApiError(`Commande inconnue : ${command}`, "INTERNAL");
  }
}

async function call<T>(
  command: string,
  args?: Record<string, unknown>,
  options: { silentAuth?: boolean } = {},
): Promise<T> {
  try {
    if (isDesktop) {
      return await invoke<T>(command, args);
    }
    return (await callHttp(command, args)) as T;
  } catch (error) {
    const normalized = normalizeError(error);
    notifyUnauthorized(normalized, options.silentAuth);
    throw normalized;
  }
}

async function postReparationImport<T>(
  command: "preview_reparations_import" | "import_reparations_file",
  file: File,
  serviceId: number | null,
): Promise<T> {
  if (isDesktop) {
    const buffer = await file.arrayBuffer();
    return call<T>(command, {
      fileName: file.name,
      bytes: Array.from(new Uint8Array(buffer)),
      serviceId,
    });
  }
  const form = new FormData();
  form.append("file", file);
  if (serviceId) form.append("serviceId", String(serviceId));
  const path =
    command === "preview_reparations_import"
      ? "/api/reparations/import/preview"
      : "/api/reparations/import";
  let response: Response;
  try {
    response = await fetch(path, { method: "POST", credentials: "include", body: form });
  } catch {
    throw new ApiError(
      "Impossible de joindre le serveur. Vérifiez votre connexion.",
      "NETWORK",
    );
  }
  const text = await response.text();
  let payload: unknown;
  try {
    payload = text ? (JSON.parse(text) as unknown) : undefined;
  } catch {
    payload = undefined;
  }
  if (!response.ok) {
    throw normalizeError(payload ?? { message: `Erreur serveur (${response.status}).`, code: "INTERNAL" });
  }
  return payload as T;
}

export const api = {
  // Authentification / session
  login: (username: string, password: string) =>
    call<AuthUser>("login", { username, password }, { silentAuth: true }),
  logout: () => call<void>("logout"),
  getSession: () => call<AuthUser | null>("get_session", undefined, { silentAuth: true }),
  changeOwnPassword: (currentPassword: string, newPassword: string) =>
    call<void>("change_own_password", {
      payload: { currentPassword, newPassword },
    }),
  listServices: () => call<Service[]>("list_services"),
  createService: (payload: CreateServicePayload) =>
    call<Service>("create_service", { payload }),

  // Équipements
  listEquipements: (filters: EquipementFilters = {}) =>
    call<Equipement[]>("list_equipements", { filters }),
  getEquipement: (id: number) => call<Equipement>("get_equipement", { id }),
  createEquipement: (payload: EquipementPayload) =>
    call<Equipement>("create_equipement", { payload }),
  updateEquipement: (payload: EquipementPayload) =>
    call<Equipement>("update_equipement", { payload }),
  updateIntervention: (payload: InterventionPayload) =>
    call<Equipement>("update_intervention", { payload }),
  deleteEquipement: (id: number) => call<void>("delete_equipement", { id }),
  exportEquipementsCsv: (filters: EquipementFilters = {}) =>
    call<ExportResult>("export_equipements_csv", { filters }),
  exportEquipementsExcel: (filters: EquipementFilters = {}) =>
    call<ExportResult>("export_equipements_excel", { filters }),

  // Réparations
  listReparations: (filters: ReparationFilters = {}) =>
    call<Reparation[]>("list_reparations", { filters }),
  getReparation: (id: number) =>
    call<ReparationDetail>("get_reparation", { id }),
  createReparation: (payload: ReparationPayload) =>
    call<Reparation>("create_reparation", { payload }),
  updateReparation: (payload: ReparationPayload) =>
    call<Reparation>("update_reparation", { payload }),
  deleteReparation: (id: number) => call<void>("delete_reparation", { id }),
  exportReparationsCsv: (filters: ReparationFilters = {}) =>
    call<ExportResult>("export_reparations_csv", { filters }),
  exportReparationsExcel: (filters: ReparationFilters = {}) =>
    call<ExportResult>("export_reparations_excel", { filters }),
  previewReparationsImport: (file: File, serviceId: number | null) =>
    postReparationImport<ReparationImportPreview>(
      "preview_reparations_import",
      file,
      serviceId,
    ),
  importReparationsFile: (file: File, serviceId: number | null) =>
    postReparationImport<ReparationImportReport>(
      "import_reparations_file",
      file,
      serviceId,
    ),

  // Statistiques
  getDashboardStats: () => call<DashboardStats>("get_dashboard_stats"),

  // Utilisateurs (ADMIN)
  listUsers: () => call<AuthUser[]>("list_users"),
  createUser: (payload: CreateUserPayload) => call<AuthUser>("create_user", { payload }),
  updateUser: (payload: UpdateUserPayload) => call<AuthUser>("update_user", { payload }),
  resetPassword: (id: number, password: string, mustChangePassword = true) =>
    call<void>("reset_password", { payload: { id, password, mustChangePassword } }),
  setUserActif: (id: number, actif: boolean) =>
    call<AuthUser>("set_user_actif", { payload: { id, actif } }),
  unlockUser: (id: number) => call<AuthUser>("unlock_user", { id }),
  deleteUser: (id: number) => call<void>("delete_user", { id }),

  // Journal d'audit (ADMIN)
  listAuditLogs: (filters: AuditFilters = {}) =>
    call<AuditPage>("list_audit_logs", { filters }),

  // Sauvegarde / restauration SQLite (ADMIN)
  listBackups: () => call<BackupInfo[]>("list_backups_command"),
  createBackup: () => call<BackupInfo>("create_backup_command"),
  restoreBackup: (filename: string) =>
    call<void>("restore_backup_command", { filename }),
  deleteBackup: (filename: string) =>
    call<void>("delete_backup_command", { filename }),
  getBackupSchedule: () =>
    call<BackupSchedule>("get_backup_schedule_command"),
  updateBackupSchedule: (payload: UpdateBackupSchedulePayload) =>
    call<BackupSchedule>("update_backup_schedule_command", { payload }),
  downloadBackup: (filename: string) => downloadBackup(filename),
};

/** Vrai si l'application tourne dans la fenêtre Tauri (mode desktop). */
export const isDesktopRuntime = isDesktop;

export type Role = "ADMIN" | "MANAGER" | "USER" | "DASHBOARD";

export const ROLE_LABELS: Record<Role, string> = {
  ADMIN: "Administrateur",
  MANAGER: "Manager",
  USER: "Utilisateur",
  DASHBOARD: "Vue tableau de bord",
};

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  ADMIN: "Accès complet : tous les ateliers, comptes, ateliers, sauvegardes et journal.",
  MANAGER:
    "Gestion de tous les ateliers : ajout et suivi, sans administration du logiciel.",
  USER: "Accès limité au matériel et aux réparations de son atelier.",
  DASHBOARD:
    "Consultation seule : statistiques et données de tous les ateliers, sans aucune modification.",
};

export function roleHasGlobalScope(role: Role | undefined | null): boolean {
  return role === "ADMIN" || role === "MANAGER" || role === "DASHBOARD";
}

export function roleCanWrite(role: Role | undefined | null): boolean {
  return Boolean(role) && role !== "DASHBOARD";
}

export type AppView = "dashboard" | "equipment" | "reparations" | "admin";

export type EquipementEtat =
  | "Fonctionnel"
  | "En panne"
  | "En réparation"
  | "En attente"
  | "Réformé";

export const ETATS: EquipementEtat[] = [
  "Fonctionnel",
  "En panne",
  "En réparation",
  "En attente",
  "Réformé",
];

export interface AuthUser {
  id: number;
  username: string;
  nomComplet: string;
  role: Role;
  serviceId: number | null;
  serviceNom: string | null;
  serviceGestionStock: boolean | null;
  serviceGestionReparation: boolean | null;
  actif: boolean;
  createdAt: string;
  mustChangePassword: boolean;
  failedLoginAttempts: number;
  lockedUntil: string | null;
}

export interface Service {
  id: number;
  nom: string;
  description: string;
  gestionStock: boolean;
  gestionReparation: boolean;
}

export type ActiviteAtelier = "STOCK" | "REPARATION" | "MIXTE";

export function activiteAtelier(
  service: Pick<Service, "gestionStock" | "gestionReparation">,
): ActiviteAtelier {
  if (service.gestionStock && service.gestionReparation) return "MIXTE";
  return service.gestionStock ? "STOCK" : "REPARATION";
}

export const ACTIVITE_LABELS: Record<ActiviteAtelier, string> = {
  STOCK: "Gestion de stock",
  REPARATION: "Réparation",
  MIXTE: "Stock + réparation",
};

export interface CreateServicePayload {
  nom: string;
  description: string;
  gestionStock: boolean;
  gestionReparation: boolean;
}

export interface Equipement {
  id: number;
  serviceId: number;
  serviceNom: string;
  numeroReparation: string;
  reference: string;
  nomMateriel: string;
  marque: string;
  modele: string;
  numeroSerie: string;
  quantite: number;
  unite: string;
  etatMateriel: EquipementEtat;
  dateEntree: string;
  dateSortie: string | null;
  technicienResponsable: string;
  observation: string | null;
  createdBy: number | null;
  createdByNom: string | null;
  updatedAt: string | null;
}

export interface EquipementFilters {
  search?: string;
  etat?: string;
  serviceId?: number | null;
  /** Période sur la date d'entrée, format AAAA-MM-JJ (bornes incluses). */
  dateFrom?: string;
  dateTo?: string;
}

export interface EquipmentPreset {
  serviceId?: number | null;
  etat?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
}

export interface EquipementPayload {
  id?: number | null;
  serviceId: number;
  numeroReparation: string;
  reference: string;
  nomMateriel: string;
  marque: string;
  modele: string;
  numeroSerie: string;
  quantite: number;
  unite: string;
  etatMateriel: EquipementEtat;
  dateEntree: string;
  dateSortie?: string | null;
  technicienResponsable: string;
  observation?: string | null;
}

export interface InterventionPayload {
  id: number;
  etatMateriel: EquipementEtat;
  dateSortie?: string | null;
  technicienResponsable: string;
  observation?: string | null;
}

export interface EtatRepartition {
  etat: string;
  count: number;
}

export interface ServiceStats {
  serviceId: number;
  nom: string;
  description: string;
  total: number;
  quantiteTotale: number;
  fonctionnels: number;
  enPanne: number;
  enReparation: number;
  enAttente: number;
  reformes: number;
  parEtat: EtatRepartition[];
}

export interface GlobalStats {
  total: number;
  quantiteTotale: number;
  fonctionnels: number;
  enPanne: number;
  enReparation: number;
  enAttente: number;
  reformes: number;
  parEtat: EtatRepartition[];
}

export interface DashboardStats {
  services: ServiceStats[];
  global: GlobalStats;
  derniers: Equipement[];
  reparations: ReparationStats;
}

/* -------------------------------------------------------------------------- */
/*                                Réparations                                 */
/* -------------------------------------------------------------------------- */

export type ReparationStatut =
  | "EN_ATTENTE_DIAGNOSTIC"
  | "EN_COURS_REPARATION"
  | "EN_ATTENTE_PIECES"
  | "REPARE"
  | "IRREPARABLE"
  | "EXPEDIE_RETOURNE";

export type ReparationPriorite = "NORMALE" | "URGENTE" | "CRITIQUE";

export const REPARATION_STATUTS: ReparationStatut[] = [
  "EN_ATTENTE_DIAGNOSTIC",
  "EN_COURS_REPARATION",
  "EN_ATTENTE_PIECES",
  "REPARE",
  "IRREPARABLE",
  "EXPEDIE_RETOURNE",
];

export const REPARATION_STATUT_LABELS: Record<ReparationStatut, string> = {
  EN_ATTENTE_DIAGNOSTIC: "En attente de diagnostic",
  EN_COURS_REPARATION: "En cours de réparation",
  EN_ATTENTE_PIECES: "En attente de pièces",
  REPARE: "Réparé",
  IRREPARABLE: "Irréparable",
  EXPEDIE_RETOURNE: "Expédié / retourné",
};

export const REPARATION_PRIORITES: ReparationPriorite[] = [
  "NORMALE",
  "URGENTE",
  "CRITIQUE",
];

export const REPARATION_PRIORITE_LABELS: Record<ReparationPriorite, string> = {
  NORMALE: "Normale",
  URGENTE: "Urgente",
  CRITIQUE: "Critique",
};

/** Transitions proposées dans l'interface (le backend reste l'autorité). */
export const REPARATION_TRANSITIONS: Record<ReparationStatut, ReparationStatut[]> = {
  EN_ATTENTE_DIAGNOSTIC: [
    "EN_COURS_REPARATION",
    "EN_ATTENTE_PIECES",
    "REPARE",
    "IRREPARABLE",
  ],
  EN_COURS_REPARATION: ["EN_ATTENTE_PIECES", "REPARE", "IRREPARABLE"],
  EN_ATTENTE_PIECES: ["EN_COURS_REPARATION", "REPARE", "IRREPARABLE"],
  REPARE: [],
  IRREPARABLE: [],
  EXPEDIE_RETOURNE: [],
};

export interface Reparation {
  id: number;
  serviceId: number;
  serviceNom: string;
  equipementId: number | null;
  equipementNumero: string | null;
  equipementNom: string | null;
  numeroReparation: string;
  provenance: string;
  dateReception: string;
  panneDeclaree: string;
  nomMateriel: string;
  marque: string;
  modele: string;
  numeroSerie: string;
  quantite: number;
  unite: string;
  statutReparation: ReparationStatut;
  diagnosticTechnicien: string | null;
  travauxEffectues: string | null;
  piecesRemplacees: string | null;
  technicienResponsable: string;
  priorite: ReparationPriorite;
  dateFinReparation: string | null;
  dateSortie: string | null;
  destinataireRetour: string | null;
  bonSortie: string | null;
  createdBy: number | null;
  createdByNom: string | null;
  createdAt: string;
  updatedAt: string | null;
}

export interface ReparationFilters {
  search?: string;
  statut?: string;
  priorite?: string;
  serviceId?: number | null;
  dateFrom?: string;
  dateTo?: string;
}

export interface ReparationPreset {
  serviceId?: number | null;
  statut?: string;
  priorite?: string;
  search?: string;
}

export interface ReparationPayload {
  id?: number | null;
  serviceId: number;
  equipementId?: number | null;
  numeroReparation?: string | null;
  provenance: string;
  dateReception: string;
  panneDeclaree: string;
  nomMateriel: string;
  marque: string;
  modele: string;
  numeroSerie: string;
  quantite: number;
  unite: string;
  technicienResponsable: string;
  priorite: ReparationPriorite;
  diagnosticTechnicien?: string | null;
  travauxEffectues?: string | null;
  piecesRemplacees?: string | null;
}

export interface ReparationStatutPayload {
  id: number;
  statut: ReparationStatut;
  diagnosticTechnicien?: string | null;
  travauxEffectues?: string | null;
  piecesRemplacees?: string | null;
  dateFinReparation?: string | null;
}

export interface ReparationExpeditionPayload {
  id: number;
  dateSortie: string;
  destinataireRetour?: string | null;
  bonSortie: string;
  dateFinReparation?: string | null;
}

export interface ReparationEvent {
  id: number;
  reparationId: number;
  userId: number | null;
  username: string | null;
  action: string;
  ancienStatut: string | null;
  nouveauStatut: string | null;
  details: string | null;
  createdAt: string;
}

export interface ReparationDetail {
  reparation: Reparation;
  events: ReparationEvent[];
}

export interface ReparationStatutRepartition {
  statut: string;
  count: number;
}

export interface ReparationServiceStats {
  serviceId: number;
  nom: string;
  total: number;
  enAttenteDiagnostic: number;
  enCoursReparation: number;
  enAttentePieces: number;
  repare: number;
  irreparable: number;
  expedie: number;
  urgentes: number;
  pretesExpedition: number;
  tauxReparation: number;
  delaiMoyenJours: number;
}

export interface ReparationStats {
  total: number;
  enAttenteDiagnostic: number;
  enCoursReparation: number;
  enAttentePieces: number;
  repare: number;
  irreparable: number;
  expedie: number;
  urgentes: number;
  pretesExpedition: number;
  tauxReparation: number;
  delaiMoyenJours: number;
  parStatut: ReparationStatutRepartition[];
  services: ReparationServiceStats[];
}

export interface CreateUserPayload {
  username: string;
  nomComplet: string;
  password: string;
  role: Role;
  serviceId: number | null;
  actif: boolean;
  mustChangePassword?: boolean;
}

export interface UpdateUserPayload {
  id: number;
  username: string;
  nomComplet: string;
  role: Role;
  serviceId: number | null;
  actif: boolean;
}

export interface AuditLog {
  id: number;
  userId: number | null;
  username: string | null;
  action: string;
  equipementId: number | null;
  reparationId: number | null;
  details: string | null;
  timestamp: string;
}

export interface AuditPage {
  logs: AuditLog[];
  total: number;
}

export interface AuditFilters {
  search?: string;
  action?: string;
  limit?: number;
  offset?: number;
}

export interface ExportResult {
  path: string;
  count: number;
}

export interface BackupInfo {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export type BackupFrequency = "WEEKLY" | "BIWEEKLY" | "MONTHLY" | "CUSTOM";

export interface BackupSchedule {
  enabled: boolean;
  frequency: BackupFrequency;
  customDays: number | null;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastBackupFilename: string | null;
  updatedAt: string | null;
}

export interface UpdateBackupSchedulePayload {
  enabled: boolean;
  frequency: BackupFrequency;
  customDays?: number | null;
}

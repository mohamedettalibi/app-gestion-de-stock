import type { BadgeTone } from "../components/ui";

export interface AuditActionMeta {
  label: string;
  tone: BadgeTone;
}

export const AUDIT_ACTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "Toutes les actions" },
  { value: "CREATE_EQUIPEMENT", label: "Création d'équipement" },
  { value: "UPDATE_EQUIPEMENT", label: "Modification d'équipement" },
  { value: "UPDATE_INTERVENTION", label: "Mise à jour d'intervention" },
  { value: "DELETE_EQUIPEMENT", label: "Suppression d'équipement" },
  { value: "CREATE_REPARATION", label: "Réception d'une réparation" },
  { value: "UPDATE_REPARATION", label: "Modification d'une réparation" },
  { value: "REPARATION_STATUS", label: "Changement de statut réparation" },
  { value: "REPARATION_EXPEDITION", label: "Expédition d'une réparation" },
  { value: "DELETE_REPARATION", label: "Suppression d'une réparation" },
  { value: "EXPORT_REPARATIONS_CSV", label: "Export réparations CSV" },
  { value: "CREATE_USER", label: "Création d'utilisateur" },
  { value: "CREATE_SERVICE", label: "Création d'atelier" },
  { value: "UPDATE_USER", label: "Modification d'utilisateur" },
  { value: "DELETE_USER", label: "Suppression d'utilisateur" },
  { value: "RESET_PASSWORD", label: "Réinitialisation de mot de passe" },
  { value: "PASSWORD_CHANGED", label: "Mot de passe modifié" },
  { value: "USER_ACTIVATED", label: "Compte activé" },
  { value: "USER_DEACTIVATED", label: "Compte désactivé" },
  { value: "USER_UNLOCKED", label: "Compte déverrouillé" },
  { value: "ACCOUNT_LOCKED", label: "Compte verrouillé" },
  { value: "EXPORT_CSV", label: "Export CSV" },
  { value: "EXPORT_EXCEL", label: "Export Excel" },
  { value: "BACKUP_DATABASE", label: "Sauvegarde de la base" },
  { value: "BACKUP_DATABASE_AUTO", label: "Sauvegarde automatique" },
  { value: "UPDATE_BACKUP_SCHEDULE", label: "Planification des sauvegardes" },
  { value: "RESTORE_DATABASE", label: "Restauration de la base" },
  { value: "DELETE_BACKUP", label: "Suppression de sauvegarde" },
  { value: "LOGIN", label: "Connexion" },
  { value: "LOGIN_FAILED", label: "Échec de connexion" },
  { value: "LOGIN_LOCKED", label: "Connexion sur compte verrouillé" },
  { value: "LOGOUT", label: "Déconnexion" },
];

export function auditActionMeta(action: string): AuditActionMeta {
  switch (action) {
    case "CREATE_EQUIPEMENT":
      return { label: "Création matériel", tone: "emerald" };
    case "UPDATE_EQUIPEMENT":
      return { label: "Modification matériel", tone: "sky" };
    case "UPDATE_INTERVENTION":
      return { label: "Intervention", tone: "amber" };
    case "VALIDATION_CHANGED":
      return { label: "Validation", tone: "violet" };
    case "DELETE_EQUIPEMENT":
      return { label: "Suppression matériel", tone: "rose" };
    case "CREATE_REPARATION":
      return { label: "Réception réparation", tone: "sky" };
    case "UPDATE_REPARATION":
      return { label: "Modification réparation", tone: "sky" };
    case "REPARATION_STATUS":
      return { label: "Statut réparation", tone: "amber" };
    case "REPARATION_VALIDATION":
      return { label: "Validation réparation", tone: "emerald" };
    case "REPARATION_EXPEDITION":
      return { label: "Expédition réparation", tone: "violet" };
    case "DELETE_REPARATION":
      return { label: "Suppression réparation", tone: "rose" };
    case "EXPORT_REPARATIONS_CSV":
      return { label: "Export réparations CSV", tone: "sky" };
    case "CREATE_USER":
      return { label: "Création compte", tone: "emerald" };
    case "CREATE_SERVICE":
      return { label: "Création atelier", tone: "brand" };
    case "UPDATE_USER":
      return { label: "Modification compte", tone: "sky" };
    case "DELETE_USER":
      return { label: "Suppression compte", tone: "rose" };
    case "RESET_PASSWORD":
      return { label: "Mot de passe réinitialisé", tone: "amber" };
    case "PASSWORD_CHANGED":
      return { label: "Mot de passe modifié", tone: "amber" };
    case "USER_ACTIVATED":
      return { label: "Compte activé", tone: "emerald" };
    case "USER_DEACTIVATED":
      return { label: "Compte désactivé", tone: "rose" };
    case "USER_UNLOCKED":
      return { label: "Compte déverrouillé", tone: "emerald" };
    case "ACCOUNT_LOCKED":
      return { label: "Compte verrouillé", tone: "rose" };
    case "EXPORT_CSV":
      return { label: "Export CSV", tone: "sky" };
    case "EXPORT_EXCEL":
      return { label: "Export Excel", tone: "emerald" };
    case "BACKUP_DATABASE":
      return { label: "Sauvegarde base", tone: "violet" };
    case "BACKUP_DATABASE_AUTO":
      return { label: "Sauvegarde automatique", tone: "violet" };
    case "UPDATE_BACKUP_SCHEDULE":
      return { label: "Planification sauvegardes", tone: "sky" };
    case "RESTORE_DATABASE":
      return { label: "Restauration base", tone: "amber" };
    case "DELETE_BACKUP":
      return { label: "Sauvegarde supprimée", tone: "rose" };
    case "LOGIN":
      return { label: "Connexion", tone: "slate" };
    case "LOGIN_FAILED":
      return { label: "Échec de connexion", tone: "rose" };
    case "LOGIN_LOCKED":
      return { label: "Compte verrouillé", tone: "rose" };
    case "LOGOUT":
      return { label: "Déconnexion", tone: "slate" };
    default:
      return { label: action, tone: "slate" };
  }
}

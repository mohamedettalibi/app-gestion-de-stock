import type { BadgeTone } from "../components/ui";
import {
  REPARATION_NATURE_LABELS,
  REPARATION_SITUATION_LABELS,
  type Reparation,
  type ReparationNature,
  type ReparationSituation,
} from "../types";

export const REPARATION_SITUATION_TONES: Record<ReparationSituation, BadgeTone> = {
  REPARE: "emerald",
  NON_REPARE: "rose",
  INSTANCE: "amber",
  REFORME: "zinc",
};

export const REPARATION_NATURE_TONES: Record<ReparationNature, BadgeTone> = {
  REPARATION: "sky",
  CHANGEMENT_PIECE: "violet",
};

export function situationLabel(value?: string | null): string {
  if (!value) return "En cours";
  return (
    REPARATION_SITUATION_LABELS[value as ReparationSituation] ?? value
  );
}

export function natureLabel(value?: string | null): string {
  if (!value) return "—";
  return REPARATION_NATURE_LABELS[value as ReparationNature] ?? value;
}

/* -------------------------------------------------------------------------- */
/*             Circuit numérique Unité ➔ Magasin ➔ Ateliers ➔ Unité           */
/* -------------------------------------------------------------------------- */

/**
 * Étapes du circuit numérique dérivées des seuls champs officiels du dossier
 * (situation actuelle, date d'envoi, diagnostic, reversement). Aucune colonne
 * ni route supplémentaire n'est nécessaire.
 */
export type ReparationWorkflowKey =
  | "DISPATCHED"
  | "IN_PROGRESS"
  | "DIAGNOSTIC"
  | "REPAIRED"
  | "RETURNED"
  | "IRREPARABLE";

export const REPARATION_WORKFLOW_META: Record<
  ReparationWorkflowKey,
  { label: string; className: string }
> = {
  DISPATCHED: {
    label: "Dispatché (En attente)",
    className: "border-sky-400/30 bg-sky-500/15 text-sky-300",
  },
  IN_PROGRESS: {
    label: "Pris en charge",
    className: "border-emerald-400/30 bg-emerald-500/15 text-emerald-300",
  },
  DIAGNOSTIC: {
    label: "En diagnostic",
    className: "border-amber-400/30 bg-amber-500/15 text-amber-300",
  },
  REPAIRED: {
    label: "Réparé (À restituer)",
    className: "border-emerald-400/30 bg-emerald-500/15 text-emerald-300",
  },
  RETURNED: {
    label: "Retourné Magasin",
    className: "border-amber-400/30 bg-amber-500/15 text-amber-300",
  },
  IRREPARABLE: {
    label: "Irréparable / Réformé",
    className: "border-rose-400/30 bg-rose-500/15 text-rose-300",
  },
};

export function reparationWorkflowKey(reparation: Reparation): ReparationWorkflowKey {
  const hasDiagnostic = Boolean(
    reparation.diagnosticInterne.trim() ||
      reparation.numeroFicheDiagnostic.trim() ||
      reparation.natureIntervention,
  );
  const returned = Boolean(
    reparation.dateReversement || reparation.referenceReversement.trim(),
  );

  if (reparation.situationActuelle === "REPARE") {
    return returned ? "RETURNED" : "REPAIRED";
  }
  if (
    reparation.situationActuelle === "NON_REPARE" ||
    reparation.situationActuelle === "REFORME"
  ) {
    return "IRREPARABLE";
  }
  if (reparation.situationActuelle === "INSTANCE") {
    return hasDiagnostic ? "DIAGNOSTIC" : "IN_PROGRESS";
  }
  if (reparation.dateEnvoi) {
    return hasDiagnostic ? "DIAGNOSTIC" : "IN_PROGRESS";
  }
  if (hasDiagnostic) return "DIAGNOSTIC";
  return "DISPATCHED";
}

export function reparationWorkflow(reparation: Reparation) {
  const key = reparationWorkflowKey(reparation);
  const meta = REPARATION_WORKFLOW_META[key];
  const signed = key !== "DISPATCHED";
  const signer = reparation.createdByNom?.trim() || "Atelier";
  return {
    key,
    label: meta.label,
    className: meta.className,
    signed,
    signatureLabel: signed ? `Signée - ${signer}` : "Non signée (À valider)",
  };
}

export function reparationOrderCode(reparation: Reparation): string {
  const year = reparation.datePerception?.slice(0, 4) || "----";
  return `ORD-${year}-${String(reparation.numeroOrdre).padStart(4, "0")}`;
}

export type ReparationWorkflowAction =
  | "signer"
  | "dossier"
  | "bon"
  | "bon-sortie"
  | "reforme"
  | "voir";

export const REPARATION_WORKFLOW_ACTION_LABELS: Record<
  ReparationWorkflowAction,
  string
> = {
  signer: "Signer",
  dossier: "Dossier",
  bon: "Bon",
  "bon-sortie": "Bon Sortie",
  reforme: "Réforme",
  voir: "Voir",
};

const ACTIONS_BY_STATUS: Record<ReparationWorkflowKey, ReparationWorkflowAction[]> = {
  DISPATCHED: ["signer", "dossier", "bon"],
  IN_PROGRESS: ["dossier", "bon", "voir"],
  DIAGNOSTIC: ["dossier", "bon", "voir"],
  REPAIRED: ["bon-sortie", "dossier"],
  RETURNED: ["dossier", "bon", "voir"],
  IRREPARABLE: ["reforme", "dossier"],
};

export function reparationWorkflowActions(
  key: ReparationWorkflowKey,
  canWrite: boolean,
): ReparationWorkflowAction[] {
  const actions = ACTIONS_BY_STATUS[key];
  if (canWrite) return actions;
  return actions.filter((action) => action !== "signer" && action !== "reforme");
}

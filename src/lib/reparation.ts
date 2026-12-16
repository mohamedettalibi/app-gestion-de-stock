import type { BadgeTone } from "../components/ui";
import {
  REPARATION_PRIORITE_LABELS,
  REPARATION_STATUT_LABELS,
  type ReparationPriorite,
  type ReparationStatut,
} from "../types";

export const REPARATION_STATUT_TONES: Record<ReparationStatut, BadgeTone> = {
  EN_ATTENTE_DIAGNOSTIC: "sky",
  EN_COURS_REPARATION: "amber",
  EN_ATTENTE_PIECES: "violet",
  REPARE: "emerald",
  IRREPARABLE: "rose",
  EXPEDIE_RETOURNE: "zinc",
};

export const REPARATION_STATUT_HEX: Record<ReparationStatut, string> = {
  EN_ATTENTE_DIAGNOSTIC: "#0ea5e9",
  EN_COURS_REPARATION: "#f59e0b",
  EN_ATTENTE_PIECES: "#8b5cf6",
  REPARE: "#10b981",
  IRREPARABLE: "#f43f5e",
  EXPEDIE_RETOURNE: "#94a3b8",
};

export const REPARATION_PRIORITE_TONES: Record<ReparationPriorite, BadgeTone> = {
  NORMALE: "slate",
  URGENTE: "amber",
  CRITIQUE: "rose",
};

export function statutLabel(statut: string): string {
  return (
    REPARATION_STATUT_LABELS[statut as ReparationStatut] ?? "Statut inconnu"
  );
}

export function prioriteLabel(priorite: string): string {
  return (
    REPARATION_PRIORITE_LABELS[priorite as ReparationPriorite] ?? priorite
  );
}

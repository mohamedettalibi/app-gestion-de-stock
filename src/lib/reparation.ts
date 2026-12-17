import type { BadgeTone } from "../components/ui";
import {
  REPARATION_NATURE_LABELS,
  REPARATION_SITUATION_LABELS,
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

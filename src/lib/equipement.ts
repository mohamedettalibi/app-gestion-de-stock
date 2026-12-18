import { shortServiceName } from "./format";
import type { Equipement, EquipementEtat } from "../types";

/**
 * Libellés d'affichage des états du matériel.
 * Les valeurs stockées en base restent inchangées (ETATS) : seul l'affichage
 * est adapté au vocabulaire de l'inventaire (Disponible / Hors service…).
 */
export const EQUIPEMENT_ETAT_LABELS: Record<EquipementEtat, string> = {
  Fonctionnel: "Disponible",
  "En panne": "Hors service",
  "En réparation": "En réparation",
  "En attente": "En attente",
  Réformé: "Réformé",
};

export function equipementEtatLabel(etat: string): string {
  return EQUIPEMENT_ETAT_LABELS[etat as EquipementEtat] ?? etat;
}

/** Classes des pastilles d'état (thème Atelier Dark UI). */
export const EQUIPEMENT_ETAT_CLASSES: Record<string, string> = {
  Fonctionnel: "border-emerald-400/30 bg-emerald-500/15 text-emerald-300",
  "En panne": "border-rose-400/35 bg-rose-500/15 text-rose-300",
  "En réparation": "border-amber-400/30 bg-amber-500/15 text-amber-300",
  "En attente": "border-sky-400/30 bg-sky-500/15 text-sky-300",
  Réformé: "border-white/10 bg-white/[0.06] text-ink-400",
};

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Classes des pastilles d'atelier (Radar, Radio, Informatique…). */
export function atelierBadgeClasses(serviceNom: string): string {
  const normalized = normalize(serviceNom);
  if (normalized.includes("radar")) {
    return "border-sky-400/30 bg-sky-500/10 text-sky-300";
  }
  if (normalized.includes("radio")) {
    return "border-violet-400/30 bg-violet-500/10 text-violet-300";
  }
  if (normalized.includes("info")) {
    return "border-teal-400/30 bg-teal-500/10 text-teal-300";
  }
  return "border-brand-400/30 bg-brand-500/10 text-brand-300";
}

/**
 * Catégorie d'inventaire dérivée de la désignation et de l'atelier.
 * Le modèle SQLite ne stocke pas de catégorie : aucun backend n'est modifié.
 */
export function equipementCategorie(equipment: Equipement): string {
  const text = normalize(
    `${equipment.nomMateriel} ${equipment.modele} ${equipment.marque}`,
  );

  if (/\bantenne/.test(text)) return "Antennes";
  if (/\b(radar|sonar)\b/.test(text)) {
    return /\bsurveillance\b/.test(text) ? "Surveillance" : "Radar";
  }
  if (/\b(emetteur|recepteur|radio|vhf|uhf|hf|station|transmission|talkie|walkie)\b/.test(text)) {
    return "Transmissions";
  }
  if (/\b(cable|coaxial|connectique|fibre)\b/.test(text)) return "Câblage";
  if (/\b(serveur|switch|routeur|reseau|baie|firewall|nas)\b/.test(text)) return "Réseau";
  if (/\b(toner|cartouche|consommable|papier|encre)\b/.test(text)) return "Consommables";
  if (/\b(ordinateur|portable|pc|ecran|imprimante|scanner|onduleur|clavier|souris)\b/.test(text)) {
    return "Informatique";
  }
  return shortServiceName(equipment.serviceNom) || "Divers";
}

/** Emplacement d'affichage dérivé de l'atelier, de l'état et de la sortie. */
export function equipementEmplacement(equipment: Equipement): string {
  const atelier = shortServiceName(equipment.serviceNom) || "Atelier";
  switch (equipment.etatMateriel) {
    case "Réformé":
      return "Stock Réforme";
    case "En réparation":
      return `${atelier} · Réparation`;
    case "En panne":
      return `${atelier} · En panne`;
    case "En attente":
      return `${atelier} · En attente`;
    default:
      return equipment.dateSortie ? `Sorti · ${atelier}` : `${atelier} · En service`;
  }
}

/** Construit une série cumulative par mois d'entrée pour les sparklines. */
export function buildEquipementTrend(
  equipements: Equipement[],
  keep: (equipment: Equipement) => boolean,
): number[] {
  const valid = equipements.filter((item) =>
    /^\d{4}-\d{2}/.test(item.dateEntree ?? ""),
  );
  if (valid.length === 0) return [0, 0];

  const months = valid.map((item) => item.dateEntree.slice(0, 7)).sort();
  const first = months[0];
  const last = months[months.length - 1];
  const [firstYear, firstMonth] = first.split("-").map(Number);
  const [lastYear, lastMonth] = last.split("-").map(Number);

  const series: string[] = [];
  let year = firstYear;
  let month = firstMonth;
  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    series.push(`${year}-${String(month).padStart(2, "0")}`);
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }

  const monthly = series.map((key) =>
    valid.reduce((count, item) => {
      if (item.dateEntree.slice(0, 7) > key) return count;
      return keep(item) ? count + 1 : count;
    }, 0),
  );

  // Une seule période : un point de départ nul rend la courbe lisible.
  if (monthly.length === 1) return [0, monthly[0]];
  return monthly;
}

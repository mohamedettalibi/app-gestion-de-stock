import { Boxes, Monitor, Radio, Radar, type LucideIcon } from "lucide-react";

export interface ServiceMeta {
  icon: LucideIcon;
  soft: string;
  text: string;
  border: string;
  gradient: string;
  hex: string;
}

const META: Record<string, ServiceMeta> = {
  radar: {
    icon: Radar,
    soft: "bg-sky-50",
    text: "text-sky-600",
    border: "border-sky-100",
    gradient: "from-sky-500 to-cyan-400",
    hex: "#0ea5e9",
  },
  radio: {
    icon: Radio,
    soft: "bg-violet-50",
    text: "text-violet-600",
    border: "border-violet-100",
    gradient: "from-violet-500 to-fuchsia-400",
    hex: "#8b5cf6",
  },
  informatique: {
    icon: Monitor,
    soft: "bg-emerald-50",
    text: "text-emerald-600",
    border: "border-emerald-100",
    gradient: "from-emerald-500 to-teal-400",
    hex: "#10b981",
  },
};

export function serviceMeta(nom: string): ServiceMeta {
  const normalized = nom.toLowerCase();
  if (normalized.includes("radar")) return META.radar;
  if (normalized.includes("radio")) return META.radio;
  if (normalized.includes("info")) return META.informatique;
  return {
    icon: Boxes,
    soft: "bg-brand-50",
    text: "text-brand-600",
    border: "border-brand-100",
    gradient: "from-brand-500 to-brand-400",
    hex: "#e05a47",
  };
}

export const ETAT_COLORS: Record<string, string> = {
  Fonctionnel: "#22c55e",
  "En panne": "#e05a47",
  "En réparation": "#f59e0b",
  "En attente": "#38bdf8",
  Réformé: "#94a3b8",
};



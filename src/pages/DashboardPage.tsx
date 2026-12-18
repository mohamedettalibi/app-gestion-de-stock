import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowRight,
  BellRing,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Clock3,
  FileSpreadsheet,
  PackageOpen,
  Plus,
  RefreshCw,
  Search,
  Upload,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { roleCanWrite, roleHasGlobalScope } from "../types";
import { api, ApiError, isDesktopRuntime } from "../lib/api";
import { cx, formatNumber, shortServiceName } from "../lib/format";
import { serviceMeta } from "../lib/theme";
import type {
  DashboardStats,
  EquipmentPreset,
  Equipement,
  Reparation,
  ReparationFilters,
  ReparationPreset,
  ServiceStats,
} from "../types";
import { Button, LoadingState } from "../components/ui";
import { useToast } from "../components/ToastProvider";
import { ReparationFormModal } from "../components/ReparationFormModal";
import { ReparationImportModal } from "../components/ReparationImportModal";

interface DashboardPageProps {
  onOpenEquipment: (preset?: EquipmentPreset) => void;
  onOpenReparations: (preset?: ReparationPreset) => void;
}

type TabKey = "all" | "attente" | "encours" | "retard" | "termines";
type StatusKey =
  | "diagnostic"
  | "reparation"
  | "pieces"
  | "retard"
  | "termine"
  | "reforme"
  | "non_repare";
type PriorityKey = "URGENT" | "HAUTE" | "NORMALE";

const TAB_LABELS: Record<TabKey, string> = {
  all: "Tous les dossiers",
  attente: "En attente / Diagnostic",
  encours: "En cours",
  retard: "En retard",
  termines: "Terminés récents",
};

const STATUS_OPTIONS: Array<{ value: StatusKey; label: string }> = [
  { value: "diagnostic", label: "En diagnostic" },
  { value: "retard", label: "En retard (>7j)" },
  { value: "reparation", label: "En réparation" },
  { value: "pieces", label: "Pièces en attente" },
  { value: "termine", label: "Terminé / Test" },
  { value: "reforme", label: "Réformé" },
  { value: "non_repare", label: "Non réparé" },
];

const STATUS_CLASSES: Record<StatusKey, string> = {
  diagnostic: "border-amber-400/35 bg-amber-500/15 text-amber-300",
  reparation: "border-sky-400/35 bg-sky-500/15 text-sky-300",
  pieces: "border-amber-400/35 bg-amber-500/15 text-amber-300",
  retard: "border-rose-400/40 bg-rose-500/15 text-rose-300",
  termine: "border-emerald-400/35 bg-emerald-500/15 text-emerald-300",
  reforme: "border-ink-200 bg-white/5 text-ink-400",
  non_repare: "border-rose-400/35 bg-rose-500/10 text-rose-300",
};

interface EnrichedReparation {
  reparation: Reparation;
  ageDays: number;
  isClosed: boolean;
  statusKey: StatusKey;
  statusLabel: string;
  priority: PriorityKey;
  category: Exclude<TabKey, "all">;
  perceptionDate: Date | null;
  closureDate: Date | null;
}

const DAY_MS = 86_400_000;

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function startOfWeek(date: Date): Date {
  const copy = startOfDay(date);
  const offset = (copy.getDay() + 6) % 7;
  return addDays(copy, -offset);
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function startOfYear(date: Date): Date {
  return new Date(date.getFullYear(), 0, 1);
}

function parseDate(value?: string | null): Date | null {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value.trim());
  if (match) {
    const parsed = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return startOfDay(parsed);
}

function toIsoDate(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function formatTableDate(value?: string | null): string {
  const date = parseDate(value);
  if (!date) return "—";
  const day = String(date.getDate()).padStart(2, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  return `${day}/${month}/${date.getFullYear()}`;
}

function daysBetween(later: Date, earlier: Date): number {
  return Math.floor((later.getTime() - earlier.getTime()) / DAY_MS);
}

function enrichReparation(item: Reparation, today: Date): EnrichedReparation {
  const perceptionDate = parseDate(item.datePerception);
  const ageDays = perceptionDate ? Math.max(0, daysBetween(today, perceptionDate)) : 0;
  const situation = item.situationActuelle;
  const isClosed =
    situation === "REPARE" || situation === "REFORME" || situation === "NON_REPARE";

  let statusKey: StatusKey;
  let statusLabel: string;
  let category: Exclude<TabKey, "all">;

  if (situation === "REPARE") {
    statusKey = "termine";
    statusLabel = "Terminé / Test";
    category = "termines";
  } else if (situation === "REFORME") {
    statusKey = "reforme";
    statusLabel = "Réformé";
    category = "termines";
  } else if (situation === "NON_REPARE") {
    statusKey = "non_repare";
    statusLabel = "Non réparé";
    category = "termines";
  } else if (ageDays > 7) {
    statusKey = "retard";
    statusLabel = "En retard (>7j)";
    category = "retard";
  } else if (item.natureIntervention === "CHANGEMENT_PIECE") {
    statusKey = "pieces";
    statusLabel = "Pièces en attente";
    category = "attente";
  } else if (
    item.natureIntervention === "REPARATION" ||
    item.diagnosticInterne.trim().length > 0
  ) {
    statusKey = "reparation";
    statusLabel = "En réparation";
    category = "encours";
  } else {
    statusKey = "diagnostic";
    statusLabel = "En diagnostic";
    category = "attente";
  }

  let priority: PriorityKey;
  if (statusKey === "retard") {
    priority = "URGENT";
  } else if (
    statusKey === "non_repare" ||
    statusKey === "diagnostic" ||
    statusKey === "pieces" ||
    (statusKey === "reparation" && ageDays >= 5)
  ) {
    priority = "HAUTE";
  } else {
    priority = "NORMALE";
  }

  const closureDate = isClosed
    ? (parseDate(item.dateReversement) ??
      parseDate(item.updatedAt) ??
      parseDate(item.createdAt) ??
      perceptionDate)
    : null;

  return {
    reparation: item,
    ageDays,
    isClosed,
    statusKey,
    statusLabel,
    priority,
    category,
    perceptionDate,
    closureDate,
  };
}

function matchesDateFilter(
  row: EnrichedReparation,
  filter: string,
  today: Date,
): boolean {
  if (filter === "all") return true;
  if (!row.perceptionDate) return false;
  switch (filter) {
    case "today":
      return row.perceptionDate.getTime() === today.getTime();
    case "7d": {
      const from = addDays(today, -6);
      return row.perceptionDate >= from && row.perceptionDate <= today;
    }
    case "month": {
      const from = startOfMonth(today);
      return row.perceptionDate >= from && row.perceptionDate <= today;
    }
    case "year": {
      const from = startOfYear(today);
      return row.perceptionDate >= from && row.perceptionDate <= today;
    }
    default:
      return true;
  }
}

function computeStockTrend(equipements: Equipement[], today: Date): number[] {
  const weekStart = startOfWeek(today);
  return Array.from({ length: 6 }, (_, index) => {
    const weekEnd = addDays(weekStart, (index - 5) * 7 + 6);
    return equipements.reduce((count, equipement) => {
      const date = parseDate(equipement.dateEntree);
      return count + (date && date <= weekEnd ? 1 : 0);
    }, 0);
  });
}

function isActiveAt(row: EnrichedReparation, moment: Date): boolean {
  if (!row.perceptionDate || row.perceptionDate > moment) return false;
  if (!row.isClosed) return true;
  return Boolean(row.closureDate && row.closureDate > moment);
}

function computeActiveTrend(rows: EnrichedReparation[], today: Date): number[] {
  const weekStart = startOfWeek(today);
  return Array.from({ length: 6 }, (_, index) => {
    const weekEnd = addDays(weekStart, (index - 5) * 7 + 6);
    return rows.reduce((count, row) => count + (isActiveAt(row, weekEnd) ? 1 : 0), 0);
  });
}

function computeLateTrend(rows: EnrichedReparation[], today: Date): number[] {
  const weekStart = startOfWeek(today);
  return Array.from({ length: 6 }, (_, index) => {
    const weekEnd = addDays(weekStart, (index - 5) * 7 + 6);
    return rows.reduce((count, row) => {
      if (!isActiveAt(row, weekEnd) || !row.perceptionDate) return count;
      return count + (daysBetween(weekEnd, row.perceptionDate) > 7 ? 1 : 0);
    }, 0);
  });
}

function computeDoneTrend(rows: EnrichedReparation[], today: Date): number[] {
  const weekStart = startOfWeek(today);
  return Array.from({ length: 6 }, (_, index) => {
    const weekEnd = addDays(weekStart, (index - 5) * 7 + 6);
    const from = addDays(weekEnd, -6);
    return rows.reduce((count, row) => {
      if (!row.isClosed || !row.closureDate) return count;
      return count + (row.closureDate >= from && row.closureDate <= weekEnd ? 1 : 0);
    }, 0);
  });
}

function joinFrench(items: string[]): string {
  if (items.length === 0) return "tous les ateliers";
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(", ")} et ${items[items.length - 1]}`;
}

function Sparkline({ values, color }: { values: number[]; color: string }) {
  const gradientId = `spark-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const width = 86;
  const height = 36;
  const padX = 4;
  const padY = 5;
  const safe = values.length >= 2 ? values : [...values, ...values];
  if (safe.length < 2) safe.push(0);
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const span = max - min;
  const points = safe.map((value, index) => ({
    x: padX + (index / (safe.length - 1)) * (width - padX * 2),
    y:
      span === 0
        ? height / 2
        : height - padY - ((value - min) / span) * (height - padY * 2),
  }));

  let linePath = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[index - 1] ?? points[index];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[index + 2] ?? p2;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    linePath += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  const first = points[0];
  const last = points[points.length - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(2)} ${height} L ${first.x.toFixed(2)} ${height} Z`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.34" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function PriorityBadge({ priority }: { priority: PriorityKey }) {
  const classes =
    priority === "URGENT"
      ? "border-rose-400/40 bg-rose-500/15 text-rose-300"
      : priority === "HAUTE"
        ? "border-amber-400/40 bg-amber-500/15 text-amber-300"
        : "border-ink-200 bg-white/5 text-ink-400";
  return (
    <span
      className={cx(
        "inline-flex items-center rounded-md border px-1.5 py-0.5 text-[8.5px] font-bold uppercase tracking-[0.07em]",
        classes,
      )}
    >
      {priority}
    </span>
  );
}

function KpiCard({
  label,
  value,
  suffix,
  hint,
  color,
  values,
  onClick,
  active,
}: {
  label: string;
  value: string;
  suffix?: string;
  hint: string;
  color: string;
  values: number[];
  onClick: () => void;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "card rounded-xl p-3.5 text-left transition hover:-translate-y-0.5 hover:border-ink-200 hover:shadow-float",
        active && "border-brand-400/50",
      )}
    >
      <span className="block truncate text-[10.5px] font-medium text-ink-400">{label}</span>
      <span className="mt-1 flex items-center justify-between gap-2">
        <span className="min-w-0">
          <span className="flex items-baseline gap-1.5">
            <span
              className="text-[23px] font-bold leading-none tracking-tight"
              style={{ color }}
            >
              {value}
            </span>
            {suffix ? (
              <span className="text-[10.5px] font-semibold" style={{ color }}>
                {suffix}
              </span>
            ) : null}
          </span>
          <span className="mt-2 block truncate text-[9.5px] text-ink-400">{hint}</span>
        </span>
        <Sparkline values={values} color={color} />
      </span>
    </button>
  );
}

export function DashboardPage({ onOpenEquipment, onOpenReparations }: DashboardPageProps) {
  const { user, services } = useAuth();
  const toast = useToast();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [reparations, setReparations] = useState<Reparation[]>([]);
  const [equipements, setEquipements] = useState<Equipement[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [alertDismissed, setAlertDismissed] = useState(false);
  const [search, setSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("all");
  const [tab, setTab] = useState<TabKey>("all");
  const [page, setPage] = useState(1);

  const [importOpen, setImportOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const hasLoaded = useRef(false);
  const tableSectionRef = useRef<HTMLDivElement>(null);
  const pageSize = 5;

  const isGlobal = roleHasGlobalScope(user?.role);
  const canWrite = roleCanWrite(user?.role);
  const repairServices = useMemo(
    () => services.filter((service) => service.gestionReparation),
    [services],
  );

  const today = useMemo(() => startOfDay(new Date()), []);

  useEffect(() => {
    let active = true;
    if (hasLoaded.current) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);

    Promise.all([
      api.getDashboardStats(),
      api.listReparations({}),
      api.listEquipements({}),
    ])
      .then(([dashboardStats, reparationList, equipementList]) => {
        if (!active) return;
        setStats(dashboardStats);
        setReparations(reparationList);
        setEquipements(equipementList);
        hasLoaded.current = true;
      })
      .catch((err) => {
        if (!active) return;
        const message =
          err instanceof ApiError ? err.message : "Chargement impossible.";
        if (hasLoaded.current) {
          toast.error(message, "Actualisation impossible");
        } else {
          setError(message);
        }
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
        setRefreshing(false);
      });

    return () => {
      active = false;
    };
  }, [reloadKey, toast]);

  const enriched = useMemo(
    () => reparations.map((item) => enrichReparation(item, today)),
    [reparations, today],
  );

  const activeRows = useMemo(() => enriched.filter((row) => !row.isClosed), [enriched]);
  const lateRows = useMemo(
    () => activeRows.filter((row) => row.statusKey === "retard"),
    [activeRows],
  );
  const monthStart = useMemo(() => startOfMonth(today), [today]);
  const doneThisMonth = useMemo(
    () =>
      enriched.filter(
        (row) =>
          row.isClosed &&
          row.closureDate !== null &&
          row.closureDate >= monthStart &&
          row.closureDate <= today,
      ).length,
    [enriched, monthStart, today],
  );

  const addedThisWeek = useMemo(() => {
    const weekStart = startOfWeek(today);
    return equipements.filter((equipement) => {
      const date = parseDate(equipement.dateEntree);
      return Boolean(date && date >= weekStart && date <= today);
    }).length;
  }, [equipements, today]);

  const stockTrend = useMemo(
    () => computeStockTrend(equipements, today),
    [equipements, today],
  );
  const activeTrend = useMemo(() => computeActiveTrend(enriched, today), [enriched, today]);
  const lateTrend = useMemo(() => computeLateTrend(enriched, today), [enriched, today]);
  const doneTrend = useMemo(() => computeDoneTrend(enriched, today), [enriched, today]);

  const serviceCards = useMemo(() => {
    if (!stats) return [];
    return stats.services.map((service: ServiceStats) => {
      const rows = enriched.filter(
        (row) => row.reparation.serviceId === service.serviceId,
      );
      const activeCount = rows.filter((row) => !row.isClosed).length;
      const lateCount = rows.filter((row) => row.statusKey === "retard").length;
      return {
        service,
        meta: serviceMeta(service.nom),
        active: activeCount,
        late: lateCount,
      };
    });
  }, [stats, enriched]);

  const alertBreakdown = useMemo(() => {
    return serviceCards
      .map((card) => {
        const rows = activeRows.filter(
          (row) => row.reparation.serviceId === card.service.serviceId,
        );
        const late = rows.filter((row) => row.statusKey === "retard").length;
        const urgent = rows.filter((row) => row.priority === "HAUTE").length;
        return { nom: card.service.nom, late, urgent };
      })
      .filter((item) => item.late > 0 || item.urgent > 0);
  }, [serviceCards, activeRows]);

  const alertDetail = alertBreakdown
    .map((item) => {
      const lateLabel =
        item.late > 0
          ? `${formatNumber(item.late)} retard${item.late > 1 ? "s" : ""} >7j`
          : null;
      const urgentLabel =
        item.urgent > 0
          ? `${formatNumber(item.urgent)} urgent${item.urgent > 1 ? "s" : ""}`
          : null;
      return `${item.nom} ${[lateLabel, urgentLabel].filter(Boolean).join(", ")}`;
    })
    .join(" · ");

  const searchTerm = search.trim().toLowerCase();

  const prefiltered = useMemo(() => {
    return enriched.filter((row) => {
      const item = row.reparation;
      if (serviceFilter && String(item.serviceId) !== serviceFilter) return false;
      if (priorityFilter && row.priority !== priorityFilter) return false;
      if (!matchesDateFilter(row, dateFilter, today)) return false;
      if (searchTerm) {
        const haystack = [
          String(item.numeroOrdre),
          item.reference,
          item.numeroFicheArrivee,
          item.designationMateriel,
          item.numeroSerie,
          item.unite,
          item.panneSignalee,
          item.diagnosticInterne,
          item.observation,
          item.serviceNom,
          item.createdByNom ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(searchTerm)) return false;
      }
      return true;
    });
  }, [enriched, serviceFilter, priorityFilter, dateFilter, searchTerm, today]);

  const tabCounts = useMemo(() => {
    const counts: Record<TabKey, number> = {
      all: prefiltered.length,
      attente: 0,
      encours: 0,
      retard: 0,
      termines: 0,
    };
    for (const row of prefiltered) {
      counts[row.category] += 1;
    }
    return counts;
  }, [prefiltered]);

  const filteredRows = useMemo(() => {
    return prefiltered
      .filter(
        (row) =>
          (tab === "all" || row.category === tab) &&
          (!statusFilter || row.statusKey === statusFilter),
      )
      .sort(
        (a, b) =>
          b.reparation.numeroOrdre - a.reparation.numeroOrdre ||
          b.reparation.id - a.reparation.id,
      );
  }, [prefiltered, tab, statusFilter]);

  useEffect(() => {
    setPage(1);
  }, [search, serviceFilter, statusFilter, priorityFilter, dateFilter, tab]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filteredRows.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );
  const rangeFrom = filteredRows.length === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeTo = Math.min(safePage * pageSize, filteredRows.length);

  const scrollToTable = () => {
    window.setTimeout(() => {
      tableSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 60);
  };

  const notifyDataChanged = () => {
    window.dispatchEvent(new CustomEvent("atelierpro:data-changed"));
    setReloadKey((value) => value + 1);
  };

  const handleRefresh = () => {
    window.dispatchEvent(new CustomEvent("atelierpro:data-changed"));
    setReloadKey((value) => value + 1);
  };

  const handleExportExcel = async () => {
    const filters: ReparationFilters = {};
    if (searchTerm) filters.search = search.trim();
    if (serviceFilter) filters.serviceId = Number(serviceFilter);
    if (dateFilter === "today") {
      filters.dateFrom = toIsoDate(today);
      filters.dateTo = toIsoDate(today);
    } else if (dateFilter === "7d") {
      filters.dateFrom = toIsoDate(addDays(today, -6));
      filters.dateTo = toIsoDate(today);
    } else if (dateFilter === "month") {
      filters.dateFrom = toIsoDate(startOfMonth(today));
      filters.dateTo = toIsoDate(today);
    } else if (dateFilter === "year") {
      filters.dateFrom = toIsoDate(startOfYear(today));
      filters.dateTo = toIsoDate(today);
    }
    if (statusFilter === "termine") filters.situation = "REPARE";
    else if (statusFilter === "reforme") filters.situation = "REFORME";
    else if (statusFilter === "non_repare") filters.situation = "NON_REPARE";

    setExporting(true);
    try {
      const result = await api.exportReparationsExcel(filters);
      toast.success(
        `${result.count} ligne(s) exportée(s) au format officiel ${
          isDesktopRuntime
            ? "dans le dossier Téléchargements"
            : "dans les téléchargements du navigateur"
        }.`,
        "Export Excel prêt",
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Export impossible.");
    } finally {
      setExporting(false);
    }
  };

  const showPending = () => {
    setSearch("");
    setServiceFilter("");
    setStatusFilter("");
    setPriorityFilter("");
    setDateFilter("all");
    setTab("attente");
    setPage(1);
    scrollToTable();
  };

  const selectTab = (next: TabKey) => {
    setTab(next);
    setStatusFilter("");
    setPage(1);
  };

  const defaultServiceId = isGlobal
    ? serviceFilter
      ? Number(serviceFilter)
      : null
    : (user?.serviceId ?? null);

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <LoadingState label="Préparation de votre tableau de bord…" />
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div className="card flex flex-col items-center justify-center px-6 py-16 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
          <CircleAlert size={22} />
        </div>
        <h2 className="mt-4 text-sm font-bold text-ink-900">
          Tableau de bord indisponible
        </h2>
        <p className="mt-1 max-w-md text-sm text-ink-500">
          {error ?? "Erreur inconnue."}
        </p>
        <Button className="mt-5" variant="secondary" onClick={handleRefresh}>
          Réessayer
        </Button>
      </div>
    );
  }

  const atelierNames = joinFrench(
    stats.services.map((service) => shortServiceName(service.nom)),
  );
  const serviceCountLabel = `${formatNumber(stats.services.length)} Atelier${
    stats.services.length > 1 ? "s" : ""
  }`;

  return (
    <>
      <div className="space-y-3">
        <div className="flex min-w-0 items-center justify-between gap-3">
          <div className="min-w-0 flex-1 lg:min-w-[200px]">
            <h1
              title="Tableau de bord — Gestion & Réparations"
              className="truncate whitespace-nowrap text-[19px] font-semibold tracking-tight text-ink-950 min-[1360px]:text-[23px] 2xl:text-2xl"
            >
              Tableau de bord — Gestion &amp; Réparations
            </h1>
            <p
              title={`Vue globale et suivi des ateliers : ${atelierNames}`}
              className="mt-1 truncate text-[11.5px] text-ink-400"
            >
              Vue globale et suivi des ateliers : {atelierNames}
            </p>
          </div>
          <div className="min-w-0 max-w-full overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
              <Button
                variant="secondary"
                size="compact"
                className="shrink-0 whitespace-nowrap"
                leftIcon={
                  <RefreshCw size={13} className={refreshing ? "animate-spin" : undefined} />
                }
                onClick={handleRefresh}
                disabled={refreshing}
              >
                Actualiser
              </Button>
              {canWrite ? (
                <Button
                  variant="secondary"
                  size="compact"
                  className="shrink-0 whitespace-nowrap"
                  leftIcon={<Upload size={13} />}
                  onClick={() => setImportOpen(true)}
                >
                  Importer depuis Excel
                </Button>
              ) : null}
              <Button
                variant="secondary"
                size="compact"
                className="shrink-0 whitespace-nowrap"
                leftIcon={<FileSpreadsheet size={13} />}
                onClick={handleExportExcel}
                loading={exporting}
              >
                Exporter Excel
              </Button>
              {canWrite ? (
                <Button
                  size="compact"
                  className="shrink-0 whitespace-nowrap"
                  leftIcon={<Plus size={14} />}
                  onClick={() => setFormOpen(true)}
                >
                  Nouvelle réparation
                </Button>
              ) : null}
            </div>
          </div>
        </div>

        {!alertDismissed && activeRows.length > 0 ? (
          <div className="flex flex-col gap-2 rounded-xl border border-brand-400/35 bg-brand-500/10 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-2.5">
              <BellRing size={14} className="mt-0.5 shrink-0 text-brand-300" />
              <p className="text-[11px] leading-snug">
                <span className="font-semibold text-ink-900">
                  {formatNumber(activeRows.length)} Matériels non réparés en attente
                </span>
                <span className="text-ink-400">
                  {alertDetail ? ` (${alertDetail})` : " — aucun retard signalé"}
                </span>
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 self-end sm:self-auto">
              <button
                type="button"
                onClick={showPending}
                className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-ink-200 bg-surface/70 px-2.5 text-[10.5px] font-semibold text-ink-700 transition hover:border-brand-400/50 hover:text-brand-300"
              >
                Voir les dossiers en attente
                <ArrowRight size={12} />
              </button>
              <button
                type="button"
                onClick={() => setAlertDismissed(true)}
                aria-label="Masquer le bandeau d'alerte"
                className="rounded-lg p-1.5 text-ink-400 transition hover:bg-white/10 hover:text-ink-200"
              >
                <X size={13} />
              </button>
            </div>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <KpiCard
            label="Stock total disponible"
            value={formatNumber(stats.global.total)}
            hint={`+${formatNumber(addedThisWeek)} cette semaine · ${serviceCountLabel}`}
            color="#38bdf8"
            values={stockTrend}
            onClick={() => onOpenEquipment()}
          />
          <KpiCard
            label="Réparations en cours"
            value={formatNumber(activeRows.length)}
            suffix="dossiers"
            hint="Actifs dans les ateliers"
            color="#fbbf24"
            values={activeTrend}
            onClick={() => onOpenReparations()}
          />
          <KpiCard
            label="En retard (+7 jours)"
            value={formatNumber(lateRows.length)}
            suffix="dossiers"
            hint="Urgent / À traiter en priorité"
            color="#E05A47"
            values={lateTrend}
            onClick={() => {
              selectTab("retard");
              scrollToTable();
            }}
            active={tab === "retard" && !statusFilter}
          />
          <KpiCard
            label="Terminés (Mois en cours)"
            value={formatNumber(doneThisMonth)}
            suffix="réparations"
            hint={`Taux de réussite ${Math.round(stats.reparations.tauxReparation)}%`}
            color="#22C55E"
            values={doneTrend}
            onClick={() => {
              selectTab("termines");
              scrollToTable();
            }}
            active={tab === "termines" && !statusFilter}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {serviceCards.map((card) => {
            const Icon = card.meta.icon;
            const selected = serviceFilter === String(card.service.serviceId);
            return (
              <button
                key={card.service.serviceId}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setServiceFilter((current) =>
                    current === String(card.service.serviceId)
                      ? ""
                      : String(card.service.serviceId),
                  );
                  setTab("all");
                  setStatusFilter("");
                  setPage(1);
                }}
                className={cx(
                  "card flex items-center gap-3 rounded-xl p-3 text-left transition hover:-translate-y-0.5 hover:border-ink-200 hover:shadow-float",
                  selected && "border-brand-400/50",
                )}
              >
                <span
                  className={cx(
                    "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border",
                    card.meta.soft,
                    card.meta.text,
                    card.meta.border,
                  )}
                >
                  <Icon size={17} />
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-[11.5px] font-semibold text-ink-900">
                    {card.service.nom}
                  </span>
                  <span className="mt-0.5 block truncate text-[9.5px] text-ink-400">
                    {formatNumber(card.service.total)} en stock ·{" "}
                    {formatNumber(card.active)} en cours
                    {card.late > 0 ? ` · ${formatNumber(card.late)} retard` : ""}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="card rounded-xl p-2.5">
          <div className="flex flex-col gap-2.5 xl:flex-row xl:items-end">
            <div className="relative min-w-0 flex-1">
              <Search
                size={14}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
              />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Recherche par équipement, N° série, unité..."
                aria-label="Rechercher dans les dossiers"
                className="h-8 w-full rounded-lg border border-ink-100 bg-surface-2 pl-9 pr-3 text-[10.5px] text-ink-800 outline-none transition placeholder:text-ink-400 focus:border-brand-500/60 focus:ring-2 focus:ring-brand-500/10"
              />
            </div>

            <div className="flex flex-wrap items-end gap-2">
              <label className="block">
                <span className="mb-0.5 block text-[9.5px] text-ink-400">Atelier</span>
                <select
                  value={serviceFilter}
                  onChange={(event) => setServiceFilter(event.target.value)}
                  className="h-8 max-w-[160px] rounded-lg border border-ink-100 bg-surface-2 px-2 text-[10.5px] text-ink-700 outline-none transition focus:border-brand-500/60 focus:ring-2 focus:ring-brand-500/10"
                >
                  <option value="">Tous les ateliers</option>
                  {stats.services.map((service) => (
                    <option key={service.serviceId} value={service.serviceId}>
                      {service.nom}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-0.5 block text-[9.5px] text-ink-400">Statut</span>
                <select
                  value={statusFilter}
                  onChange={(event) => {
                    setStatusFilter(event.target.value);
                    if (event.target.value) setTab("all");
                  }}
                  className="h-8 max-w-[170px] rounded-lg border border-ink-100 bg-surface-2 px-2 text-[10.5px] text-ink-700 outline-none transition focus:border-brand-500/60 focus:ring-2 focus:ring-brand-500/10"
                >
                  <option value="">Tous les statuts</option>
                  {STATUS_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="mb-0.5 block text-[9.5px] text-ink-400">Priorité</span>
                <select
                  value={priorityFilter}
                  onChange={(event) => setPriorityFilter(event.target.value)}
                  className="h-8 rounded-lg border border-ink-100 bg-surface-2 px-2 text-[10.5px] text-ink-700 outline-none transition focus:border-brand-500/60 focus:ring-2 focus:ring-brand-500/10"
                >
                  <option value="">Toutes</option>
                  <option value="URGENT">URGENT</option>
                  <option value="HAUTE">HAUTE</option>
                  <option value="NORMALE">NORMALE</option>
                </select>
              </label>

              <label className="block">
                <span className="mb-0.5 block text-[9.5px] text-ink-400">Date perception</span>
                <select
                  value={dateFilter}
                  onChange={(event) => setDateFilter(event.target.value)}
                  className="h-8 rounded-lg border border-ink-100 bg-surface-2 px-2 text-[10.5px] text-ink-700 outline-none transition focus:border-brand-500/60 focus:ring-2 focus:ring-brand-500/10"
                >
                  <option value="all">Toutes les dates</option>
                  <option value="today">Aujourd'hui</option>
                  <option value="7d">7 derniers jours</option>
                  <option value="month">Ce mois-ci</option>
                  <option value="year">Cette année</option>
                </select>
              </label>

              <span className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-emerald-400/25 bg-emerald-500/10 px-2.5 text-[9.5px] font-semibold text-emerald-300">
                <FileSpreadsheet size={12} />
                Modèle standard - 20 colonnes Excel
              </span>
            </div>
          </div>
        </div>

        <div ref={tableSectionRef} className="space-y-2">
          <h2 className="text-[12px] font-semibold text-ink-900">
            Matériels en cours de réparation et interventions
          </h2>

          <div className="flex flex-wrap items-center gap-1">
            {(Object.keys(TAB_LABELS) as TabKey[]).map((key) => {
              const active = tab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => selectTab(key)}
                  className={cx(
                    "rounded-lg border px-2.5 py-1 text-[10.5px] font-semibold transition",
                    active
                      ? "border-ink-200 bg-surface text-ink-900 shadow-sm"
                      : "border-transparent text-ink-400 hover:border-ink-100 hover:bg-white/[0.03] hover:text-ink-200",
                  )}
                >
                  {TAB_LABELS[key]}{" "}
                  <span className="font-normal text-ink-400">
                    ({formatNumber(tabCounts[key])})
                  </span>
                </button>
              );
            })}
          </div>

          <div className="card overflow-hidden rounded-xl">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-[10.5px]">
                <thead>
                  <tr className="border-b border-ink-100 bg-surface-2/60 text-[8.5px] uppercase tracking-[0.07em] text-ink-400">
                    <th className="px-2.5 py-2 font-semibold">N° ordre</th>
                    <th className="px-2.5 py-2 font-semibold">Atelier</th>
                    <th className="whitespace-normal px-2.5 py-2 font-semibold leading-tight">
                      Date
                      <br />
                      perception
                    </th>
                    <th className="px-2.5 py-2 font-semibold">Désignation</th>
                    <th className="px-2.5 py-2 font-semibold">N° série</th>
                    <th className="px-2.5 py-2 font-semibold">Unité / provenance</th>
                    <th className="px-2.5 py-2 font-semibold">Panne signalée</th>
                    <th className="px-2.5 py-2 font-semibold">Diagnostic / statut</th>
                    <th className="px-2.5 py-2 font-semibold">Priorité</th>
                    <th className="px-2.5 py-2 font-semibold">Technicien</th>
                  </tr>
                </thead>
                <tbody>
                  {pageRows.length === 0 ? (
                    <tr>
                      <td colSpan={10}>
                        <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center">
                          <PackageOpen size={20} className="text-ink-400" />
                          <p className="text-xs font-semibold text-ink-700">
                            Aucun dossier ne correspond aux filtres.
                          </p>
                          <p className="text-[11px] text-ink-400">
                            Ajustez la recherche ou réinitialisez les filtres.
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    pageRows.map((row) => {
                      const item = row.reparation;
                      const meta = serviceMeta(item.serviceNom);
                      return (
                        <tr
                          key={item.id}
                          onClick={() =>
                            onOpenReparations({ search: String(item.numeroOrdre) })
                          }
                          className="cursor-pointer border-b border-ink-100/60 transition last:border-b-0 hover:bg-white/[0.03]"
                        >
                          <td className="whitespace-nowrap px-2.5 py-2 font-mono text-[10px] font-semibold text-ink-700">
                            {item.numeroOrdre}
                          </td>
                          <td className="px-2.5 py-2">
                            <span
                              className={cx(
                                "inline-flex max-w-[125px] items-center rounded-md border px-1.5 py-0.5 text-[9px] font-semibold",
                                meta.soft,
                                meta.text,
                                meta.border,
                              )}
                            >
                              <span className="truncate">{item.serviceNom}</span>
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 text-[10px] text-ink-300">
                            {formatTableDate(item.datePerception)}
                          </td>
                          <td className="px-2.5 py-2">
                            <span
                              className="block max-w-[165px] truncate font-semibold text-ink-800"
                              title={item.designationMateriel}
                            >
                              {item.designationMateriel}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2 font-mono text-[9.5px] text-ink-400">
                            {item.numeroSerie || "—"}
                          </td>
                          <td className="px-2.5 py-2">
                            <span
                              className="block max-w-[105px] truncate text-[10px] text-ink-400"
                              title={item.unite || undefined}
                            >
                              {item.unite || "—"}
                            </span>
                          </td>
                          <td className="px-2.5 py-2">
                            <span
                              className="block max-w-[125px] truncate text-[10px] text-ink-400"
                              title={item.panneSignalee || undefined}
                            >
                              {item.panneSignalee || "—"}
                            </span>
                          </td>
                          <td className="px-2.5 py-2">
                            <span
                              title={item.diagnosticInterne || row.statusLabel}
                              className={cx(
                                "inline-flex whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[9px] font-semibold",
                                STATUS_CLASSES[row.statusKey],
                              )}
                            >
                              {row.statusLabel}
                            </span>
                          </td>
                          <td className="px-2.5 py-2">
                            <PriorityBadge priority={row.priority} />
                          </td>
                          <td className="px-2.5 py-2">
                            <span
                              className="block max-w-[100px] truncate text-[10px] text-ink-400"
                              title={item.createdByNom ?? undefined}
                            >
                              {item.createdByNom || "—"}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="flex flex-col gap-2 border-t border-ink-100 px-3 py-2 text-[10px] text-ink-400 sm:flex-row sm:items-center sm:justify-between">
              <span>
                Affichage de {formatNumber(rangeFrom)} à {formatNumber(rangeTo)} sur{" "}
                {formatNumber(filteredRows.length)} dossiers
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  aria-label="Page précédente"
                  disabled={safePage <= 1}
                  onClick={() => setPage((value) => Math.max(1, value - 1))}
                  className="rounded-md border border-ink-100 bg-surface p-1 text-ink-400 transition hover:text-ink-200 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ChevronLeft size={12} />
                </button>
                <span className="text-[10px] text-ink-400">
                  Page {formatNumber(safePage)} sur {formatNumber(totalPages)}
                </span>
                <button
                  type="button"
                  aria-label="Page suivante"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((value) => Math.min(totalPages, value + 1))}
                  className="rounded-md border border-ink-100 bg-surface p-1 text-ink-400 transition hover:text-ink-200 disabled:cursor-not-allowed disabled:opacity-35"
                >
                  <ChevronRight size={12} />
                </button>
              </div>
              <span className="inline-flex items-center gap-1.5 text-[9.5px] text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Base de données synchronisée
              </span>
            </div>
          </div>
        </div>
      </div>

      <ReparationFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSaved={() => notifyDataChanged()}
        reparation={null}
        services={repairServices}
        defaultServiceId={defaultServiceId}
        canChooseService={isGlobal}
      />

      <ReparationImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={notifyDataChanged}
        services={repairServices}
        isGlobal={isGlobal}
        userServiceId={user?.serviceId ?? null}
        userServiceNom={user?.serviceNom ?? null}
      />
    </>
  );
}

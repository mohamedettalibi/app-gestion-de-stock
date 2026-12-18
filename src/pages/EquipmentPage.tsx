import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Boxes,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Download,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FilterX,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  Wrench,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, ApiError, isDesktopRuntime } from "../lib/api";
import { formatDate, formatNumber, shortServiceName, cx } from "../lib/format";
import {
  atelierBadgeClasses,
  buildEquipementTrend,
  EQUIPEMENT_ETAT_CLASSES,
  equipementCategorie,
  equipementEmplacement,
  equipementEtatLabel,
} from "../lib/equipement";
import type {
  Equipement,
  EquipementFilters,
  EquipmentPreset,
} from "../types";
import { ETATS, roleCanWrite, roleHasGlobalScope } from "../types";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  LoadingState,
  PageHeader,
  Select,
} from "../components/ui";
import { useToast } from "../components/ToastProvider";
import { EquipementFormModal } from "../components/EquipementFormModal";
import { InterventionModal } from "../components/InterventionModal";
import { EquipementDetailModal } from "../components/EquipementDetailModal";
import { EquipementImportModal } from "../components/EquipementImportModal";

function Sparkline({ values, color }: { values: number[]; color: string }) {
  const gradientId = `spark-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const width = 78;
  const height = 32;
  const padX = 4;
  const padY = 4;
  const safe =
    values.length >= 2
      ? values
      : values.length === 1
        ? [values[0], values[0]]
        : [0, 0];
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
          <stop offset="0%" stopColor={color} stopOpacity="0.32" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function KpiCard({
  label,
  value,
  hint,
  valueColor,
  lineColor,
  values,
}: {
  label: string;
  value: string;
  hint: string;
  valueColor: string;
  lineColor: string;
  values: number[];
}) {
  return (
    <div className="card min-w-0 rounded-xl p-3.5">
      <p title={label} className="truncate text-[10.5px] font-medium text-ink-400">
        {label}
      </p>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p
            className="text-[23px] font-bold leading-none tracking-tight"
            style={{ color: valueColor }}
          >
            {value}
          </p>
          <p title={hint} className="mt-2 truncate text-[9.5px] text-ink-400">
            {hint}
          </p>
        </div>
        <Sparkline values={values} color={lineColor} />
      </div>
    </div>
  );
}

function AtelierBadge({ nom }: { nom: string }) {
  return (
    <span
      title={nom}
      className={cx(
        "inline-flex max-w-[130px] items-center truncate whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[9.5px] font-medium",
        atelierBadgeClasses(nom),
      )}
    >
      {nom}
    </span>
  );
}

function EtatPill({ etat }: { etat: string }) {
  return (
    <span
      title={etat}
      className={cx(
        "inline-flex items-center whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[9.5px] font-semibold",
        EQUIPEMENT_ETAT_CLASSES[etat] ?? "border-white/10 bg-white/[0.06] text-ink-400",
      )}
    >
      {equipementEtatLabel(etat)}
    </span>
  );
}

function buildPageItems(current: number, count: number): Array<number | "ellipsis"> {
  if (count <= 7) return Array.from({ length: count }, (_, index) => index + 1);
  const candidates = new Set<number>([1, count, current - 1, current, current + 1]);
  const sorted = [...candidates]
    .filter((page) => page >= 1 && page <= count)
    .sort((a, b) => a - b);
  const items: Array<number | "ellipsis"> = [];
  let previous = 0;
  for (const page of sorted) {
    if (page - previous > 1) items.push("ellipsis");
    items.push(page);
    previous = page;
  }
  return items;
}

function InventairePagination({
  page,
  pages,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: {
  page: number;
  pages: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}) {
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  const items = buildPageItems(page, pages);

  return (
    <div className="flex flex-col gap-3 border-t border-ink-100 px-4 py-3 text-[10.5px] text-ink-400 lg:grid lg:grid-cols-[1fr_auto_1fr] lg:items-center">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="whitespace-nowrap">
          Affichage de{" "}
          <strong className="font-semibold text-ink-700">{formatNumber(from)}</strong> à{" "}
          <strong className="font-semibold text-ink-700">{formatNumber(to)}</strong> sur{" "}
          <strong className="font-semibold text-ink-700">{formatNumber(total)}</strong>{" "}
          matériel(s) · Page {page} sur {pages}
        </span>
        <label className="inline-flex items-center gap-1.5">
          <span>Lignes</span>
          <select
            value={pageSize}
            onChange={(event) => onPageSizeChange(Number(event.target.value))}
            aria-label="Nombre de lignes par page"
            className="rounded-md border border-ink-200 bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-600 outline-none focus:border-brand-400"
          >
            {[10, 25, 50].map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="flex items-center justify-center gap-1">
        <button
          type="button"
          onClick={() => onPageChange(page - 1)}
          disabled={page <= 1}
          aria-label="Page précédente"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-ink-200 bg-surface text-ink-500 transition hover:border-ink-300 hover:text-ink-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronLeft size={14} />
        </button>
        {items.map((item, index) =>
          item === "ellipsis" ? (
            <span key={`ellipsis-${index}`} className="px-1 text-ink-400">
              …
            </span>
          ) : (
            <button
              key={item}
              type="button"
              onClick={() => onPageChange(item)}
              aria-label={`Page ${item}`}
              aria-current={item === page ? "page" : undefined}
              className={cx(
                "flex h-7 min-w-[28px] items-center justify-center rounded-lg px-2 text-[10.5px] font-semibold transition",
                item === page
                  ? "border border-white/15 bg-white/10 text-white"
                  : "text-ink-500 hover:bg-white/5 hover:text-ink-200",
              )}
            >
              {item}
            </button>
          ),
        )}
        <button
          type="button"
          onClick={() => onPageChange(page + 1)}
          disabled={page >= pages}
          aria-label="Page suivante"
          className="flex h-7 w-7 items-center justify-center rounded-lg border border-ink-200 bg-surface text-ink-500 transition hover:border-ink-300 hover:text-ink-800 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <ChevronRight size={14} />
        </button>
      </div>

      <div className="flex items-center gap-1.5 whitespace-nowrap lg:justify-end">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
        Base de données synchronisée · Format Excel officiel
      </div>
    </div>
  );
}

export function EquipmentPage({ preset }: { preset?: EquipmentPreset }) {
  const { user, services } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === "ADMIN";
  const isGlobal = roleHasGlobalScope(user?.role);
  const canWrite = roleCanWrite(user?.role);
  const canDelete = isAdmin;
  const canManage = isGlobal && canWrite;
  const stockServices = useMemo(
    () => services.filter((service) => service.gestionStock),
    [services],
  );

  const [searchInput, setSearchInput] = useState(preset?.search ?? "");
  const [search, setSearch] = useState(preset?.search ?? "");
  const [etat, setEtat] = useState(preset?.etat ?? "");
  const [category, setCategory] = useState("");
  const [serviceId, setServiceId] = useState<string>(
    preset?.serviceId ? String(preset.serviceId) : "",
  );
  const [dateFrom, setDateFrom] = useState(preset?.dateFrom ?? "");
  const [dateTo, setDateTo] = useState(preset?.dateTo ?? "");
  const [datePanelOpen, setDatePanelOpen] = useState(
    Boolean(preset?.dateFrom || preset?.dateTo),
  );

  const [equipements, setEquipements] = useState<Equipement[]>([]);
  const [allEquipements, setAllEquipements] = useState<Equipement[]>([]);
  const [statsLoading, setStatsLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [formOpen, setFormOpen] = useState(false);
  const [formEquipment, setFormEquipment] = useState<Equipement | null>(null);
  const [interventionEquipment, setInterventionEquipment] = useState<Equipement | null>(null);
  const [detailEquipment, setDetailEquipment] = useState<Equipement | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Equipement | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [lastExport, setLastExport] = useState<{
    path: string;
    count: number;
    format: string;
  } | null>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [search, etat, category, serviceId, dateFrom, dateTo]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!exportMenuRef.current?.contains(event.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExportMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [exportMenuOpen]);

  const filters: EquipementFilters = useMemo(
    () => ({
      search: search || undefined,
      etat: etat || undefined,
      serviceId: isGlobal && serviceId ? Number(serviceId) : null,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
    }),
    [search, etat, serviceId, isGlobal, dateFrom, dateTo],
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .listEquipements(filters)
      .then((data) => {
        if (active) setEquipements(data);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : "Chargement impossible.");
          setEquipements([]);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters, reloadKey]);

  // Données non filtrées pour les KPI, tendances et catégories dérivées.
  useEffect(() => {
    let active = true;
    setStatsLoading(true);
    api
      .listEquipements({})
      .then((data) => {
        if (active) setAllEquipements(data);
      })
      .catch(() => {
        if (active) setAllEquipements([]);
      })
      .finally(() => {
        if (active) setStatsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const refresh = () => setReloadKey((value) => value + 1);

  const categories = useMemo(
    () =>
      Array.from(new Set(allEquipements.map(equipementCategorie))).sort((a, b) =>
        a.localeCompare(b, "fr"),
      ),
    [allEquipements],
  );

  const filteredByCategory = useMemo(
    () =>
      category
        ? equipements.filter((equipment) => equipementCategorie(equipment) === category)
        : equipements,
    [equipements, category],
  );

  const pages = Math.max(1, Math.ceil(filteredByCategory.length / pageSize));
  const safePage = Math.min(page, pages);
  const paged = filteredByCategory.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize,
  );

  const hasFilters = Boolean(
    search || etat || category || serviceId || dateFrom || dateTo,
  );
  const hasActiveDates = Boolean(dateFrom || dateTo);

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
    setEtat("");
    setCategory("");
    setServiceId("");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  };

  const kpi = useMemo(() => {
    const total = allEquipements.length;
    const disponible = allEquipements.filter(
      (item) => item.etatMateriel === "Fonctionnel",
    ).length;
    const enReparation = allEquipements.filter(
      (item) => item.etatMateriel === "En réparation",
    ).length;
    const horsService = allEquipements.filter((item) =>
      ["En panne", "En attente", "Réformé"].includes(item.etatMateriel),
    ).length;
    const now = new Date();
    const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    const addedThisMonth = allEquipements.filter((item) =>
      item.dateEntree?.startsWith(monthKey),
    ).length;
    const pct = total > 0 ? (disponible / total) * 100 : 0;

    return {
      total,
      disponible,
      enReparation,
      horsService,
      addedThisMonth,
      pctLabel: pct.toLocaleString("fr-FR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
      totalTrend: buildEquipementTrend(allEquipements, () => true),
      disponibleTrend: buildEquipementTrend(
        allEquipements,
        (item) => item.etatMateriel === "Fonctionnel",
      ),
      reparationTrend: buildEquipementTrend(
        allEquipements,
        (item) => item.etatMateriel === "En réparation",
      ),
      horsServiceTrend: buildEquipementTrend(allEquipements, (item) =>
        ["En panne", "En attente", "Réformé"].includes(item.etatMateriel),
      ),
    };
  }, [allEquipements]);

  const kpiReady = !statsLoading || allEquipements.length > 0;

  const openCreate = () => {
    setFormEquipment(null);
    setFormOpen(true);
  };

  const openEdit = (equipment: Equipement) => {
    setDetailEquipment(null);
    setFormEquipment(equipment);
    setFormOpen(true);
  };

  const handleSaved = () => {
    setFormOpen(false);
    refresh();
  };

  const handleInterventionSaved = (updated: Equipement) => {
    setEquipements((current) =>
      current.map((item) => (item.id === updated.id ? updated : item)),
    );
    refresh();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteEquipement(deleteTarget.id);
      toast.success(`Le matériel « ${deleteTarget.nomMateriel} » a été supprimé.`);
      setDeleteTarget(null);
      setDetailEquipment(null);
      refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Suppression impossible.");
    } finally {
      setDeleting(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    setLastExport(null);
    try {
      const result = await api.exportEquipementsCsv(filters);
      setLastExport({ ...result, format: "CSV" });
      toast.success(
        `${result.count} ligne(s) exportée(s) ${
          isDesktopRuntime
            ? "dans le dossier Téléchargements"
            : "dans les téléchargements du navigateur"
        }.`,
        "Export CSV prêt",
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Export impossible.");
    } finally {
      setExporting(false);
    }
  };

  const handleExportExcel = async () => {
    setExportingExcel(true);
    setLastExport(null);
    try {
      const result = await api.exportEquipementsExcel(filters);
      setLastExport({ ...result, format: "Excel" });
      toast.success(
        `${result.count} ligne(s) exportée(s) ${
          isDesktopRuntime
            ? "dans le dossier Téléchargements"
            : "dans les téléchargements du navigateur"
        }.`,
        "Export Excel prêt",
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Export impossible.");
    } finally {
      setExportingExcel(false);
    }
  };

  if (!user) return null;

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        title="Gestion du matériel"
        subtitle="Inventaire et suivi du stock — Radar, Radio et Informatique (Format Officiel)"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw size={15} />}
              onClick={refresh}
              disabled={loading}
            >
              Actualiser
            </Button>
            {canWrite ? (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Upload size={15} />}
                onClick={() => setImportOpen(true)}
              >
                Importer Excel
              </Button>
            ) : null}
            <div ref={exportMenuRef} className="relative">
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<Download size={15} />}
                rightIcon={
                  <ChevronDown
                    size={13}
                    className={cx("transition", exportMenuOpen && "rotate-180")}
                  />
                }
                loading={exporting || exportingExcel}
                onClick={() => setExportMenuOpen((open) => !open)}
                aria-haspopup="menu"
                aria-expanded={exportMenuOpen}
              >
                Exporter
              </Button>
              {exportMenuOpen ? (
                <div
                  role="menu"
                  className="absolute right-0 z-30 mt-1.5 w-60 overflow-hidden rounded-xl border border-ink-200 bg-surface p-1.5 shadow-float"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setExportMenuOpen(false);
                      handleExportExcel();
                    }}
                    className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-white/[0.05]"
                  >
                    <FileSpreadsheet size={15} className="mt-0.5 shrink-0 text-emerald-400" />
                    <span>
                      <span className="block text-[11.5px] font-semibold text-ink-800">
                        Excel (.xlsx)
                      </span>
                      <span className="mt-0.5 block text-[10px] text-ink-400">
                        Export complet de l'inventaire
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setExportMenuOpen(false);
                      handleExport();
                    }}
                    className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-white/[0.05]"
                  >
                    <FileText size={15} className="mt-0.5 shrink-0 text-sky-400" />
                    <span>
                      <span className="block text-[11.5px] font-semibold text-ink-800">
                        CSV (.csv)
                      </span>
                      <span className="mt-0.5 block text-[10px] text-ink-400">
                        Séparateur point-virgule
                      </span>
                    </span>
                  </button>
                </div>
              ) : null}
            </div>
            {canWrite ? (
              <Button
                size="sm"
                leftIcon={<Plus size={16} />}
                onClick={openCreate}
              >
                Ajouter matériel
              </Button>
            ) : null}
          </>
        }
      />

      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Total matériels"
          value={kpiReady ? formatNumber(kpi.total) : "—"}
          hint={`Répertoriés · +${formatNumber(kpi.addedThisMonth)} ce mois`}
          valueColor="#F3F5F8"
          lineColor="#94A3B8"
          values={kpi.totalTrend}
        />
        <KpiCard
          label="Disponible"
          value={kpiReady ? formatNumber(kpi.disponible) : "—"}
          hint={`Prêt à l'emploi · ${kpi.pctLabel}%`}
          valueColor="#22C55E"
          lineColor="#22C55E"
          values={kpi.disponibleTrend}
        />
        <KpiCard
          label="En réparation"
          value={kpiReady ? formatNumber(kpi.enReparation) : "—"}
          hint="En atelier ou diagnostic"
          valueColor="#F59E0B"
          lineColor="#F59E0B"
          values={kpi.reparationTrend}
        />
        <KpiCard
          label="Hors service / Réformé"
          value={kpiReady ? formatNumber(kpi.horsService) : "—"}
          hint="Inapte · Attente réforme"
          valueColor="#F87171"
          lineColor="#F87171"
          values={kpi.horsServiceTrend}
        />
      </div>

      <div className="card min-w-0 rounded-xl p-3">
        <div className="flex min-w-0 flex-wrap items-end gap-2">
          <div className="min-w-[160px] flex-1">
            <span className="mb-1 block text-[10.5px] font-medium text-ink-400">
              Recherche
            </span>
            <Input
              placeholder="Désignation, réf., n° série…"
              value={searchInput}
              maxLength={200}
              onChange={(event) => setSearchInput(event.target.value)}
              leadingIcon={<Search size={14} />}
              className="h-9 py-2 text-[11.5px]"
              trailing={
                searchInput ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput("");
                      setSearch("");
                    }}
                    className="rounded-md p-1 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
                    aria-label="Effacer la recherche"
                  >
                    <X size={13} />
                  </button>
                ) : undefined
              }
            />
          </div>

          <div className="w-[150px] shrink-0">
            <span className="mb-1 block text-[10.5px] font-medium text-ink-400">
              Atelier
            </span>
            {isGlobal ? (
              <Select
                value={serviceId}
                onChange={(event) => setServiceId(event.target.value)}
                className="h-9 py-2 text-[11.5px]"
              >
                <option value="">Tous les ateliers</option>
                {stockServices.map((service) => (
                  <option key={service.id} value={service.id}>
                    {shortServiceName(service.nom)}
                  </option>
                ))}
              </Select>
            ) : (
              <div
                title={user.serviceNom ?? ""}
                className="flex h-9 w-full min-w-0 items-center rounded-xl border border-ink-200 bg-ink-50 px-3 text-[11.5px] font-medium text-ink-600"
              >
                <span className="truncate">
                  {user.serviceNom ? shortServiceName(user.serviceNom) : "Mon atelier"}
                </span>
              </div>
            )}
          </div>

          <div className="w-[172px] shrink-0">
            <span className="mb-1 block text-[10.5px] font-medium text-ink-400">
              Catégorie
            </span>
            <Select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              className="h-9 py-2 text-[11.5px]"
            >
              <option value="">Toutes les catégories</option>
              {categories.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </Select>
          </div>

          <div className="w-[132px] shrink-0">
            <span className="mb-1 block text-[10.5px] font-medium text-ink-400">
              État
            </span>
            <Select
              value={etat}
              onChange={(event) => setEtat(event.target.value)}
              className="h-9 py-2 text-[11.5px]"
            >
              <option value="">Tous les états</option>
              {ETATS.map((option) => (
                <option key={option} value={option}>
                  {equipementEtatLabel(option)}
                </option>
              ))}
            </Select>
          </div>

          <Button
            variant="secondary"
            size="icon"
            onClick={() => setDatePanelOpen((open) => !open)}
            aria-expanded={datePanelOpen}
            aria-label="Filtrer par période d'entrée"
            title="Filtrer par période d'entrée"
            className={cx(
              "shrink-0",
              (datePanelOpen || hasActiveDates) &&
                "border-brand-400/40 text-brand-300",
            )}
          >
            <CalendarDays size={15} />
          </Button>

          <Button
            variant="secondary"
            size="sm"
            leftIcon={<FilterX size={14} />}
            onClick={resetFilters}
            disabled={!hasFilters}
            className="shrink-0 whitespace-nowrap text-[11px]"
          >
            Réinitialiser
          </Button>

          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exportingExcel}
            title="Exporter l'inventaire au format Excel officiel"
            className="ml-auto inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-ink-200 bg-surface px-2.5 text-[10px] font-medium text-ink-500 transition hover:border-brand-400/40 hover:bg-white/[0.04] hover:text-ink-900 disabled:cursor-not-allowed disabled:opacity-60"
          >
            <FileSpreadsheet size={13} className="text-emerald-400" />
            Modèle standard - 20 colonnes Excel
          </button>
        </div>

        {datePanelOpen ? (
          <div className="mt-3 flex flex-wrap items-end gap-3 border-t border-ink-100 pt-3">
            <div className="w-[160px]">
              <span className="mb-1 block text-[10.5px] font-medium text-ink-400">
                Entrée du
              </span>
              <Input
                type="date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(event) => setDateFrom(event.target.value)}
                className="h-9 py-2 text-[11.5px]"
              />
            </div>
            <div className="w-[160px]">
              <span className="mb-1 block text-[10.5px] font-medium text-ink-400">
                Entrée au
              </span>
              <Input
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(event) => setDateTo(event.target.value)}
                className="h-9 py-2 text-[11.5px]"
              />
            </div>
            {hasActiveDates ? (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<X size={14} />}
                onClick={() => {
                  setDateFrom("");
                  setDateTo("");
                }}
                className="text-[11px]"
              >
                Effacer la période
              </Button>
            ) : null}
            <span className="pb-2 text-[10px] text-ink-400">
              Filtre appliqué sur la date d'entrée, bornes incluses.
            </span>
          </div>
        ) : null}
      </div>

      {lastExport ? (
        <div className="flex flex-col gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <FileCheck2 size={16} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">
                Export {lastExport.format} terminé ({formatNumber(lastExport.count)} ligne(s))
              </p>
              <p className="mt-0.5 break-all text-[11px] text-emerald-700/80">
                {lastExport.path}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLastExport(null)}
            className="self-start rounded-lg p-1 text-emerald-500 hover:bg-emerald-100 sm:self-auto"
            aria-label="Masquer le chemin d'export"
          >
            <X size={14} />
          </button>
        </div>
      ) : null}

      <div className="min-w-0 space-y-2.5">
        <h2 className="text-[13px] font-bold tracking-tight text-ink-950">
          Inventaire général des équipements
        </h2>

        <div className="card min-w-0 overflow-hidden rounded-xl">
          {loading && equipements.length === 0 ? (
            <LoadingState label="Chargement du matériel…" />
          ) : error ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
                <CircleAlert size={22} />
              </div>
              <h3 className="mt-4 text-sm font-bold text-ink-900">
                Impossible de charger le matériel
              </h3>
              <p className="mt-1 max-w-md text-sm text-ink-500">{error}</p>
              <Button className="mt-5" variant="secondary" onClick={refresh}>
                Réessayer
              </Button>
            </div>
          ) : filteredByCategory.length === 0 ? (
            <EmptyState
              icon={Boxes}
              title={hasFilters ? "Aucun résultat" : "Aucun matériel enregistré"}
              description={
                hasFilters
                  ? "Aucun équipement ne correspond à vos critères. Essayez d'élargir la recherche."
                  : !canWrite
                    ? "Aucun matériel n'est enregistré dans les ateliers."
                    : isGlobal
                      ? "Ajoutez le premier équipement du parc pour commencer le suivi."
                      : "Ajoutez le premier matériel de votre atelier pour commencer le suivi."
              }
              action={
                hasFilters ? (
                  <Button variant="secondary" size="sm" onClick={resetFilters}>
                    Réinitialiser les filtres
                  </Button>
                ) : canWrite ? (
                  <Button size="sm" leftIcon={<Plus size={15} />} onClick={openCreate}>
                    Ajouter un matériel
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[900px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-ink-100 bg-ink-50/50 text-[9px] uppercase tracking-[0.06em] text-ink-400">
                      <th className="px-2 py-3 font-semibold">Code / Réf.</th>
                      <th className="px-2 py-3 font-semibold">Désignation</th>
                      <th className="px-2 py-3 font-semibold">Catégorie</th>
                      <th className="px-2 py-3 font-semibold">Atelier</th>
                      <th className="px-2 py-3 font-semibold">N° série</th>
                      <th className="px-2 py-3 text-center font-semibold">Quantité</th>
                      <th className="px-2 py-3 font-semibold">État</th>
                      <th className="px-2 py-3 font-semibold">Emplacement</th>
                      <th className="px-2 py-3 text-right font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.04]">
                    {paged.map((equipment) => {
                      const detailTitle = [
                        `Entrée ${formatDate(equipment.dateEntree)}`,
                        equipment.dateSortie
                          ? `Sortie ${formatDate(equipment.dateSortie)}`
                          : "Toujours présent",
                        equipment.observation
                          ? `Observation : ${equipment.observation}`
                          : "",
                      ]
                        .filter(Boolean)
                        .join(" · ");

                      return (
                        <tr
                          key={equipment.id}
                          className="group transition hover:bg-white/[0.025]"
                        >
                          <td className="px-2 py-3 align-middle">
                            <button
                              type="button"
                              onClick={() => setDetailEquipment(equipment)}
                              title="Voir la fiche"
                              className="block max-w-[130px] text-left"
                            >
                              <span className="block truncate font-mono text-[10.5px] font-semibold text-ink-800 group-hover:text-brand-300">
                                {equipment.reference || "—"}
                              </span>
                              <span className="mt-0.5 block truncate font-mono text-[9px] text-ink-400">
                                {equipment.numeroReparation}
                              </span>
                            </button>
                          </td>
                          <td className="px-2 py-3 align-middle">
                            <button
                              type="button"
                              onClick={() => setDetailEquipment(equipment)}
                              title={equipment.nomMateriel}
                              className="block max-w-[200px] text-left"
                            >
                              <span className="block truncate text-[11px] font-semibold text-ink-800 group-hover:text-brand-300">
                                {equipment.nomMateriel}
                              </span>
                              <span className="mt-0.5 block truncate text-[9px] text-ink-400">
                                {[equipment.marque, equipment.modele]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </span>
                            </button>
                          </td>
                          <td className="px-2 py-3 align-middle text-[10.5px] text-ink-500">
                            <span className="block max-w-[110px] truncate">
                              {equipementCategorie(equipment)}
                            </span>
                          </td>
                          <td className="px-2 py-3 align-middle">
                            <AtelierBadge nom={equipment.serviceNom} />
                          </td>
                          <td className="px-2 py-3 align-middle">
                            <span
                              title={equipment.numeroSerie}
                              className="block max-w-[120px] truncate font-mono text-[10px] text-ink-500"
                            >
                              {equipment.numeroSerie}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-2 py-3 text-center align-middle">
                            <span className="text-[11px] font-semibold text-ink-800">
                              {formatNumber(equipment.quantite)}
                            </span>
                            <span className="ml-1 text-[9px] text-ink-400">
                              {equipment.unite}
                            </span>
                          </td>
                          <td className="px-2 py-3 align-middle">
                            <EtatPill etat={equipment.etatMateriel} />
                          </td>
                          <td className="px-2 py-3 align-middle">
                            <div className="max-w-[150px]" title={detailTitle}>
                              <p className="truncate text-[10.5px] text-ink-600">
                                {equipementEmplacement(equipment)}
                              </p>
                              <p className="mt-0.5 truncate text-[9px] text-ink-400">
                                Resp. {equipment.technicienResponsable || "—"}
                              </p>
                            </div>
                          </td>
                          <td className="px-2 py-3 align-middle">
                            <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                              {canManage ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEdit(equipment)}
                                    className="text-[10.5px] font-medium text-sky-300 transition hover:text-sky-200"
                                  >
                                    Modifier
                                  </button>
                                  <span className="text-ink-300">·</span>
                                </>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => setDetailEquipment(equipment)}
                                className="text-[10.5px] font-medium text-sky-300 transition hover:text-sky-200"
                              >
                                Voir
                              </button>
                              {!isGlobal && canWrite ? (
                                <button
                                  type="button"
                                  title="Mettre à jour l'intervention"
                                  aria-label="Mettre à jour l'intervention"
                                  onClick={() => setInterventionEquipment(equipment)}
                                  className="rounded-md p-0.5 text-ink-400 transition hover:bg-amber-500/10 hover:text-amber-300"
                                >
                                  <Wrench size={12} />
                                </button>
                              ) : null}
                              {canDelete ? (
                                <button
                                  type="button"
                                  title="Supprimer"
                                  aria-label="Supprimer"
                                  onClick={() => setDeleteTarget(equipment)}
                                  className="rounded-md p-1 text-ink-400 transition hover:bg-rose-500/10 hover:text-rose-300"
                                >
                                  <Trash2 size={12} />
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <InventairePagination
                page={safePage}
                pages={pages}
                pageSize={pageSize}
                total={filteredByCategory.length}
                onPageChange={setPage}
                onPageSizeChange={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
              />
            </>
          )}
        </div>
      </div>

      <EquipementFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSaved={handleSaved}
        equipment={formEquipment}
        services={stockServices}
        defaultServiceId={
          isGlobal
            ? serviceId
              ? Number(serviceId)
              : null
            : user.serviceId
        }
        canChooseService={isGlobal}
      />

      <EquipementImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={refresh}
        services={stockServices}
        existing={allEquipements}
        isGlobal={isGlobal}
        userServiceId={user.serviceId}
        userServiceNom={user.serviceNom}
      />

      <InterventionModal
        open={Boolean(interventionEquipment)}
        onClose={() => setInterventionEquipment(null)}
        onSaved={handleInterventionSaved}
        equipment={interventionEquipment}
      />

      <EquipementDetailModal
        open={Boolean(detailEquipment)}
        onClose={() => setDetailEquipment(null)}
        equipment={detailEquipment}
        canEdit={canManage}
        canDelete={canDelete}
        readOnly={!canWrite}
        onEdit={openEdit}
        onRequestDelete={(equipment) => {
          setDetailEquipment(null);
          setDeleteTarget(equipment);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Supprimer ce matériel ?"
        message={
          <>
            Vous êtes sur le point de supprimer définitivement{" "}
            <strong className="font-semibold text-ink-800">
              « {deleteTarget?.nomMateriel} »
            </strong>{" "}
            (n° {deleteTarget?.numeroReparation}). Cette action est irréversible et sera
            enregistrée dans le journal d'audit.
          </>
        }
        confirmLabel="Supprimer définitivement"
      />
    </div>
  );
}

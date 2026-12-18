import { useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  CircleAlert,
  ClipboardList,
  Download,
  FileCheck2,
  FileSpreadsheet,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Upload,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, ApiError, isDesktopRuntime } from "../lib/api";
import { cx, formatNumber, shortServiceName, todayIso } from "../lib/format";
import {
  REPARATION_WORKFLOW_ACTION_LABELS,
  REPARATION_WORKFLOW_META,
  reparationOrderCode,
  reparationWorkflow,
  reparationWorkflowActions,
  reparationWorkflowKey,
  type ReparationWorkflowAction,
} from "../lib/reparation";
import { serviceMeta } from "../lib/theme";
import type {
  Reparation,
  ReparationFilters,
  ReparationPayload,
  ReparationPreset,
} from "../types";
import {
  REPARATION_NATURES,
  REPARATION_NATURE_LABELS,
  REPARATION_SITUATIONS,
  REPARATION_SITUATION_LABELS,
  roleCanWrite,
  roleHasGlobalScope,
} from "../types";
import {
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  LoadingState,
} from "../components/ui";
import { DataPagination } from "../components/DataPagination";
import { useToast } from "../components/ToastProvider";
import { ReparationFormModal } from "../components/ReparationFormModal";
import { ReparationDetailModal } from "../components/ReparationDetailModal";
import { ReparationImportModal } from "../components/ReparationImportModal";
import {
  ReparationBonModal,
  type BonMode,
} from "../components/ReparationBonModal";

const PAGE_SIZE = 6;

function buildPayload(
  reparation: Reparation,
  overrides: Partial<ReparationPayload> = {},
): ReparationPayload {
  return {
    id: reparation.id,
    serviceId: reparation.serviceId,
    numeroOrdre: reparation.numeroOrdre,
    datePerception: reparation.datePerception,
    reference: reparation.reference,
    numeroFicheArrivee: reparation.numeroFicheArrivee,
    designationMateriel: reparation.designationMateriel,
    numeroSerie: reparation.numeroSerie,
    unite: reparation.unite,
    panneSignalee: reparation.panneSignalee,
    diagnosticInterne: reparation.diagnosticInterne,
    natureIntervention: reparation.natureIntervention,
    numeroFicheDiagnostic: reparation.numeroFicheDiagnostic,
    dateEnvoi: reparation.dateEnvoi,
    situationActuelle: reparation.situationActuelle,
    dateReversement: reparation.dateReversement,
    referenceReversement: reparation.referenceReversement,
    observation: reparation.observation,
    ...overrides,
  };
}

function AtelierBadge({ nom }: { nom: string }) {
  const meta = serviceMeta(nom);
  return (
    <span
      title={nom}
      className={cx(
        "inline-flex max-w-[130px] items-center rounded-md border px-2 py-0.5 text-[9.5px] font-semibold",
        meta.border,
        meta.soft,
        meta.text,
      )}
    >
      <span className="truncate">{nom}</span>
    </span>
  );
}

function WorkflowBadge({
  label,
  className,
}: {
  label: string;
  className: string;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[9.5px] font-semibold",
        className,
      )}
    >
      {label}
    </span>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  children,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <label
      className={cx(
        "relative flex h-9 min-w-0 items-center gap-1.5 rounded-xl border border-ink-200 bg-surface-2 px-2.5 shadow-sm transition focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/15",
        className,
      )}
    >
      <span className="shrink-0 whitespace-nowrap text-[10px] font-medium text-ink-400">
        {label}:
      </span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        className="min-w-0 flex-1 cursor-pointer appearance-none truncate bg-transparent pr-4 text-[10.5px] font-semibold text-ink-800 outline-none"
      >
        {children}
      </select>
      <ChevronDown
        size={13}
        className="pointer-events-none absolute right-2.5 shrink-0 text-ink-400"
      />
    </label>
  );
}

function FilterDate({
  label,
  value,
  onChange,
  min,
  max,
  className,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  className?: string;
}) {
  return (
    <label
      className={cx(
        "flex h-9 min-w-0 items-center gap-1.5 rounded-xl border border-ink-200 bg-surface-2 px-2.5 shadow-sm transition focus-within:border-brand-500 focus-within:ring-4 focus-within:ring-brand-500/15",
        className,
      )}
    >
      <span className="shrink-0 whitespace-nowrap text-[10px] font-medium text-ink-400">
        {label}:
      </span>
      <input
        type="date"
        value={value}
        min={min || undefined}
        max={max || undefined}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        className="h-full min-w-0 flex-1 bg-transparent text-[10.5px] font-medium text-ink-800 outline-none [color-scheme:dark]"
      />
    </label>
  );
}

function KpiCard({
  label,
  count,
  hint,
  color,
  percent,
}: {
  label: string;
  count: number;
  hint: string;
  color: string;
  percent: number;
}) {
  return (
    <div className="min-w-0 rounded-2xl border border-ink-100 bg-surface p-3.5 shadow-card">
      <p className="truncate text-[11px] font-medium text-ink-400" title={label}>
        {label}
      </p>
      <p className="mt-1.5 flex items-baseline gap-1.5">
        <span className="text-[19px] font-bold leading-none tracking-tight text-ink-950">
          {formatNumber(count)}
        </span>
        <span className="text-[11px] font-bold text-ink-700">
          {count === 1 ? "dossier" : "dossiers"}
        </span>
      </p>
      <div className="mt-3 h-[3px] w-full overflow-hidden rounded-full bg-white/[0.07]">
        <div
          className="h-full rounded-full transition-all duration-300"
          style={{ width: `${Math.min(100, Math.max(0, percent))}%`, backgroundColor: color }}
        />
      </div>
      <p className="mt-2 truncate text-[10px] text-ink-400" title={hint}>
        {hint}
      </p>
    </div>
  );
}

export function ReparationsPage({ preset }: { preset?: ReparationPreset }) {
  const { user, services } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === "ADMIN";
  const isGlobal = roleHasGlobalScope(user?.role);
  const canWrite = roleCanWrite(user?.role);
  const canDelete = isAdmin;
  const repairServices = useMemo(
    () => services.filter((service) => service.gestionReparation),
    [services],
  );

  const [searchInput, setSearchInput] = useState(preset?.search ?? "");
  const [search, setSearch] = useState(preset?.search ?? "");
  const [situation, setSituation] = useState(preset?.situation ?? "");
  const [nature, setNature] = useState(preset?.nature ?? "");
  const [serviceId, setServiceId] = useState(
    preset?.serviceId ? String(preset.serviceId) : "",
  );
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  const [reparations, setReparations] = useState<Reparation[]>([]);
  const [kpiReparations, setKpiReparations] = useState<Reparation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [formTarget, setFormTarget] = useState<Reparation | null>(null);
  const [detailTarget, setDetailTarget] = useState<Reparation | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Reparation | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [rowBusy, setRowBusy] = useState<number | null>(null);
  const [bonTarget, setBonTarget] = useState<{
    reparation: Reparation;
    mode: BonMode;
  } | null>(null);
  const [reformTarget, setReformTarget] = useState<Reparation | null>(null);
  const [lastExport, setLastExport] = useState<{
    path: string;
    count: number;
    format: "CSV" | "Excel";
  } | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [search, situation, nature, serviceId, dateFrom, dateTo]);

  const filters: ReparationFilters = useMemo(
    () => ({
      search: search || undefined,
      situation: situation || undefined,
      nature: nature || undefined,
      serviceId: isGlobal && serviceId ? Number(serviceId) : null,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
    }),
    [search, situation, nature, serviceId, isGlobal, dateFrom, dateTo],
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .listReparations(filters)
      .then((data) => {
        if (active) setReparations(data);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : "Chargement impossible.");
          setReparations([]);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [filters, reloadKey]);

  // Les cartes KPI reflètent le périmètre complet du compte, indépendamment
  // des filtres de recherche appliqués au tableau.
  useEffect(() => {
    let active = true;
    api
      .listReparations({})
      .then((data) => {
        if (active) setKpiReparations(data);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const refresh = () => {
    setReloadKey((value) => value + 1);
    window.dispatchEvent(new CustomEvent("atelierpro:data-changed"));
  };

  const pages = Math.max(1, Math.ceil(reparations.length / PAGE_SIZE));
  const safePage = Math.min(page, pages);
  const paged = reparations.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const hasFilters = Boolean(
    search || situation || nature || serviceId || dateFrom || dateTo,
  );

  const kpi = useMemo(() => {
    const total = kpiReparations.length;
    let waiting = 0;
    let diagnostic = 0;
    let repaired = 0;
    let irreparable = 0;
    for (const item of kpiReparations) {
      const key = reparationWorkflowKey(item);
      if (key === "DISPATCHED") waiting += 1;
      else if (key === "IN_PROGRESS" || key === "DIAGNOSTIC") diagnostic += 1;
      else if (key === "REPAIRED" || key === "RETURNED") repaired += 1;
      else if (key === "IRREPARABLE") irreparable += 1;
    }
    const percent = (value: number) =>
      total > 0 ? Math.round((value / total) * 100) : 0;
    return {
      total,
      waiting,
      diagnostic,
      repaired,
      irreparable,
      waitingPercent: percent(waiting),
      diagnosticPercent: percent(diagnostic),
      repairedPercent: percent(repaired),
      irreparablePercent: percent(irreparable),
    };
  }, [kpiReparations]);

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
    setSituation("");
    setNature("");
    setServiceId("");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  };

  const openCreate = () => {
    setFormTarget(null);
    setFormOpen(true);
  };

  const openEdit = (reparation: Reparation) => {
    setDetailTarget(null);
    setFormTarget(reparation);
    setFormOpen(true);
  };

  const replaceLocal = (saved: Reparation) => {
    setReparations((current) =>
      current.map((item) => (item.id === saved.id ? saved : item)),
    );
    setKpiReparations((current) =>
      current.map((item) => (item.id === saved.id ? saved : item)),
    );
  };

  const handleSaved = (saved: Reparation) => {
    setReparations((current) => {
      const exists = current.some((item) => item.id === saved.id);
      return exists
        ? current.map((item) => (item.id === saved.id ? saved : item))
        : [saved, ...current];
    });
    setDetailTarget(saved);
    refresh();
  };

  const handleSign = async (reparation: Reparation) => {
    if (rowBusy !== null) return;
    setRowBusy(reparation.id);
    try {
      const saved = await api.updateReparation(
        buildPayload(reparation, { dateEnvoi: reparation.dateEnvoi || todayIso() }),
      );
      replaceLocal(saved);
      toast.success(
        `Le dossier ${reparationOrderCode(saved)} est signé et pris en charge par l'atelier.`,
        "Signature atelier enregistrée",
      );
      refresh();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Signature impossible.",
      );
    } finally {
      setRowBusy(null);
    }
  };

  const handleReform = async () => {
    if (!reformTarget || rowBusy !== null) return;
    setRowBusy(reformTarget.id);
    try {
      const saved = await api.updateReparation(
        buildPayload(reformTarget, { situationActuelle: "REFORME" }),
      );
      replaceLocal(saved);
      toast.success(
        `Le dossier ${reparationOrderCode(saved)} est marqué comme réformé.`,
        "Réforme enregistrée",
      );
      setReformTarget(null);
      refresh();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Mise en réforme impossible.",
      );
    } finally {
      setRowBusy(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteReparation(deleteTarget.id);
      toast.success(
        `Le dossier n° ordre ${deleteTarget.numeroOrdre} (${deleteTarget.designationMateriel}) a été supprimé.`,
      );
      setDeleteTarget(null);
      setDetailTarget(null);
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
      const result = await api.exportReparationsCsv(filters);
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
      const result = await api.exportReparationsExcel(filters);
      setLastExport({ ...result, format: "Excel" });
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
      setExportingExcel(false);
    }
  };

  const runRowAction = (
    action: ReparationWorkflowAction,
    reparation: Reparation,
  ) => {
    switch (action) {
      case "signer":
        void handleSign(reparation);
        break;
      case "dossier":
      case "voir":
        setDetailTarget(reparation);
        break;
      case "bon":
        setBonTarget({ reparation, mode: "bon" });
        break;
      case "bon-sortie":
        setBonTarget({ reparation, mode: "sortie" });
        break;
      case "reforme":
        if (reparation.situationActuelle === "REFORME") {
          openEdit(reparation);
        } else {
          setReformTarget(reparation);
        }
        break;
    }
  };

  if (!user) return null;

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[300px]">
          <h1 className="text-[24px] font-bold leading-tight tracking-tight text-ink-950">
            Suivi des réparations
          </h1>
          <p className="mt-1 text-[11.5px] leading-snug text-ink-400">
            Circuit numérique Unité ➔ Magasin ➔ Ateliers ➔ Unité (Modèle officiel —
            20 colonnes Excel)
          </p>
        </div>
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:justify-end">
          <Button
            variant="secondary"
            size="compact"
            leftIcon={<RefreshCw size={14} />}
            onClick={refresh}
            loading={loading}
            className="whitespace-nowrap"
          >
            Actualiser
          </Button>
          {canWrite ? (
            <Button
              variant="secondary"
              size="compact"
              leftIcon={<Upload size={14} />}
              onClick={() => setImportOpen(true)}
              className="whitespace-nowrap"
            >
              Importer depuis Excel
            </Button>
          ) : null}
          <Button
            variant="secondary"
            size="compact"
            leftIcon={<Download size={14} />}
            onClick={handleExport}
            loading={exporting}
            className="whitespace-nowrap"
          >
            CSV
          </Button>
          <Button
            variant="secondary"
            size="compact"
            leftIcon={<FileSpreadsheet size={14} />}
            onClick={handleExportExcel}
            loading={exportingExcel}
            className="whitespace-nowrap"
          >
            Excel
          </Button>
          {canWrite ? (
            <Button
              size="compact"
              leftIcon={<Plus size={15} />}
              onClick={openCreate}
              className="whitespace-nowrap"
            >
              Nouvelle réparation
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="En attente signature"
          count={kpi.waiting}
          hint="Dispatchés • À valider par l'Atelier"
          color="#F59E0B"
          percent={kpi.waitingPercent}
        />
        <KpiCard
          label="En diagnostic / cours"
          count={kpi.diagnostic}
          hint="En cours d'intervention technique"
          color="#3B82F6"
          percent={kpi.diagnosticPercent}
        />
        <KpiCard
          label="Réparés (Prêts)"
          count={kpi.repaired}
          hint="Prêts pour restitution Magasin"
          color="#22C55E"
          percent={kpi.repairedPercent}
        />
        <KpiCard
          label="Irréparables / Réformés"
          count={kpi.irreparable}
          hint="Propositions de réforme technique"
          color="#E05A47"
          percent={kpi.irreparablePercent}
        />
      </div>

      <div className="card min-w-0 rounded-2xl p-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <div className="min-w-[190px] flex-[1.8_1_380px]">
            <Input
              placeholder="Recherche multi-critères (N° ordre, référence, désignation…)"
              aria-label="Recherche multi-critères"
              value={searchInput}
              maxLength={200}
              onChange={(event) => setSearchInput(event.target.value)}
              leadingIcon={<Search size={14} />}
              className="h-9 py-2 text-[11px]"
              trailing={
                searchInput ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchInput("");
                      setSearch("");
                    }}
                    className="rounded-md p-1 text-ink-400 hover:bg-white/[0.06] hover:text-ink-200"
                    aria-label="Effacer la recherche"
                  >
                    <X size={12} />
                  </button>
                ) : undefined
              }
            />
          </div>

          <FilterSelect
            label="Situation actuelle"
            value={situation}
            onChange={setSituation}
            className="min-w-[200px] flex-[1_1_235px]"
          >
            <option value="">Toutes les situations</option>
            {REPARATION_SITUATIONS.map((option) => (
              <option key={option} value={option}>
                {REPARATION_SITUATION_LABELS[option]}
              </option>
            ))}
          </FilterSelect>

          <FilterSelect
            label="Nature d'intervention"
            value={nature}
            onChange={setNature}
            className="min-w-[175px] flex-[1_1_205px]"
          >
            <option value="">Toutes</option>
            {REPARATION_NATURES.map((option) => (
              <option key={option} value={option}>
                {REPARATION_NATURE_LABELS[option]}
              </option>
            ))}
          </FilterSelect>

          {isGlobal ? (
            <FilterSelect
              label="Atelier"
              value={serviceId}
              onChange={setServiceId}
              className="min-w-[160px] flex-[1_1_180px]"
            >
              <option value="">Tous les ateliers</option>
              {repairServices.map((service) => (
                <option key={service.id} value={service.id}>
                  {shortServiceName(service.nom)}
                </option>
              ))}
            </FilterSelect>
          ) : (
            <div className="flex h-9 min-w-[150px] flex-[1_1_170px] items-center gap-1.5 rounded-xl border border-ink-200 bg-ink-50 px-2.5 text-[10.5px]">
              <span className="shrink-0 whitespace-nowrap text-[10px] font-medium text-ink-400">
                Atelier:
              </span>
              <span className="min-w-0 truncate font-semibold text-ink-700">
                {user.serviceNom ?? "—"}
              </span>
            </div>
          )}
        </div>

        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-2">
          <FilterDate
            label="Date perception du"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={setDateFrom}
            className="flex-[0_1_205px]"
          />
          <FilterDate
            label="Date perception au"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={setDateTo}
            className="flex-[0_1_205px]"
          />
          <Button
            variant="secondary"
            size="compact"
            leftIcon={<X size={13} />}
            onClick={resetFilters}
            disabled={!hasFilters}
            className="whitespace-nowrap"
          >
            Réinitialiser
          </Button>
          <span className="ml-auto inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/[0.07] bg-white/[0.03] px-3 text-[9.5px] font-medium text-ink-400">
            <FileSpreadsheet size={11} className="shrink-0 text-emerald-400" />
            Modèle officiel · Circuit numérique - 20 colonnes
          </span>
        </div>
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

      <div className="card min-w-0 overflow-hidden rounded-2xl">
        {loading && reparations.length === 0 ? (
          <LoadingState label="Chargement des réparations…" />
        ) : error ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
              <CircleAlert size={22} />
            </div>
            <h3 className="mt-4 text-sm font-bold text-ink-900">
              Impossible de charger les réparations
            </h3>
            <p className="mt-1 max-w-md text-sm text-ink-500">{error}</p>
            <Button className="mt-5" variant="secondary" onClick={refresh}>
              Réessayer
            </Button>
          </div>
        ) : reparations.length === 0 ? (
          <EmptyState
            icon={ClipboardList}
            title={hasFilters ? "Aucun résultat" : "Aucune réparation enregistrée"}
            description={
              hasFilters
                ? "Aucun dossier ne correspond à vos critères. Essayez d'élargir la recherche."
                : "Ajoutez une réparation ou importez votre archive Excel pour commencer le suivi."
            }
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={resetFilters}>
                  Réinitialiser les filtres
                </Button>
              ) : canWrite ? (
                <Button size="sm" leftIcon={<Plus size={15} />} onClick={openCreate}>
                  Nouvelle réparation
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] text-left text-xs">
                <thead>
                  <tr className="border-b border-ink-100 bg-white/[0.025] text-[9px] uppercase tracking-[0.07em] text-ink-400">
                    <th className="whitespace-nowrap px-4 py-2.5 font-semibold">
                      N° ORDRE
                    </th>
                    <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                      BON D'ENTRÉE
                    </th>
                    <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                      ATELIER
                    </th>
                    <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                      DÉSIGNATION MATÉRIEL
                    </th>
                    <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                      UNITÉ
                    </th>
                    <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                      STATUT WORKFLOW
                    </th>
                    <th className="whitespace-nowrap px-3 py-2.5 font-semibold">
                      SIGNATURE ATELIER
                    </th>
                    <th className="whitespace-nowrap px-4 py-2.5 text-right font-semibold">
                      ACTIONS
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {paged.map((reparation) => {
                    const workflow = reparationWorkflow(reparation);
                    const actions = reparationWorkflowActions(
                      workflow.key,
                      canWrite,
                    );
                    const orderCode = reparationOrderCode(reparation);
                    const busy = rowBusy === reparation.id;
                    const serialSubline = `(${
                      reparation.numeroSerie || reparation.reference || "—"
                    })`;
                    return (
                      <tr
                        key={reparation.id}
                        className="group transition hover:bg-white/[0.025]"
                      >
                        <td className="whitespace-nowrap px-4 py-2.5">
                          <button
                            type="button"
                            onClick={() => setDetailTarget(reparation)}
                            title={`Dossier n° ordre ${reparation.numeroOrdre}`}
                            className="font-mono text-[10.5px] font-semibold text-brand-300 transition hover:text-brand-200 hover:underline"
                          >
                            {orderCode}
                          </button>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[10.5px] font-medium text-ink-600">
                          {reparation.numeroFicheArrivee || (
                            <span className="text-ink-300">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          <AtelierBadge nom={reparation.serviceNom} />
                        </td>
                        <td className="px-3 py-2.5">
                          <button
                            type="button"
                            onClick={() => setDetailTarget(reparation)}
                            title={reparation.designationMateriel}
                            className="block max-w-[210px] truncate text-left text-[11px] font-semibold text-ink-800 transition group-hover:text-white"
                          >
                            {reparation.designationMateriel}
                          </button>
                          <p
                            className="mt-0.5 max-w-[210px] truncate font-mono text-[9.5px] text-ink-400"
                            title={
                              reparation.reference
                                ? `Réf. ${reparation.reference} · ${reparation.numeroSerie || "sans n° série"}`
                                : reparation.numeroSerie || undefined
                            }
                          >
                            {serialSubline}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 text-[10.5px] text-ink-500">
                          <span
                            className="block max-w-[120px] truncate"
                            title={reparation.unite || undefined}
                          >
                            {reparation.unite || "—"}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          <WorkflowBadge
                            label={workflow.label}
                            className={workflow.className}
                          />
                        </td>
                        <td className="px-3 py-2.5 text-[10.5px]">
                          <span
                            className={cx(
                              "block max-w-[150px] truncate",
                              workflow.signed ? "text-ink-600" : "text-ink-400",
                            )}
                            title={workflow.signatureLabel}
                          >
                            {workflow.signatureLabel}
                          </span>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            {actions.map((action) => (
                              <button
                                key={action}
                                type="button"
                                disabled={busy && action === "signer"}
                                onClick={() => runRowAction(action, reparation)}
                                aria-label={`${REPARATION_WORKFLOW_ACTION_LABELS[action]} — ${orderCode}`}
                                className={cx(
                                  "inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-white/10 bg-white/[0.045] px-2.5 py-1.5 text-[10px] font-medium text-ink-500 transition hover:border-white/20 hover:bg-white/[0.09] hover:text-ink-800 disabled:cursor-not-allowed disabled:opacity-50",
                                )}
                              >
                                {busy && action === "signer" ? (
                                  <Loader2 size={11} className="animate-spin" />
                                ) : null}
                                {REPARATION_WORKFLOW_ACTION_LABELS[action]}
                              </button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <DataPagination
              page={safePage}
              total={reparations.length}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
              itemLabel="dossiers"
              footerNote="Base de données synchronisée · Circuit numérique Magasin ↔ Ateliers"
            />
          </>
        )}
      </div>

      <ReparationFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSaved={handleSaved}
        reparation={formTarget}
        services={repairServices}
        defaultServiceId={isGlobal ? (serviceId ? Number(serviceId) : null) : user.serviceId}
        canChooseService={isGlobal}
      />

      <ReparationImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={refresh}
        services={repairServices}
        isGlobal={isGlobal}
        userServiceId={user.serviceId}
        userServiceNom={user.serviceNom}
      />

      <ReparationDetailModal
        open={Boolean(detailTarget)}
        onClose={() => setDetailTarget(null)}
        reparation={detailTarget}
        canEdit={canWrite}
        canDelete={canDelete}
        onEdit={openEdit}
        onRequestDelete={setDeleteTarget}
      />

      <ReparationBonModal
        open={Boolean(bonTarget)}
        onClose={() => setBonTarget(null)}
        reparation={bonTarget?.reparation ?? null}
        mode={bonTarget?.mode ?? "bon"}
      />

      <ConfirmDialog
        open={Boolean(reformTarget)}
        onClose={() => {
          if (rowBusy === null) setReformTarget(null);
        }}
        onConfirm={() => void handleReform()}
        loading={rowBusy !== null}
        variant="danger"
        title="Marquer le dossier comme réformé ?"
        confirmLabel="Réforme"
        message={
          <>
            Le dossier{" "}
            <strong className="text-ink-800">
              {reformTarget ? reparationOrderCode(reformTarget) : ""}
            </strong>{" "}
            ({reformTarget?.designationMateriel}) passera en situation « Réformé ».
            L'opération est journalisée.
          </>
        }
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Supprimer le dossier ?"
        message={
          <>
            Le dossier n° ordre{" "}
            <strong className="text-ink-800">{deleteTarget?.numeroOrdre}</strong> (
            {deleteTarget?.designationMateriel}) et tout son historique seront définitivement
            supprimés. Cette action est journalisée.
          </>
        }
        confirmLabel="Supprimer"
      />
    </div>
  );
}

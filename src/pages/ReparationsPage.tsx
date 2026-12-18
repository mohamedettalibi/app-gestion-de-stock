import { useEffect, useMemo, useState } from "react";
import {
  CircleAlert,
  ClipboardList,
  Download,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FilterX,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, ApiError, isDesktopRuntime } from "../lib/api";
import { formatDate, formatNumber, shortServiceName } from "../lib/format";
import {
  natureLabel,
  REPARATION_NATURE_TONES,
  REPARATION_SITUATION_TONES,
  situationLabel,
} from "../lib/reparation";
import type { Reparation, ReparationFilters, ReparationPreset } from "../types";
import {
  REPARATION_NATURES,
  REPARATION_NATURE_LABELS,
  REPARATION_SITUATIONS,
  REPARATION_SITUATION_LABELS,
  ROLE_LABELS,
  roleCanWrite,
  roleHasGlobalScope,
} from "../types";
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  LoadingState,
  PageHeader,
  Pagination,
  Select,
} from "../components/ui";
import { useToast } from "../components/ToastProvider";
import { ReparationFormModal } from "../components/ReparationFormModal";
import { ReparationDetailModal } from "../components/ReparationDetailModal";
import { ReparationImportModal } from "../components/ReparationImportModal";

function Cell({ value }: { value?: string | null }) {
  if (!value) return <span className="text-ink-300">—</span>;
  return (
    <span className="block max-w-[180px] truncate" title={value}>
      {value}
    </span>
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
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [formOpen, setFormOpen] = useState(false);
  const [formTarget, setFormTarget] = useState<Reparation | null>(null);
  const [detailTarget, setDetailTarget] = useState<Reparation | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Reparation | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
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

  const refresh = () => setReloadKey((value) => value + 1);

  const pages = Math.max(1, Math.ceil(reparations.length / pageSize));
  const safePage = Math.min(page, pages);
  const paged = reparations.slice((safePage - 1) * pageSize, safePage * pageSize);

  const hasFilters = Boolean(
    search || situation || nature || serviceId || dateFrom || dateTo,
  );

  const counters = useMemo(() => {
    const count = (value: string) =>
      reparations.filter((item) => item.situationActuelle === value).length;
    return {
      repare: count("REPARE"),
      nonRepare: count("NON_REPARE"),
      instance: count("INSTANCE"),
      reforme: count("REFORME"),
      enCours: reparations.filter((item) => !item.situationActuelle).length,
    };
  }, [reparations]);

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

  if (!user) return null;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={
          isGlobal ? (
            <Badge
              tone={isAdmin ? "brand" : user.role === "MANAGER" ? "violet" : "sky"}
              dot={false}
            >
              <ShieldCheck size={12} /> {ROLE_LABELS[user.role]} · tous les ateliers
            </Badge>
          ) : (
            <Badge tone="sky" dot={false}>
              <ShieldCheck size={12} /> Périmètre : {user.serviceNom}
            </Badge>
          )
        }
        title="Suivi des réparations"
        subtitle={
          isGlobal
            ? "Suivi des réparations au format officiel SUIVI REPARATIONS ATELIER, tous ateliers confondus."
            : `Suivi des réparations de ${user.serviceNom} au format officiel SUIVI REPARATIONS ATELIER.`
        }
        actions={
          <>
            <Button
              variant="secondary"
              leftIcon={<RefreshCw size={15} />}
              onClick={refresh}
              disabled={loading}
            >
              Actualiser
            </Button>
            {canWrite ? (
              <Button
                variant="secondary"
                leftIcon={<Upload size={15} />}
                onClick={() => setImportOpen(true)}
              >
                Importer depuis Excel
              </Button>
            ) : null}
            <Button
              variant="secondary"
              leftIcon={<Download size={15} />}
              onClick={handleExport}
              loading={exporting}
            >
              CSV
            </Button>
            <Button
              variant="secondary"
              leftIcon={<FileSpreadsheet size={15} />}
              onClick={handleExportExcel}
              loading={exportingExcel}
            >
              Excel
            </Button>
            {canWrite ? (
              <Button leftIcon={<Plus size={16} />} onClick={openCreate}>
                Nouvelle réparation
              </Button>
            ) : null}
          </>
        }
      />

      <div className="card min-w-0 p-4">
        <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="min-w-0 md:col-span-2 xl:col-span-1">
            <Input
              label="Recherche multi-critères"
              placeholder="N° ordre, référence, désignation, n° série, panne, diagnostic, observation…"
              value={searchInput}
              maxLength={200}
              onChange={(event) => setSearchInput(event.target.value)}
              leadingIcon={<Search size={16} />}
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
                    <X size={14} />
                  </button>
                ) : undefined
              }
            />
          </div>

          <div className="min-w-0">
            <Select
              label="Situation actuelle"
              value={situation}
              onChange={(event) => setSituation(event.target.value)}
            >
              <option value="">Toutes les situations</option>
              {REPARATION_SITUATIONS.map((option) => (
                <option key={option} value={option}>
                  {REPARATION_SITUATION_LABELS[option]}
                </option>
              ))}
            </Select>
          </div>

          <div className="min-w-0">
            <Select
              label="Nature d'intervention"
              value={nature}
              onChange={(event) => setNature(event.target.value)}
            >
              <option value="">Toutes</option>
              {REPARATION_NATURES.map((option) => (
                <option key={option} value={option}>
                  {REPARATION_NATURE_LABELS[option]}
                </option>
              ))}
            </Select>
          </div>

          <div className="min-w-0">
            {isGlobal ? (
              <Select
                label="Atelier"
                value={serviceId}
                onChange={(event) => setServiceId(event.target.value)}
              >
                <option value="">Tous les ateliers</option>
                {repairServices.map((service) => (
                  <option key={service.id} value={service.id}>
                    {shortServiceName(service.nom)}
                  </option>
                ))}
              </Select>
            ) : (
              <div className="flex min-w-0 flex-col justify-end">
                <span className="mb-1.5 text-xs font-semibold text-ink-700">Atelier</span>
                <div className="flex h-[42px] min-w-0 items-center rounded-xl border border-ink-200 bg-ink-50 px-3 text-xs font-medium text-ink-600">
                  <span className="truncate">{user.serviceNom}</span>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-ink-100 pt-3">
          <div className="grid w-full min-w-0 grid-cols-1 gap-3 sm:max-w-[420px] sm:grid-cols-2">
            <Input
              label="Date perception du"
              type="date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={(event) => setDateFrom(event.target.value)}
            />
            <Input
              label="Date perception au"
              type="date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={(event) => setDateTo(event.target.value)}
            />
          </div>

          <div className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-2">
            <span className="shrink-0 whitespace-nowrap text-[11px] text-ink-400">
              {loading && reparations.length > 0 ? (
                <span className="flex items-center gap-1.5">
                  <RefreshCw size={12} className="animate-spin" />
                  Actualisation…
                </span>
              ) : (
                <>
                  <strong className="font-semibold text-ink-700">
                    {formatNumber(reparations.length)}
                  </strong>{" "}
                  dossier(s){hasFilters ? " pour les filtres actifs" : ""}
                </>
              )}
            </span>
            <span className="shrink-0 whitespace-nowrap rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-600">
              {counters.repare} réparé(s)
            </span>
            <span className="shrink-0 whitespace-nowrap rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-600">
              {counters.nonRepare} non réparé(s)
            </span>
            <span className="shrink-0 whitespace-nowrap rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-600">
              {counters.instance} en instance
            </span>
            <span className="shrink-0 whitespace-nowrap rounded-full bg-ink-100 px-2 py-0.5 text-[11px] font-semibold text-ink-600">
              {counters.reforme} réformé(s)
            </span>
            <span className="shrink-0 whitespace-nowrap rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-600">
              {counters.enCours} en cours
            </span>
            <Button
              variant="secondary"
              size="compact"
              leftIcon={<FilterX size={14} />}
              onClick={resetFilters}
              disabled={!hasFilters}
              className="shrink-0 whitespace-nowrap"
            >
              Réinitialiser
            </Button>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 pt-3 text-[11px] text-ink-400">
          <span className="flex items-center gap-1.5">
            <Search size={12} />
            Modèle officiel · 20 colonnes Excel
          </span>
          <span className="whitespace-nowrap">
            {hasFilters ? "Filtres actifs" : "Tous les dossiers"}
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

      <div className="card overflow-hidden">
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
              ) : (
                <Button size="sm" leftIcon={<Plus size={15} />} onClick={openCreate}>
                  Nouvelle réparation
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1900px] text-left text-xs">
                <thead>
                  <tr className="border-b border-ink-100 bg-ink-50/60 text-[10px] uppercase tracking-[0.07em] text-ink-400">
                    <th className="px-4 py-3 font-semibold">N°ORDRE</th>
                    {isGlobal ? <th className="px-4 py-3 font-semibold">Atelier</th> : null}
                    <th className="px-4 py-3 font-semibold">Date perception</th>
                    <th className="px-4 py-3 font-semibold">Référence</th>
                    <th className="px-4 py-3 font-semibold">N° fiche arrivée</th>
                    <th className="px-4 py-3 font-semibold">Désignation mat</th>
                    <th className="px-4 py-3 font-semibold">N° série</th>
                    <th className="px-4 py-3 font-semibold">Unité</th>
                    <th className="px-4 py-3 font-semibold">Panne signaler</th>
                    <th className="px-4 py-3 font-semibold">Diagnostic interne</th>
                    <th className="px-4 py-3 font-semibold">Nature d'intervention</th>
                    <th className="px-4 py-3 font-semibold">Fiche diagnostic</th>
                    <th className="px-4 py-3 font-semibold">Situation actuelle</th>
                    <th className="px-4 py-3 font-semibold">Date reversement</th>
                    <th className="px-4 py-3 font-semibold">Référence</th>
                    <th className="px-4 py-3 font-semibold">Observation</th>
                    <th className="px-4 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-50">
                  {paged.map((reparation) => (
                    <tr key={reparation.id} className="group transition hover:bg-ink-50/50">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setDetailTarget(reparation)}
                          className="font-mono text-xs font-bold text-brand-700 hover:underline"
                        >
                          {reparation.numeroOrdre}
                        </button>
                      </td>
                      {isGlobal ? (
                        <td className="px-4 py-3">
                          <span className="text-[11px] font-medium text-ink-600">
                            {shortServiceName(reparation.serviceNom)}
                          </span>
                        </td>
                      ) : null}
                      <td className="whitespace-nowrap px-4 py-3 text-[11px] text-ink-600">
                        {formatDate(reparation.datePerception)}
                      </td>
                      <td className="px-4 py-3 text-[11px] text-ink-600">
                        <Cell value={reparation.reference} />
                      </td>
                      <td className="px-4 py-3 text-[11px] text-ink-600">
                        <Cell value={reparation.numeroFicheArrivee} />
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => setDetailTarget(reparation)}
                          className="block max-w-[200px] truncate text-left font-semibold text-ink-800 group-hover:text-brand-700"
                          title={reparation.designationMateriel}
                        >
                          {reparation.designationMateriel}
                        </button>
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px] text-ink-600">
                        <Cell value={reparation.numeroSerie} />
                      </td>
                      <td className="px-4 py-3 text-[11px] text-ink-600">
                        <Cell value={reparation.unite} />
                      </td>
                      <td className="px-4 py-3 text-[11px] text-ink-600">
                        <Cell value={reparation.panneSignalee} />
                      </td>
                      <td className="px-4 py-3 text-[11px] text-ink-600">
                        <Cell value={reparation.diagnosticInterne} />
                      </td>
                      <td className="px-4 py-3">
                        {reparation.natureIntervention ? (
                          <Badge tone={REPARATION_NATURE_TONES[reparation.natureIntervention]} dot={false}>
                            {natureLabel(reparation.natureIntervention)}
                          </Badge>
                        ) : (
                          <span className="text-ink-300">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[11px] text-ink-600">
                        <Cell value={reparation.numeroFicheDiagnostic} />
                        <span className="mt-0.5 block text-[10px] text-ink-400">
                          {reparation.dateEnvoi ? `Envoi ${formatDate(reparation.dateEnvoi)}` : "—"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {reparation.situationActuelle ? (
                          <Badge tone={REPARATION_SITUATION_TONES[reparation.situationActuelle]}>
                            {situationLabel(reparation.situationActuelle)}
                          </Badge>
                        ) : (
                          <Badge tone="slate" dot={false}>
                            En cours
                          </Badge>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-[11px] text-ink-600">
                        {formatDate(reparation.dateReversement)}
                      </td>
                      <td className="px-4 py-3 text-[11px] text-ink-600">
                        <Cell value={reparation.referenceReversement} />
                      </td>
                      <td className="px-4 py-3 text-[11px] text-ink-600">
                        <Cell value={reparation.observation} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {canWrite ? (
                            <button
                              type="button"
                              title="Modifier"
                              onClick={() => openEdit(reparation)}
                              className="rounded-lg p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
                            >
                              <Pencil size={16} />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            title="Voir la fiche"
                            onClick={() => setDetailTarget(reparation)}
                            className="rounded-lg p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
                          >
                            <Eye size={16} />
                          </button>
                          {canDelete ? (
                            <button
                              type="button"
                              title="Supprimer"
                              onClick={() => setDeleteTarget(reparation)}
                              className="rounded-lg p-1.5 text-rose-300 transition hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 size={16} />
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <Pagination
              page={safePage}
              pageSize={pageSize}
              total={reparations.length}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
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

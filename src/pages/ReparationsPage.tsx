import { useEffect, useMemo, useState } from "react";
import {
  ArrowRightLeft,
  CircleAlert,
  ClipboardList,
  Download,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FilterX,
  PackageCheck,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, ApiError, isDesktopRuntime } from "../lib/api";
import { formatDate, formatNumber, shortServiceName } from "../lib/format";
import {
  prioriteLabel,
  REPARATION_PRIORITE_TONES,
  REPARATION_STATUT_TONES,
  statutLabel,
} from "../lib/reparation";
import type {
  Reparation,
  ReparationFilters,
  ReparationPreset,
} from "../types";
import {
  REPARATION_PRIORITES,
  REPARATION_PRIORITE_LABELS,
  REPARATION_STATUTS,
  REPARATION_STATUT_LABELS,
  REPARATION_TRANSITIONS,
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
import { ReparationStatutModal } from "../components/ReparationStatutModal";
import { ReparationExpeditionModal } from "../components/ReparationExpeditionModal";
import { ReparationDetailModal } from "../components/ReparationDetailModal";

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
  const [statut, setStatut] = useState(preset?.statut ?? "");
  const [priorite, setPriorite] = useState(preset?.priorite ?? "");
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
  const [statutTarget, setStatutTarget] = useState<Reparation | null>(null);
  const [expeditionTarget, setExpeditionTarget] = useState<Reparation | null>(null);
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
  }, [search, statut, priorite, serviceId, dateFrom, dateTo]);

  const filters: ReparationFilters = useMemo(
    () => ({
      search: search || undefined,
      statut: statut || undefined,
      priorite: priorite || undefined,
      serviceId: isGlobal && serviceId ? Number(serviceId) : null,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
    }),
    [search, statut, priorite, serviceId, isGlobal, dateFrom, dateTo],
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
    search || statut || priorite || serviceId || dateFrom || dateTo,
  );

  const counters = useMemo(() => {
    const urgentes = reparations.filter(
      (item) =>
        (item.priorite === "URGENTE" || item.priorite === "CRITIQUE") &&
        item.statutReparation !== "EXPEDIE_RETOURNE",
    ).length;
    const pretes = reparations.filter(
      (item) =>
        (item.statutReparation === "REPARE" ||
          item.statutReparation === "IRREPARABLE") &&
        !item.dateSortie,
    ).length;
    const diagnostic = reparations.filter(
      (item) => item.statutReparation === "EN_ATTENTE_DIAGNOSTIC",
    ).length;
    return { urgentes, pretes, diagnostic };
  }, [reparations]);

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
    setStatut("");
    setPriorite("");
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

  const handleChanged = (updated: Reparation) => {
    setReparations((current) =>
      current.map((item) => (item.id === updated.id ? updated : item)),
    );
    setDetailTarget((current) => (current?.id === updated.id ? updated : current));
    refresh();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteReparation(deleteTarget.id);
      toast.success(`Le dossier ${deleteTarget.numeroReparation} a été supprimé.`);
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
        `${result.count} dossier(s) exporté(s) ${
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
        `${result.count} dossier(s) exporté(s) ${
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
            ? canWrite
              ? "Cycle complet Réception → Diagnostic → Intervention → Test → Clôture / Expédition, tous ateliers confondus."
              : "Consultation en lecture seule des dossiers de réparation de tous les ateliers."
            : canWrite
              ? `Réceptionnez et suivez les réparations de ${user.serviceNom}. L'expédition finale est supervisée.`
              : `Consultation en lecture seule des réparations de ${user.serviceNom}.`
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
                Nouvelle réception
              </Button>
            ) : null}
          </>
        }
      />

      <div className="card p-4">
        <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
          <div className="min-w-[240px] flex-1">
            <Input
              label="Recherche multi-critères"
              placeholder="N° dossier, provenance, matériel, série, panne, technicien…"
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

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:w-auto xl:min-w-[720px]">
            <Select label="Statut" value={statut} onChange={(event) => setStatut(event.target.value)}>
              <option value="">Tous les statuts</option>
              {REPARATION_STATUTS.map((option) => (
                <option key={option} value={option}>
                  {REPARATION_STATUT_LABELS[option]}
                </option>
              ))}
            </Select>
            <Select
              label="Priorité"
              value={priorite}
              onChange={(event) => setPriorite(event.target.value)}
            >
              <option value="">Toutes</option>
              {REPARATION_PRIORITES.map((option) => (
                <option key={option} value={option}>
                  {REPARATION_PRIORITE_LABELS[option]}
                </option>
              ))}
            </Select>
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
              <div className="flex flex-col justify-end">
                <span className="mb-1.5 text-xs font-semibold text-ink-700">Atelier</span>
                <div className="flex h-[42px] items-center rounded-xl border border-ink-200 bg-ink-50 px-3 text-xs font-medium text-ink-600">
                  <span className="truncate">{user.serviceNom}</span>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 xl:pb-0.5">
            <Button
              variant="ghost"
              size="md"
              leftIcon={<FilterX size={15} />}
              onClick={resetFilters}
              disabled={!hasFilters}
            >
              Réinitialiser
            </Button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 border-t border-ink-100 pt-3 sm:grid-cols-2 xl:max-w-[540px]">
          <Input
            label="Réception du"
            type="date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(event) => setDateFrom(event.target.value)}
          />
          <Input
            label="Réception au"
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(event) => setDateTo(event.target.value)}
            hint="Filtre les dates de réception, bornes incluses."
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 pt-3 text-[11px] text-ink-400">
          <div className="flex flex-wrap items-center gap-3">
            <span>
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
            <span className="flex items-center gap-1.5 rounded-full bg-rose-50 px-2 py-0.5 font-semibold text-rose-600">
              {counters.urgentes} urgente(s)
            </span>
            <span className="flex items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 font-semibold text-emerald-600">
              {counters.pretes} prête(s) à expédier
            </span>
            <span className="flex items-center gap-1.5 rounded-full bg-sky-50 px-2 py-0.5 font-semibold text-sky-600">
              {counters.diagnostic} à diagnostiquer
            </span>
          </div>
          <span className="flex items-center gap-1.5">
            <Search size={12} />
            Recherche sur 6 champs · filtres appliqués côté serveur
          </span>
        </div>
      </div>

      {lastExport ? (
        <div className="flex flex-col gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <FileCheck2 size={16} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">
                Export {lastExport.format} terminé ({formatNumber(lastExport.count)} dossier(s))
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
            title={hasFilters ? "Aucun résultat" : "Aucune réparation en cours"}
            description={
              hasFilters
                ? "Aucun dossier ne correspond à vos critères. Essayez d'élargir la recherche."
                : "Réceptionnez un matériel pour ouvrir le premier dossier de réparation de cet atelier."
            }
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={resetFilters}>
                  Réinitialiser les filtres
                </Button>
              ) : (
                <Button size="sm" leftIcon={<Plus size={15} />} onClick={openCreate}>
                  Nouvelle réception
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1040px] text-left text-xs">
                <thead>
                  <tr className="border-b border-ink-100 bg-ink-50/60 text-[10px] uppercase tracking-[0.09em] text-ink-400">
                    <th className="px-5 py-3 font-semibold">Dossier</th>
                    {isGlobal ? <th className="px-4 py-3 font-semibold">Atelier</th> : null}
                    <th className="px-4 py-3 font-semibold">Statut</th>
                    <th className="px-4 py-3 font-semibold">Priorité</th>
                    <th className="px-4 py-3 font-semibold">Réception</th>
                    <th className="px-4 py-3 font-semibold">Technicien</th>
                    <th className="px-5 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-50">
                  {paged.map((reparation) => {
                    const transitions = REPARATION_TRANSITIONS[reparation.statutReparation];
                    const canExpedite =
                      canWrite &&
                      (reparation.statutReparation === "REPARE" ||
                        reparation.statutReparation === "IRREPARABLE") &&
                      !reparation.dateSortie;
                    return (
                      <tr key={reparation.id} className="group transition hover:bg-ink-50/50">
                        <td className="max-w-[280px] px-5 py-3">
                          <button
                            type="button"
                            onClick={() => setDetailTarget(reparation)}
                            className="block max-w-full text-left"
                          >
                            <p className="truncate font-semibold text-ink-800 group-hover:text-brand-700">
                              {reparation.nomMateriel}
                            </p>
                            <p className="mt-0.5 truncate text-[10px] text-ink-400">
                              <span className="font-mono font-semibold text-ink-500">
                                {reparation.numeroReparation}
                              </span>{" "}
                              · {reparation.provenance}
                            </p>
                          </button>
                        </td>
                        {isGlobal ? (
                          <td className="px-4 py-3">
                            <span className="text-[11px] font-medium text-ink-600">
                              {shortServiceName(reparation.serviceNom)}
                            </span>
                          </td>
                        ) : null}
                        <td className="px-4 py-3">
                          <Badge tone={REPARATION_STATUT_TONES[reparation.statutReparation]}>
                            {statutLabel(reparation.statutReparation)}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={REPARATION_PRIORITE_TONES[reparation.priorite]} dot={false}>
                            {prioriteLabel(reparation.priorite)}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <p className="text-[11px] text-ink-600">
                            {formatDate(reparation.dateReception)}
                          </p>
                          <p className="mt-0.5 text-[10px] text-ink-400">
                            {reparation.dateFinReparation
                              ? `Fin ${formatDate(reparation.dateFinReparation)}`
                              : "En cours"}
                          </p>
                        </td>
                        <td className="max-w-[150px] px-4 py-3">
                          <span className="block truncate text-[11px] font-medium text-ink-600">
                            {reparation.technicienResponsable}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex items-center justify-end gap-1">
                            {transitions.length > 0 && canWrite ? (
                              <button
                                type="button"
                                title="Changer le statut"
                                onClick={() => setStatutTarget(reparation)}
                                className="rounded-lg p-1.5 text-ink-400 transition hover:bg-amber-50 hover:text-amber-600"
                              >
                                <ArrowRightLeft size={16} />
                              </button>
                            ) : null}
                            {canExpedite ? (
                              <button
                                type="button"
                                title="Expédier / retourner"
                                onClick={() => setExpeditionTarget(reparation)}
                                className="rounded-lg p-1.5 text-emerald-500 transition hover:bg-emerald-50 hover:text-emerald-700"
                              >
                                <PackageCheck size={16} />
                              </button>
                            ) : null}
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
                    );
                  })}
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

      <ReparationStatutModal
        open={Boolean(statutTarget)}
        onClose={() => setStatutTarget(null)}
        reparation={statutTarget}
        onSaved={handleChanged}
      />

      <ReparationExpeditionModal
        open={Boolean(expeditionTarget)}
        onClose={() => setExpeditionTarget(null)}
        reparation={expeditionTarget}
        onSaved={handleChanged}
      />

      <ReparationDetailModal
        open={Boolean(detailTarget)}
        onClose={() => setDetailTarget(null)}
        reparation={detailTarget}
        canEdit={canWrite}
        canDelete={canDelete}
        onEdit={openEdit}
        onRequestDelete={setDeleteTarget}
        onOpenStatut={(reparation) => {
          setDetailTarget(null);
          setStatutTarget(reparation);
        }}
        onOpenExpedition={(reparation) => {
          setDetailTarget(null);
          setExpeditionTarget(reparation);
        }}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={deleting}
        title="Supprimer le dossier ?"
        message={
          <>
            Le dossier{" "}
            <strong className="text-ink-800">{deleteTarget?.numeroReparation}</strong> (
            {deleteTarget?.nomMateriel}) et tout son historique seront définitivement
            supprimés. Cette action est journalisée.
          </>
        }
        confirmLabel="Supprimer"
      />
    </div>
  );
}

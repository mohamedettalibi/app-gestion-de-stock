import { useEffect, useMemo, useState } from "react";
import {
  Boxes,
  CircleAlert,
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
  Wrench,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, ApiError, isDesktopRuntime } from "../lib/api";
import { formatDate, formatNumber, shortServiceName } from "../lib/format";
import type {
  Equipement,
  EquipementFilters,
  EquipmentPreset,
} from "../types";
import {
  ETATS,
  ROLE_LABELS,
  roleCanWrite,
  roleHasGlobalScope,
} from "../types";
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  EtatBadge,
  Input,
  LoadingState,
  PageHeader,
  Pagination,
  Select,
} from "../components/ui";
import { useToast } from "../components/ToastProvider";
import { EquipementFormModal } from "../components/EquipementFormModal";
import { InterventionModal } from "../components/InterventionModal";
import { EquipementDetailModal } from "../components/EquipementDetailModal";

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
  const [serviceId, setServiceId] = useState<string>(
    preset?.serviceId ? String(preset.serviceId) : "",
  );
  const [dateFrom, setDateFrom] = useState(preset?.dateFrom ?? "");
  const [dateTo, setDateTo] = useState(preset?.dateTo ?? "");

  const [equipements, setEquipements] = useState<Equipement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [formOpen, setFormOpen] = useState(false);
  const [formEquipment, setFormEquipment] = useState<Equipement | null>(null);
  const [interventionEquipment, setInterventionEquipment] = useState<Equipement | null>(null);
  const [detailEquipment, setDetailEquipment] = useState<Equipement | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Equipement | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [lastExport, setLastExport] = useState<{
    path: string;
    count: number;
    format: string;
  } | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim());
    }, 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [search, etat, serviceId, dateFrom, dateTo]);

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

  const refresh = () => setReloadKey((value) => value + 1);

  const pages = Math.max(1, Math.ceil(equipements.length / pageSize));
  const safePage = Math.min(page, pages);
  const paged = equipements.slice((safePage - 1) * pageSize, safePage * pageSize);

  const hasFilters = Boolean(search || etat || serviceId || dateFrom || dateTo);

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
    setEtat("");
    setServiceId("");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  };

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
    // Recharge depuis le serveur : un changement d'état peut faire sortir la
    // ligne des filtres actifs (et le compteur doit rester juste).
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
        title="Gestion du matériel"
        subtitle={
          isGlobal
            ? canWrite
              ? "Recherchez, filtrez et gérez l'ensemble du matériel de tous les ateliers."
              : "Consultez en lecture seule l'ensemble du matériel de tous les ateliers."
            : canWrite
              ? `Consultez, ajoutez et mettez à jour le matériel de ${user.serviceNom}.`
              : `Consultation en lecture seule du matériel de ${user.serviceNom}.`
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
                Nouveau matériel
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
              placeholder="N° réparation, référence, n° série, nom, technicien…"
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

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:w-auto xl:min-w-[520px]">
            <Select label="État" value={etat} onChange={(event) => setEtat(event.target.value)}>
              <option value="">Tous les états</option>
              {ETATS.map((option) => (
                <option key={option} value={option}>
                  {option}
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
                {stockServices.map((service) => (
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
            label="Période — entrée du"
            type="date"
            value={dateFrom}
            max={dateTo || undefined}
            onChange={(event) => setDateFrom(event.target.value)}
          />
          <Input
            label="Période — entrée au"
            type="date"
            value={dateTo}
            min={dateFrom || undefined}
            onChange={(event) => setDateTo(event.target.value)}
            hint="Filtre les dates d'entrée, bornes incluses."
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 pt-3 text-[11px] text-ink-400">
          <span>
            {loading && equipements.length > 0 ? (
              <span className="flex items-center gap-1.5">
                <RefreshCw size={12} className="animate-spin" />
                Actualisation…
              </span>
            ) : (
              <>
                <strong className="font-semibold text-ink-700">{formatNumber(equipements.length)}</strong>{" "}
                résultat(s)
                {hasFilters ? " pour les filtres actifs" : ""}
              </>
            )}
          </span>
          <span className="flex items-center gap-1.5">
            <Search size={12} />
            Recherche sur 5 champs · filtres appliqués côté serveur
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
              <p className="mt-0.5 break-all text-[11px] text-emerald-700/80">{lastExport.path}</p>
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
        {loading && equipements.length === 0 ? (
          <LoadingState label="Chargement du matériel…" />
        ) : error ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
              <CircleAlert size={22} />
            </div>
            <h3 className="mt-4 text-sm font-bold text-ink-900">Impossible de charger le matériel</h3>
            <p className="mt-1 max-w-md text-sm text-ink-500">{error}</p>
            <Button className="mt-5" variant="secondary" onClick={refresh}>
              Réessayer
            </Button>
          </div>
        ) : equipements.length === 0 ? (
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
              <table className="w-full min-w-[980px] text-left text-xs">
                <thead>
                  <tr className="border-b border-ink-100 bg-ink-50/60 text-[10px] uppercase tracking-[0.09em] text-ink-400">
                    <th className="px-5 py-3 font-semibold">Matériel</th>
                    <th className="px-4 py-3 font-semibold">N° / Référence</th>
                    {isGlobal ? <th className="px-4 py-3 font-semibold">Atelier</th> : null}
                    <th className="px-4 py-3 font-semibold">État</th>
                    <th className="px-4 py-3 font-semibold">Dates</th>
                    <th className="px-4 py-3 font-semibold">Technicien</th>
                    <th className="px-5 py-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-50">
                  {paged.map((equipment) => (
                    <tr key={equipment.id} className="group transition hover:bg-ink-50/50">
                      <td className="max-w-[250px] px-5 py-3">
                        <button
                          type="button"
                          onClick={() => setDetailEquipment(equipment)}
                          className="block max-w-full text-left"
                        >
                          <p className="truncate font-semibold text-ink-800 group-hover:text-brand-700">
                            {equipment.nomMateriel}
                          </p>
                          <p className="mt-0.5 truncate text-[10px] text-ink-400">
                            {equipment.marque} · {equipment.modele} · S/N {equipment.numeroSerie}
                          </p>
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-mono text-[11px] font-semibold text-ink-700">
                          {equipment.numeroReparation}
                        </p>
                        <p className="mt-0.5 text-[10px] text-ink-400">Réf. {equipment.reference}</p>
                      </td>
                      {isGlobal ? (
                        <td className="px-4 py-3">
                          <span className="text-[11px] font-medium text-ink-600">
                            {shortServiceName(equipment.serviceNom)}
                          </span>
                        </td>
                      ) : null}
                      <td className="px-4 py-3">
                        <EtatBadge etat={equipment.etatMateriel} />
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-[11px] text-ink-600">
                          Entrée {formatDate(equipment.dateEntree)}
                        </p>
                        <p className="mt-0.5 text-[10px] text-ink-400">
                          {equipment.dateSortie
                            ? `Sortie ${formatDate(equipment.dateSortie)}`
                            : "Toujours présent"}
                        </p>
                      </td>
                      <td className="max-w-[140px] px-4 py-3">
                        <span className="block truncate text-[11px] font-medium text-ink-600">
                          {equipment.technicienResponsable}
                        </span>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {!isGlobal && canWrite ? (
                            <button
                              type="button"
                              title="Mettre à jour l'intervention"
                              onClick={() => setInterventionEquipment(equipment)}
                              className="rounded-lg p-1.5 text-ink-400 transition hover:bg-amber-50 hover:text-amber-600"
                            >
                              <Wrench size={16} />
                            </button>
                          ) : null}
                          <button
                            type="button"
                            title="Voir la fiche"
                            onClick={() => setDetailEquipment(equipment)}
                            className="rounded-lg p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
                          >
                            <Eye size={16} />
                          </button>
                          {canManage ? (
                            <button
                              type="button"
                              title="Modifier"
                              onClick={() => openEdit(equipment)}
                              className="rounded-lg p-1.5 text-ink-400 transition hover:bg-sky-50 hover:text-sky-600"
                            >
                              <Pencil size={15} />
                            </button>
                          ) : null}
                          {canDelete ? (
                            <button
                              type="button"
                              title="Supprimer"
                              onClick={() => setDeleteTarget(equipment)}
                              className="rounded-lg p-1.5 text-ink-300 transition hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 size={15} />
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
              total={equipements.length}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </>
        )}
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

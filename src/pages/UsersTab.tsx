import { useEffect, useMemo, useState } from "react";
import {
  Ban,
  CheckCircle2,
  CircleAlert,
  FilterX,
  KeyRound,
  LockOpen,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, ApiError } from "../lib/api";
import { cx, formatDate, formatNumber } from "../lib/format";
import { buildMonthlyTrend } from "../lib/trend";
import type { AuthUser, Role } from "../types";
import {
  Avatar,
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  LoadingState,
  RoleBadge,
  Select,
} from "../components/ui";
import { SparkKpiCard } from "../components/Sparkline";
import { DataPagination } from "../components/DataPagination";
import { useToast } from "../components/ToastProvider";
import { UserFormModal } from "../components/UserFormModal";
import { ResetPasswordModal } from "../components/ResetPasswordModal";

function isUserLocked(user: AuthUser): boolean {
  if (!user.lockedUntil) return false;
  const until = new Date(user.lockedUntil).getTime();
  return Number.isFinite(until) && until > Date.now();
}

interface UsersTabProps {
  refreshSignal?: number;
  openCreateSignal?: number;
  onCreateOpened?: () => void;
}

export function UsersTab({
  refreshSignal = 0,
  openCreateSignal = 0,
  onCreateOpened,
}: UsersTabProps) {
  const { user: currentUser, services, refreshSession } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"ALL" | Role>("ALL");
  const [serviceFilter, setServiceFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIF" | "INACTIF">("ALL");
  const [page, setPage] = useState(1);
  const pageSize = 10;

  const [formOpen, setFormOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<AuthUser | null>(null);
  const [resetTarget, setResetTarget] = useState<AuthUser | null>(null);
  const [toggleTarget, setToggleTarget] = useState<AuthUser | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AuthUser | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .listUsers()
      .then((data) => {
        if (active) setUsers(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : "Chargement impossible.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey, refreshSignal]);

  useEffect(() => {
    if (!openCreateSignal) return;
    setEditTarget(null);
    setFormOpen(true);
    onCreateOpened?.();
  }, [openCreateSignal, onCreateOpened]);

  useEffect(() => {
    setPage(1);
  }, [search, roleFilter, serviceFilter, statusFilter]);

  const refresh = () => setReloadKey((value) => value + 1);

  const stats = useMemo(() => {
    const actifs = users.filter((item) => item.actif);
    const admins = users.filter((item) => item.role === "ADMIN");
    const managers = users.filter((item) => item.role === "MANAGER");
    const dashboards = users.filter((item) => item.role === "DASHBOARD");
    const standards = users.filter((item) => item.role === "USER");
    const verrouilles = users.filter(isUserLocked);
    return {
      total: users.length,
      actifs: actifs.length,
      admins: admins.length,
      managers: managers.length,
      dashboards: dashboards.length,
      standards: standards.length,
      verrouilles: verrouilles.length,
      actifsTrend: buildMonthlyTrend(actifs.map((item) => item.createdAt), 6),
      adminsTrend: buildMonthlyTrend(admins.map((item) => item.createdAt), 6),
      managersTrend: buildMonthlyTrend(managers.map((item) => item.createdAt), 6),
      dashboardsTrend: buildMonthlyTrend(
        dashboards.map((item) => item.createdAt),
        6,
      ),
    };
  }, [users]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return users.filter((item) => {
      if (roleFilter !== "ALL" && item.role !== roleFilter) return false;
      if (serviceFilter === "NONE" && item.serviceId !== null) return false;
      if (
        serviceFilter !== "ALL" &&
        serviceFilter !== "NONE" &&
        String(item.serviceId ?? "") !== serviceFilter
      ) {
        return false;
      }
      if (statusFilter === "ACTIF" && !item.actif) return false;
      if (statusFilter === "INACTIF" && item.actif) return false;
      if (!term) return true;
      return (
        item.username.toLowerCase().includes(term) ||
        item.nomComplet.toLowerCase().includes(term) ||
        (item.serviceNom ?? "").toLowerCase().includes(term) ||
        item.role.toLowerCase().includes(term)
      );
    });
  }, [users, search, roleFilter, serviceFilter, statusFilter]);

  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, pages);
  const paged = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const hasFilters = Boolean(
    search || roleFilter !== "ALL" || serviceFilter !== "ALL" || statusFilter !== "ALL",
  );

  const resetFilters = () => {
    setSearch("");
    setRoleFilter("ALL");
    setServiceFilter("ALL");
    setStatusFilter("ALL");
    setPage(1);
  };

  const openCreate = () => {
    setEditTarget(null);
    setFormOpen(true);
  };

  const openEdit = (target: AuthUser) => {
    setEditTarget(target);
    setFormOpen(true);
  };

  const handleSaved = (saved: AuthUser) => {
    setFormOpen(false);
    refresh();
    if (saved.id === currentUser?.id) {
      void refreshSession();
    }
  };

  const handleToggle = async () => {
    if (!toggleTarget) return;
    setBusyId(toggleTarget.id);
    try {
      const updated = await api.setUserActif(toggleTarget.id, !toggleTarget.actif);
      setUsers((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      toast.success(
        `Le compte « ${updated.username} » est désormais ${updated.actif ? "actif" : "inactif"}.`,
      );
      setToggleTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Opération impossible.");
    } finally {
      setBusyId(null);
    }
  };

  const handleUnlock = async (target: AuthUser) => {
    setBusyId(target.id);
    try {
      const updated = await api.unlockUser(target.id);
      setUsers((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      toast.success(`Le compte « ${updated.username} » a été déverrouillé.`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Déverrouillage impossible.");
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusyId(deleteTarget.id);
    try {
      await api.deleteUser(deleteTarget.id);
      setUsers((current) => current.filter((item) => item.id !== deleteTarget.id));
      toast.success(`Le compte « ${deleteTarget.username} » a été supprimé.`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Suppression impossible.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="min-w-0 space-y-4">
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SparkKpiCard
          label="Comptes actifs"
          value={formatNumber(stats.actifs)}
          suffix="actifs"
          hint={
            stats.verrouilles > 0
              ? `Total ${formatNumber(stats.total)} comptes créés · ${formatNumber(stats.verrouilles)} verrouillé(s)`
              : `Total ${formatNumber(stats.total)} comptes créés`
          }
          values={stats.actifsTrend}
          sparkColor="#94A3B8"
          valueColor="#F3F5F8"
        />
        <SparkKpiCard
          label="Administrateurs"
          value={formatNumber(stats.admins)}
          suffix="admins"
          hint="Accès global tous ateliers"
          values={stats.adminsTrend}
          sparkColor="#E05A47"
          valueColor="#F08A7A"
          cardClassName="border-brand-400/30 bg-brand-500/[0.08]"
        />
        <SparkKpiCard
          label="Responsables"
          value={formatNumber(stats.managers)}
          suffix="managers"
          hint={`Gestionnaires · ${formatNumber(stats.standards)} utilisateur(s)`}
          values={stats.managersTrend}
          sparkColor="#38BDF8"
          valueColor="#7DD3FC"
          cardClassName="border-sky-400/25 bg-sky-500/[0.07]"
        />
        <SparkKpiCard
          label="Lecteurs / Consultation"
          value={formatNumber(stats.dashboards)}
          suffix="lecteurs"
          hint="Droits de lecture seule"
          values={stats.dashboardsTrend}
          sparkColor="#22C55E"
          valueColor="#4ADE80"
          cardClassName="border-emerald-400/25 bg-emerald-500/[0.07]"
        />
      </div>

      <div className="card min-w-0 rounded-xl p-3.5">
        <div className="flex min-w-0 flex-wrap items-end gap-2.5">
          <div className="min-w-[170px] flex-1 basis-[200px]">
            <span className="mb-1 block text-[10px] font-medium text-ink-400">
              Recherche
            </span>
            <Input
              placeholder="Nom, identifiant, rôle, atelier…"
              value={search}
              maxLength={200}
              onChange={(event) => setSearch(event.target.value)}
              leadingIcon={<Search size={14} />}
              className="h-9 py-2 text-[11.5px]"
              trailing={
                search ? (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="rounded-md p-1 text-ink-400 hover:bg-white/[0.06] hover:text-ink-200"
                    aria-label="Effacer la recherche"
                  >
                    <X size={12} />
                  </button>
                ) : undefined
              }
            />
          </div>

          <div className="w-[150px] shrink-0">
            <span className="mb-1 block text-[10px] font-medium text-ink-400">
              Rôle
            </span>
            <Select
              value={roleFilter}
              onChange={(event) => setRoleFilter(event.target.value as "ALL" | Role)}
              className="h-9 py-2 text-[11.5px]"
            >
              <option value="ALL">Tous les rôles</option>
              <option value="ADMIN">Administrateurs</option>
              <option value="MANAGER">Responsables</option>
              <option value="USER">Utilisateurs</option>
              <option value="DASHBOARD">Lecteurs / Consultation</option>
            </Select>
          </div>

          <div className="w-[180px] shrink-0">
            <span className="mb-1 block text-[10px] font-medium text-ink-400">
              Atelier affecté
            </span>
            <Select
              value={serviceFilter}
              onChange={(event) => setServiceFilter(event.target.value)}
              className="h-9 py-2 text-[11.5px]"
            >
              <option value="ALL">Tous les ateliers</option>
              {services.map((service) => (
                <option key={service.id} value={String(service.id)}>
                  {service.nom}
                </option>
              ))}
              <option value="NONE">Accès global (tous ateliers)</option>
            </Select>
          </div>

          <div className="w-[130px] shrink-0">
            <span className="mb-1 block text-[10px] font-medium text-ink-400">
              Statut
            </span>
            <Select
              value={statusFilter}
              onChange={(event) =>
                setStatusFilter(event.target.value as "ALL" | "ACTIF" | "INACTIF")
              }
              className="h-9 py-2 text-[11.5px]"
            >
              <option value="ALL">Tous</option>
              <option value="ACTIF">Actif</option>
              <option value="INACTIF">Inactif</option>
            </Select>
          </div>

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
        </div>
      </div>

      <div className="card min-w-0 overflow-hidden rounded-xl">
        {loading ? (
          <LoadingState label="Chargement des comptes utilisateurs…" />
        ) : error ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-300">
              <CircleAlert size={22} />
            </div>
            <h3 className="mt-4 text-sm font-bold text-ink-950">Comptes indisponibles</h3>
            <p className="mt-1 max-w-md text-sm text-ink-500">{error}</p>
            <Button className="mt-5" variant="secondary" onClick={refresh}>
              Réessayer
            </Button>
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={Users}
            title={hasFilters ? "Aucun compte correspondant" : "Aucun compte utilisateur"}
            description={
              hasFilters
                ? "Modifiez les filtres pour retrouver un compte."
                : "Créez le premier compte utilisateur et affectez-le à un atelier."
            }
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={resetFilters}>
                  Réinitialiser les filtres
                </Button>
              ) : (
                <Button size="sm" leftIcon={<Plus size={15} />} onClick={openCreate}>
                  Créer un compte
                </Button>
              )
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-xs">
                <thead>
                  <tr className="border-b border-ink-100 bg-ink-50/60 text-[9px] uppercase tracking-[0.06em] text-ink-400">
                    <th className="px-2.5 py-2.5 font-semibold">Nom / Utilisateur</th>
                    <th className="px-2.5 py-2.5 font-semibold">Rôle</th>
                    <th className="px-2.5 py-2.5 font-semibold">Atelier affecté</th>
                    <th className="px-2.5 py-2.5 font-semibold">Sécurité</th>
                    <th className="px-2.5 py-2.5 font-semibold">Statut</th>
                    <th className="px-2.5 py-2.5 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {paged.map((item) => {
                    const isSelf = item.id === currentUser?.id;
                    const locked = isUserLocked(item);
                    return (
                      <tr
                        key={item.id}
                        className={cx(
                          "group transition hover:bg-white/[0.025]",
                          isSelf && "bg-brand-500/[0.045]",
                        )}
                      >
                        <td className="px-2.5 py-2.5 align-middle">
                          <div className="flex min-w-0 items-center gap-2">
                            <Avatar
                              name={item.nomComplet}
                              size="md"
                              tone={item.role === "ADMIN" ? "brand" : "dark"}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <p
                                  title={item.nomComplet}
                                  className="truncate text-[10.5px] font-semibold text-ink-800"
                                >
                                  {item.nomComplet}
                                </p>
                                {isSelf ? (
                                  <span className="shrink-0 rounded bg-brand-500/20 px-1.5 py-0.5 text-[8.5px] font-bold uppercase text-brand-300">
                                    Vous
                                  </span>
                                ) : null}
                              </div>
                              <p
                                title={`@${item.username}`}
                                className="truncate text-[9.5px] text-ink-400"
                              >
                                @{item.username}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 align-middle">
                          <RoleBadge role={item.role} />
                        </td>
                        <td className="px-2.5 py-2.5 align-middle">
                          <span
                            title={item.serviceNom ?? "Tous les ateliers"}
                            className="block max-w-[135px] truncate text-[10px] font-medium text-ink-500"
                          >
                            {item.serviceNom ?? "Tous les ateliers"}
                          </span>
                        </td>
                        <td className="px-2.5 py-2.5 align-middle">
                          <div className="flex min-w-0 flex-col items-start gap-1">
                            {locked ? (
                              <Badge tone="rose" className="px-2 py-0 text-[9px]">
                                Verrouillé
                              </Badge>
                            ) : item.mustChangePassword ? (
                              <Badge
                                tone="amber"
                                className="px-2 py-0 text-[9px]"
                              >
                                À changer
                              </Badge>
                            ) : (
                              <span className="whitespace-nowrap text-[9.5px] font-medium text-emerald-300">
                                Sécurisé
                              </span>
                            )}
                            <span className="whitespace-nowrap text-[9px] text-ink-400">
                              Créé le {formatDate(item.createdAt)}
                            </span>
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 align-middle">
                          <Badge
                            tone={item.actif ? "emerald" : "zinc"}
                            className="px-2 py-0.5 text-[9.5px]"
                          >
                            {item.actif ? "Actif" : "Inactif"}
                          </Badge>
                        </td>
                        <td className="px-2.5 py-2.5 align-middle">
                          <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                            <button
                              type="button"
                              title="Changer le mot de passe"
                              onClick={() => setResetTarget(item)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-ink-200 bg-surface px-2 text-[9.5px] font-medium text-amber-300 transition hover:border-amber-400/40 hover:bg-amber-500/10"
                            >
                              <KeyRound size={12} />
                              Mot de passe
                            </button>
                            <button
                              type="button"
                              title="Modifier le compte"
                              onClick={() => openEdit(item)}
                              className="inline-flex h-7 items-center gap-1 rounded-lg border border-ink-200 bg-surface px-2 text-[9.5px] font-medium text-sky-300 transition hover:border-sky-400/40 hover:bg-sky-500/10"
                            >
                              <Pencil size={12} />
                              Modifier
                            </button>
                            {locked ? (
                              <button
                                type="button"
                                title="Déverrouiller le compte"
                                aria-label="Déverrouiller le compte"
                                disabled={busyId === item.id}
                                onClick={() => handleUnlock(item)}
                                className="rounded-md p-1.5 text-rose-300 transition hover:bg-rose-500/10 hover:text-rose-200 disabled:opacity-40"
                              >
                                <LockOpen size={13} />
                              </button>
                            ) : null}
                            <button
                              type="button"
                              title={
                                isSelf
                                  ? "Impossible sur votre propre compte"
                                  : item.actif
                                    ? "Désactiver le compte"
                                    : "Activer le compte"
                              }
                              aria-label={
                                item.actif ? "Désactiver le compte" : "Activer le compte"
                              }
                              disabled={isSelf || busyId === item.id}
                              onClick={() => setToggleTarget(item)}
                              className={cx(
                                "rounded-md p-1.5 transition disabled:cursor-not-allowed disabled:opacity-30",
                                item.actif
                                  ? "text-ink-400 hover:bg-amber-500/10 hover:text-amber-300"
                                  : "text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200",
                              )}
                            >
                              {item.actif ? <Ban size={13} /> : <CheckCircle2 size={13} />}
                            </button>
                            <button
                              type="button"
                              title={
                                isSelf
                                  ? "Impossible sur votre propre compte"
                                  : "Supprimer le compte"
                              }
                              aria-label="Supprimer le compte"
                              disabled={isSelf || busyId === item.id}
                              onClick={() => setDeleteTarget(item)}
                              className="rounded-md p-1.5 text-ink-400 transition hover:bg-rose-500/10 hover:text-rose-300 disabled:cursor-not-allowed disabled:opacity-30"
                            >
                              <Trash2 size={13} />
                            </button>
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
              total={filtered.length}
              pageSize={pageSize}
              onPageChange={setPage}
              itemLabel="compte(s)"
              footerNote="Journal d'audit synchronisé · Sécurité renforcée SSL"
              compact
            />
          </>
        )}
      </div>

      <UserFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        onSaved={handleSaved}
        target={editTarget}
        services={services}
      />
      <ResetPasswordModal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        target={resetTarget}
      />

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onClose={() => setToggleTarget(null)}
        onConfirm={handleToggle}
        loading={busyId !== null}
        title={toggleTarget?.actif ? "Désactiver ce compte ?" : "Activer ce compte ?"}
        message={
          <>
            Le compte{" "}
            <strong className="font-semibold text-ink-800">@{toggleTarget?.username}</strong>{" "}
            {toggleTarget?.actif
              ? "ne pourra plus se connecter et toute session en cours sera invalidée."
              : "pourra à nouveau se connecter et accéder à son périmètre."}
          </>
        }
        confirmLabel={toggleTarget?.actif ? "Désactiver" : "Activer"}
        variant={toggleTarget?.actif ? "danger" : "success"}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={busyId !== null}
        title="Supprimer ce compte ?"
        message={
          <>
            Le compte{" "}
            <strong className="font-semibold text-ink-800">@{deleteTarget?.username}</strong> (
            {deleteTarget?.nomComplet}) sera définitivement supprimé. Les équipements qu'il a
            créés seront conservés et le journal d'audit restera intact.
          </>
        }
        confirmLabel="Supprimer le compte"
        variant="danger"
      />
    </div>
  );
}

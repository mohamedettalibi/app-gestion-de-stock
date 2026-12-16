import { useEffect, useMemo, useState } from "react";
import {
  Ban,
  Briefcase,
  CheckCircle2,
  CircleAlert,
  Eye,
  KeyRound,
  LockOpen,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, ApiError } from "../lib/api";
import { cx, formatDate, formatNumber } from "../lib/format";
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
  StatCard,
} from "../components/ui";
import { useToast } from "../components/ToastProvider";
import { UserFormModal } from "../components/UserFormModal";
import { ResetPasswordModal } from "../components/ResetPasswordModal";

function isUserLocked(user: AuthUser): boolean {
  if (!user.lockedUntil) return false;
  const until = new Date(user.lockedUntil).getTime();
  return Number.isFinite(until) && until > Date.now();
}

export function UsersTab() {
  const { user: currentUser, services, refreshSession } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState<"ALL" | Role>("ALL");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIF" | "INACTIF">("ALL");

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
  }, [reloadKey]);

  const refresh = () => setReloadKey((value) => value + 1);

  const stats = useMemo(
    () => ({
      total: users.length,
      admins: users.filter((item) => item.role === "ADMIN").length,
      managers: users.filter((item) => item.role === "MANAGER").length,
      dashboards: users.filter((item) => item.role === "DASHBOARD").length,
      actifs: users.filter((item) => item.actif).length,
      standards: users.filter((item) => item.role === "USER").length,
      verrouilles: users.filter(isUserLocked).length,
    }),
    [users],
  );

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return users.filter((item) => {
      if (roleFilter !== "ALL" && item.role !== roleFilter) return false;
      if (statusFilter === "ACTIF" && !item.actif) return false;
      if (statusFilter === "INACTIF" && item.actif) return false;
      if (!term) return true;
      return (
        item.username.toLowerCase().includes(term) ||
        item.nomComplet.toLowerCase().includes(term) ||
        (item.serviceNom ?? "").toLowerCase().includes(term)
      );
    });
  }, [users, search, roleFilter, statusFilter]);

  const hasFilters = Boolean(search || roleFilter !== "ALL" || statusFilter !== "ALL");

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
    if (!deleteTarget) return;    setBusyId(deleteTarget.id);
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
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-5">
        <StatCard
          label="Comptes"
          value={formatNumber(stats.total)}
          hint={`${formatNumber(stats.actifs)} actif(s) · ${formatNumber(stats.verrouilles)} verrouillé(s)`}
          icon={Users}
          tone="brand"
        />
        <StatCard
          label="Administrateurs"
          value={formatNumber(stats.admins)}
          hint="Accès complet"
          icon={ShieldCheck}
          tone="violet"
        />
        <StatCard
          label="Managers"
          value={formatNumber(stats.managers)}
          hint="Gestion globale"
          icon={Briefcase}
          tone="amber"
        />
        <StatCard
          label="Utilisateurs"
          value={formatNumber(stats.standards)}
          hint="Accès limité à un atelier"
          icon={UserRound}
          tone="sky"
        />
        <StatCard
          label="Vues tableau de bord"
          value={formatNumber(stats.dashboards)}
          hint="Consultation seule"
          icon={Eye}
          tone="emerald"
        />
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-ink-100 p-4">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
            <div className="min-w-[230px] flex-1">
              <Input
                label="Rechercher un compte"
                placeholder="Identifiant, nom complet ou atelier…"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                leadingIcon={<Search size={15} />}
                trailing={
                  search ? (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      className="rounded-md p-1 text-ink-400 hover:bg-ink-100"
                      aria-label="Effacer la recherche"
                    >
                      <X size={13} />
                    </button>
                  ) : undefined
                }
              />
            </div>
            <div className="grid grid-cols-2 gap-3 xl:w-[320px]">
              <Select
                label="Rôle"
                value={roleFilter}
                onChange={(event) => setRoleFilter(event.target.value as "ALL" | Role)}
              >
                <option value="ALL">Tous les rôles</option>
                <option value="ADMIN">Administrateurs</option>
                <option value="MANAGER">Managers</option>
                <option value="USER">Utilisateurs</option>
                <option value="DASHBOARD">Vues tableau de bord</option>
              </Select>
              <Select
                label="Statut"
                value={statusFilter}
                onChange={(event) =>
                  setStatusFilter(event.target.value as "ALL" | "ACTIF" | "INACTIF")
                }
              >
                <option value="ALL">Tous</option>
                <option value="ACTIF">Actifs</option>
                <option value="INACTIF">Inactifs</option>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              {hasFilters ? (
                <Button
                  variant="ghost"
                  onClick={() => {
                    setSearch("");
                    setRoleFilter("ALL");
                    setStatusFilter("ALL");
                  }}
                >
                  Réinitialiser
                </Button>
              ) : null}
              <Button leftIcon={<Plus size={16} />} onClick={openCreate}>
                Nouveau compte
              </Button>
            </div>
          </div>
          <p className="mt-2.5 text-[11px] leading-relaxed text-ink-400">
            <strong className="font-semibold text-ink-700">{filtered.length}</strong> compte(s)
            affiché(s) sur {users.length}. <strong className="font-semibold text-ink-600">Admin</strong>{" "}
            : accès complet · <strong className="font-semibold text-ink-600">Manager</strong> :
            gestion de tous les ateliers ·{" "}
            <strong className="font-semibold text-ink-600">Utilisateur</strong> : son atelier ·{" "}
            <strong className="font-semibold text-ink-600">Vue tableau de bord</strong> :
            consultation seule.
          </p>
        </div>

        {loading ? (
          <LoadingState label="Chargement des comptes utilisateurs…" />
        ) : error ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
              <CircleAlert size={22} />
            </div>
            <h3 className="mt-4 text-sm font-bold text-ink-900">Comptes indisponibles</h3>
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
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setRoleFilter("ALL");
                    setStatusFilter("ALL");
                  }}
                >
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
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] text-left text-xs">
              <thead>
                <tr className="border-b border-ink-100 bg-ink-50/60 text-[10px] uppercase tracking-[0.09em] text-ink-400">
                  <th className="px-5 py-3 font-semibold">Utilisateur</th>
                  <th className="px-4 py-3 font-semibold">Rôle</th>
                  <th className="px-4 py-3 font-semibold">Atelier affecté</th>
                  <th className="px-4 py-3 font-semibold">Statut</th>
                  <th className="px-4 py-3 font-semibold">Sécurité</th>
                  <th className="px-4 py-3 font-semibold">Créé le</th>
                  <th className="px-5 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-50">
                {filtered.map((item) => {
                  const isSelf = item.id === currentUser?.id;
                  return (
                    <tr
                      key={item.id}
                      className={cx("transition hover:bg-ink-50/50", isSelf && "bg-brand-50/30")}
                    >
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          <Avatar
                            name={item.nomComplet}
                            size="md"
                            tone={item.role === "ADMIN" ? "brand" : "dark"}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <p className="truncate font-semibold text-ink-800">
                                {item.nomComplet}
                              </p>
                              {isSelf ? (
                                <span className="rounded bg-brand-100 px-1.5 py-0.5 text-[9px] font-bold uppercase text-brand-700">
                                  Vous
                                </span>
                              ) : null}
                            </div>
                            <p className="truncate text-[10px] text-ink-400">@{item.username}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <RoleBadge role={item.role} />
                      </td>
                      <td className="px-4 py-3">
                        <span className="text-[11px] font-medium text-ink-600">
                          {item.serviceNom ?? "Tous les ateliers"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={item.actif ? "emerald" : "zinc"}>
                          {item.actif ? "Actif" : "Inactif"}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        {isUserLocked(item) ? (
                          <Badge tone="rose">Verrouillé</Badge>
                        ) : item.mustChangePassword ? (
                          <Badge tone="amber">Mot de passe à changer</Badge>
                        ) : (
                          <span className="text-[11px] text-ink-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-[11px] text-ink-500">
                        {formatDate(item.createdAt)}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            title="Modifier le compte"
                            onClick={() => openEdit(item)}
                            className="rounded-lg p-1.5 text-ink-400 transition hover:bg-sky-50 hover:text-sky-600"
                          >
                            <Pencil size={15} />
                          </button>
                          <button
                            type="button"
                            title="Changer le mot de passe"
                            onClick={() => setResetTarget(item)}
                            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium text-amber-600 transition hover:bg-amber-50 hover:text-amber-700"
                          >
                            <KeyRound size={14} />
                            <span className="hidden lg:inline">Mot de passe</span>
                          </button>
                          {isUserLocked(item) ? (
                            <button
                              type="button"
                              title="Déverrouiller le compte"
                              disabled={busyId === item.id}
                              onClick={() => handleUnlock(item)}
                              className="rounded-lg p-1.5 text-rose-400 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                            >
                              <LockOpen size={15} />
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
                            disabled={isSelf}
                            onClick={() => setToggleTarget(item)}
                            className={cx(
                              "rounded-lg p-1.5 transition disabled:cursor-not-allowed disabled:opacity-30",
                              item.actif
                                ? "text-ink-400 hover:bg-amber-50 hover:text-amber-600"
                                : "text-emerald-500 hover:bg-emerald-50 hover:text-emerald-700",
                            )}
                          >
                            {item.actif ? <Ban size={15} /> : <CheckCircle2 size={15} />}
                          </button>
                          <button
                            type="button"
                            title={
                              isSelf
                                ? "Impossible sur votre propre compte"
                                : "Supprimer le compte"
                            }
                            disabled={isSelf}
                            onClick={() => setDeleteTarget(item)}
                            className="rounded-lg p-1.5 text-ink-300 transition hover:bg-rose-50 hover:text-rose-600 disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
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

import { useEffect, useState } from "react";
import {
  Activity,
  CircleAlert,
  FileClock,
  History,
  RefreshCw,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { AUDIT_ACTIONS, auditActionMeta } from "../lib/audit";
import { formatDateTime, formatNumber } from "../lib/format";
import type { AuditLog } from "../types";
import {
  Avatar,
  Badge,
  Button,
  EmptyState,
  Input,
  LoadingState,
  Pagination,
  Select,
} from "../components/ui";

export function AuditTab({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [action, setAction] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [search, action, pageSize]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .listAuditLogs({
        search: search || undefined,
        action: action || undefined,
        limit: pageSize,
        offset: (page - 1) * pageSize,
      })
      .then((result) => {
        if (!active) return;
        setLogs(result.logs);
        setTotal(result.total);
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
  }, [search, action, page, pageSize, reloadKey, refreshSignal]);

  const pages = Math.max(1, Math.ceil(total / pageSize));
  useEffect(() => {
    if (page > pages) setPage(pages);
  }, [page, pages]);

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
    setAction("");
    setPage(1);
  };

  const hasFilters = Boolean(search || action);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-ink-100 bg-gradient-to-r from-night to-surface px-5 py-4 text-white sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-brand-300">
            <ShieldCheck size={17} />
          </div>
          <div>
            <p className="text-sm font-semibold">Journal d'audit immuable</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-white/45">
              Chaque création, modification et action de compte est horodatée et
              conservée, avec l'identifiant du compte auteur. Consultable uniquement par les
              administrateurs.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-[11px] text-white/50">
          <Activity size={13} className="text-emerald-400" />
          {formatNumber(total)} événement(s) au total
        </div>
      </div>

      <div className="card overflow-hidden">
        <div className="border-b border-ink-100 p-4">
          <div className="flex flex-col gap-3 xl:flex-row xl:items-end">
            <div className="min-w-[240px] flex-1">
              <Input
                label="Rechercher dans le journal"
                placeholder="Utilisateur, détail, action, n° d'équipement…"
                value={searchInput}
                maxLength={200}
                onChange={(event) => setSearchInput(event.target.value)}
                leadingIcon={<Search size={15} />}
                trailing={
                  searchInput ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchInput("");
                        setSearch("");
                      }}
                      className="rounded-md p-1 text-ink-400 hover:bg-ink-100"
                      aria-label="Effacer la recherche"
                    >
                      <X size={13} />
                    </button>
                  ) : undefined
                }
              />
            </div>
            <div className="xl:w-[260px]">
              <Select
                label="Type d'action"
                value={action}
                onChange={(event) => setAction(event.target.value)}
              >
                {AUDIT_ACTIONS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex items-center gap-2">
              {hasFilters ? (
                <Button variant="ghost" onClick={resetFilters}>
                  Réinitialiser
                </Button>
              ) : null}
              <Button
                variant="secondary"
                leftIcon={<RefreshCw size={15} />}
                onClick={() => setReloadKey((value) => value + 1)}
                loading={loading}
              >
                Actualiser
              </Button>
            </div>
          </div>
          <p className="mt-2.5 flex items-center gap-1.5 text-[11px] text-ink-400">
            <History size={12} />
            <strong className="font-semibold text-ink-700">{formatNumber(total)}</strong>
            événement(s) correspondant aux filtres actifs. Les entrées ne peuvent pas être
            supprimées depuis l'application.
          </p>
        </div>

        {loading && logs.length === 0 ? (
          <LoadingState label="Chargement du journal d'audit…" />
        ) : error ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
              <CircleAlert size={22} />
            </div>
            <h3 className="mt-4 text-sm font-bold text-ink-900">Journal indisponible</h3>
            <p className="mt-1 max-w-md text-sm text-ink-500">{error}</p>
            <Button
              className="mt-5"
              variant="secondary"
              onClick={() => setReloadKey((value) => value + 1)}
            >
              Réessayer
            </Button>
          </div>
        ) : logs.length === 0 ? (
          <EmptyState
            icon={FileClock}
            title={hasFilters ? "Aucun événement correspondant" : "Le journal est vide"}
            description={
              hasFilters
                ? "Élargissez la recherche ou choisissez un autre type d'action."
                : "Les actions de l'application apparaîtront ici dès la première opération."
            }
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={resetFilters}>
                  Réinitialiser les filtres
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-xs">
                <thead>
                  <tr className="border-b border-ink-100 bg-ink-50/60 text-[10px] uppercase tracking-[0.09em] text-ink-400">
                    <th className="px-5 py-3 font-semibold">Horodatage</th>
                    <th className="px-4 py-3 font-semibold">Utilisateur / compte</th>
                    <th className="px-4 py-3 font-semibold">Action</th>
                    <th className="px-4 py-3 font-semibold">Détails</th>
                    <th className="px-5 py-3 text-right font-semibold">Équipement</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-50">
                  {logs.map((log) => {
                    const meta = auditActionMeta(log.action);
                    const displayName =
                      log.username ?? (log.userId ? "Utilisateur supprimé" : "Système");
                    return (
                      <tr key={log.id} className="transition hover:bg-ink-50/50">
                        <td className="whitespace-nowrap px-5 py-3">
                          <p className="text-[11px] font-medium text-ink-700">
                            {formatDateTime(log.timestamp)}
                          </p>
                          <p className="mt-0.5 font-mono text-[9px] text-ink-400">
                            #{String(log.id).padStart(5, "0")}
                          </p>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <Avatar name={displayName} size="sm" tone="brand" />
                            <div className="min-w-0">
                              <p className="max-w-[140px] truncate text-[11px] font-medium text-ink-600">
                                {log.username ? `@${log.username}` : displayName}
                              </p>
                              <p className="mt-0.5 font-mono text-[9px] text-ink-400">
                                {log.userId ? `Compte #${log.userId}` : "Compte système"}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </td>
                        <td className="max-w-[420px] px-4 py-3">
                          <p className="line-clamp-2 text-[11px] leading-relaxed text-ink-600">
                            {log.details ?? "—"}
                          </p>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <span className="font-mono text-[10px] font-medium text-ink-500">
                            {log.reparationId
                              ? `R-${String(log.reparationId).padStart(5, "0")}`
                              : log.equipementId
                                ? `#${String(log.equipementId).padStart(5, "0")}`
                                : "—"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <Pagination
              page={page}
              pageSize={pageSize}
              total={total}
              onPageChange={setPage}
              onPageSizeChange={(size) => {
                setPageSize(size);
                setPage(1);
              }}
              pageSizeOptions={[25, 50, 100]}
            />
          </>
        )}
      </div>
    </div>
  );
}

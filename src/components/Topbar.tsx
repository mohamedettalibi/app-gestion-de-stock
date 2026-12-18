import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  KeyRound,
  LogOut,
  PanelLeftOpen,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "./ToastProvider";
import { api } from "../lib/api";
import { Avatar, RoleBadge } from "./ui";
import { cx, formatLongDate, formatNumber, shortServiceName } from "../lib/format";
import type {
  EquipmentPreset,
  Equipement,
  Reparation,
  ReparationPreset,
} from "../types";

interface TopbarProps {
  pageTitle: string;
  breadcrumb?: string[];
  onOpenPassword: () => void;
  onOpenEquipment?: (preset?: EquipmentPreset) => void;
  onOpenReparations?: (preset?: ReparationPreset) => void;
  onGoDashboard?: () => void;
  notificationCount?: number;
  pendingRepairs?: Reparation[];
  sidebarCollapsed?: boolean;
  mobileDrawerOpen?: boolean;
  sidebarTransitioning?: boolean;
  onOpenSidebar?: () => void;
}

const PAGE_SUBTITLES: Record<string, string> = {
  "Tableau de bord": "Vue d'ensemble des ateliers",
  "Gestion du matériel": "Inventaire et mouvements du parc",
  "Suivi des réparations": "Dossiers et interventions",
  Administration: "Utilisateurs, ateliers et sauvegardes",
};

function roleScopeLabel(user: NonNullable<ReturnType<typeof useAuth>["user"]>): string {
  if (user.role === "ADMIN") return "Administrateur — Vue globale";
  if (user.role === "MANAGER") return "Manager — Vue globale";
  if (user.role === "DASHBOARD") return "Tableau de bord — Vue globale";
  return `Utilisateur — ${user.serviceNom ?? "Sans atelier"}`;
}

function roleScopeClasses(role: string): string {
  if (role === "ADMIN") {
    return "border-brand-400/30 bg-brand-500/15 text-brand-300";
  }
  if (role === "MANAGER") {
    return "border-violet-400/30 bg-violet-500/15 text-violet-300";
  }
  if (role === "DASHBOARD") {
    return "border-white/10 bg-white/5 text-white/60";
  }
  return "border-sky-400/30 bg-sky-500/15 text-sky-300";
}

export function Topbar({
  pageTitle,
  breadcrumb,
  onOpenPassword,
  onOpenEquipment,
  onOpenReparations,
  onGoDashboard,
  notificationCount,
  pendingRepairs = [],
  sidebarCollapsed = false,
  mobileDrawerOpen = false,
  sidebarTransitioning = false,
  onOpenSidebar,
}: TopbarProps) {
  const { user, logout } = useAuth();
  const toast = useToast();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searchFocused, setSearchFocused] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<{
    equipements: Equipement[];
    reparations: Reparation[];
  }>({ equipements: [], reparations: [] });
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchContainerRef = useRef<HTMLDivElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => new Date());
  const badgeCount = notificationCount ?? pendingRepairs.length;

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setNotificationsOpen(false);
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
      if (event.key === "Escape") {
        setSearchFocused(false);
        setNotificationsOpen(false);
        searchInputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    if (!notificationsOpen) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      if (!notificationsRef.current?.contains(event.target as Node)) {
        setNotificationsOpen(false);
      }
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
    };
  }, [notificationsOpen]);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setResults({ equipements: [], reparations: [] });
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    const timer = window.setTimeout(() => {
      Promise.all([
        api.listEquipements({ search: term }).catch(() => []),
        api.listReparations({ search: term }).catch(() => []),
      ])
        .then(([equipements, reparations]) => {
          if (!active) return;
          setResults({
            equipements: equipements.slice(0, 4),
            reparations: reparations.slice(0, 4),
          });
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  const dateLabel = useMemo(() => {
    const formatted = new Intl.DateTimeFormat("fr-FR", {
      weekday: "short",
      day: "2-digit",
      month: "long",
    }).format(now);
    return formatted
      .split(" ")
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  }, [now]);
  const timeLabel = useMemo(
    () =>
      new Intl.DateTimeFormat("fr-FR", {
        hour: "2-digit",
        minute: "2-digit",
      }).format(now),
    [now],
  );

  if (!user) return null;

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout().catch(() => undefined);
    toast.success("Vous êtes déconnecté.", "À bientôt");
  };

  const hasResults = results.equipements.length + results.reparations.length > 0;
  const showResults = searchFocused && query.trim().length >= 2;
  const subtitle = PAGE_SUBTITLES[pageTitle] ?? formatLongDate(now);

  const closeSearch = () => {
    setSearchFocused(false);
    setQuery("");
  };

  const openEquipement = (equipement: Equipement) => {
    onOpenEquipment?.({ search: equipement.numeroReparation });
    closeSearch();
  };

  const openReparation = (reparation: Reparation) => {
    onOpenReparations?.({ search: String(reparation.numeroOrdre) });
    closeSearch();
  };

  const handleSearchSubmit = (event: FormEvent) => {
    event.preventDefault();
    const term = query.trim();
    if (!term) return;
    if (results.equipements.length === 0 && results.reparations.length === 0) {
      onOpenEquipment?.({ search: term });
    } else if (results.reparations.length > 0) {
      onOpenReparations?.({ search: term });
    } else {
      onOpenEquipment?.({ search: term });
    }
    closeSearch();
  };

  return (
    <header className="sticky top-0 z-20 border-b border-ink-100 bg-surface-2/95 backdrop-blur-xl">
      <div className="flex h-[60px] min-w-0 items-center gap-2 px-5 pr-3 xl:px-7 xl:pr-4">
        {onOpenSidebar && !mobileDrawerOpen ? (
          <button
            type="button"
            onClick={onOpenSidebar}
            disabled={sidebarTransitioning}
            aria-label="Ouvrir la barre latérale"
            title="Ouvrir la barre latérale"
            className={cx(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-transparent text-[#94A3B8] transition-colors duration-200 hover:border-white/10 hover:bg-white/5 hover:text-white focus-visible:border-brand-400/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/20 disabled:cursor-not-allowed disabled:opacity-50",
              !sidebarCollapsed && "lg:hidden",
            )}
          >
            <PanelLeftOpen size={18} />
          </button>
        ) : null}
        <div
          ref={searchContainerRef}
          className="relative z-40 min-w-0 flex-1 sm:max-w-[420px]"
          onBlur={(event) => {
            if (!searchContainerRef.current?.contains(event.relatedTarget as Node | null)) {
              setSearchFocused(false);
            }
          }}
        >
          <form onSubmit={handleSearchSubmit} className="relative">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400"
            />
            <input
              ref={searchInputRef}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onFocus={() => {
                setSearchFocused(true);
                setNotificationsOpen(false);
              }}
              placeholder="Rechercher un matériel, N° série, pièce, ordre..."
              aria-label="Recherche rapide"
              className="h-9 w-full rounded-xl border border-ink-100 bg-night/60 pl-9 pr-[66px] text-[12px] text-ink-800 outline-none transition placeholder:text-ink-400 focus:border-brand-500/60 focus:ring-2 focus:ring-brand-500/10"
            />
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md border border-ink-200 bg-white/5 px-1.5 py-0.5 text-[9px] font-semibold text-ink-400">
              Ctrl K
            </span>
          </form>

          {showResults ? (
            <div className="absolute left-0 top-full z-50 mt-2 w-[min(440px,calc(100vw-2.5rem))] overflow-hidden rounded-xl border border-ink-100 bg-surface shadow-float">
              {searching ? (
                <p className="px-3 py-3 text-[11px] text-ink-400">Recherche en cours…</p>
              ) : !hasResults ? (
                <p className="px-3 py-3 text-[11px] text-ink-400">
                  Aucun résultat pour « {query.trim()} ».
                </p>
              ) : null}

              {results.reparations.length > 0 ? (
                <div className="border-b border-ink-100/60 py-1.5">
                  <p className="px-3 pb-1 pt-1 text-[9px] font-bold uppercase tracking-[0.12em] text-ink-400">
                    Réparations
                  </p>
                  {results.reparations.map((reparation) => (
                    <button
                      key={`rep-${reparation.id}`}
                      type="button"
                      onClick={() => openReparation(reparation)}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left transition hover:bg-white/[0.04]"
                    >
                      <span className="shrink-0 font-mono text-[10px] font-semibold text-brand-300">
                        #{reparation.numeroOrdre}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-ink-700">
                        {reparation.designationMateriel}
                      </span>
                      <span className="shrink-0 text-[9.5px] text-ink-400">
                        {shortServiceName(reparation.serviceNom)}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}

              {results.equipements.length > 0 ? (
                <div className="py-1.5">
                  <p className="px-3 pb-1 pt-1 text-[9px] font-bold uppercase tracking-[0.12em] text-ink-400">
                    Matériel
                  </p>
                  {results.equipements.map((equipement) => (
                    <button
                      key={`eq-${equipement.id}`}
                      type="button"
                      onClick={() => openEquipement(equipement)}
                      className="flex w-full items-center gap-2 px-3 py-2 text-left transition hover:bg-white/[0.04]"
                    >
                      <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-ink-700">
                        {equipement.nomMateriel}
                      </span>
                      <span className="shrink-0 font-mono text-[9.5px] text-ink-400">
                        {equipement.numeroSerie || equipement.numeroReparation}
                      </span>
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="ml-auto flex min-w-0 shrink-0 items-center justify-end gap-2 whitespace-nowrap sm:gap-2.5">
          <div ref={notificationsRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => {
                setNotificationsOpen((value) => !value);
                setSearchFocused(false);
                setMenuOpen(false);
              }}
              className={cx(
                "relative flex h-9 w-9 items-center justify-center rounded-xl border transition",
                notificationsOpen
                  ? "border-ink-200 bg-white/[0.06] text-ink-800"
                  : "border-transparent text-ink-400 hover:border-ink-100 hover:bg-white/5 hover:text-ink-800",
              )}
              aria-label={`Notifications${badgeCount > 0 ? ` (${badgeCount})` : ""}`}
              aria-haspopup="true"
              aria-expanded={notificationsOpen}
            >
              <Bell size={18} />
              {badgeCount > 0 ? (
                <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-brand-500 px-1 text-[9px] font-bold leading-none text-white shadow-sm shadow-brand-500/40">
                  {badgeCount > 99 ? "99+" : badgeCount}
                </span>
              ) : null}
            </button>

            {notificationsOpen ? (
              <div className="absolute right-0 top-full z-50 mt-2 w-[min(330px,calc(100vw-2.5rem))] overflow-hidden rounded-xl border border-white/10 bg-surface shadow-float animate-fade-in">
                <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5">
                  <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-400">
                    Réparations à suivre
                  </p>
                  <span className="rounded-full border border-brand-400/25 bg-brand-500/15 px-2 py-0.5 text-[10px] font-bold text-brand-300">
                    {formatNumber(pendingRepairs.length)}
                  </span>
                </div>

                {pendingRepairs.length === 0 ? (
                  <p className="px-3.5 py-4 text-[11px] text-ink-400">
                    Aucune réparation en attente pour le moment.
                  </p>
                ) : (
                  <ul className="max-h-[280px] divide-y divide-white/[0.05] overflow-y-auto py-1">
                    {pendingRepairs.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setNotificationsOpen(false);
                            onOpenReparations?.({ search: String(item.numeroOrdre) });
                          }}
                          className="flex w-full items-start gap-2.5 px-3.5 py-2.5 text-left transition hover:bg-white/[0.04]"
                        >
                          <span
                            className={cx(
                              "mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full",
                              item.situationActuelle === "INSTANCE"
                                ? "bg-amber-400"
                                : "bg-emerald-400",
                            )}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-2">
                              <span className="truncate text-[11.5px] font-semibold text-ink-800">
                                {item.designationMateriel}
                              </span>
                              <span className="shrink-0 font-mono text-[9.5px] text-ink-400">
                                N°{item.numeroOrdre}
                              </span>
                            </span>
                            <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[10px] text-ink-400">
                              <span className="truncate">{item.serviceNom}</span>
                              <span className="shrink-0">·</span>
                              <span className="shrink-0">
                                {item.situationActuelle === "INSTANCE"
                                  ? "En instance"
                                  : "En cours"}
                              </span>
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setNotificationsOpen(false);
                    onOpenReparations?.();
                  }}
                  className="flex w-full items-center justify-between border-t border-white/10 bg-surface-2/60 px-3.5 py-2.5 text-[10.5px] font-semibold text-ink-300 transition hover:bg-white/[0.04] hover:text-ink-900"
                >
                  Ouvrir le suivi des réparations
                  <ChevronRight size={12} />
                </button>
              </div>
            ) : null}
          </div>

          <span
            className={`hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 py-1.5 text-[10.5px] font-semibold md:inline-flex ${roleScopeClasses(user.role)}`}
          >
            <ShieldCheck size={12} />
            {roleScopeLabel(user)}
          </span>

          <div className="relative min-w-0 max-w-[190px] shrink-0 xl:max-w-[220px]">
            <button
              type="button"
              onClick={() => setMenuOpen((value) => !value)}
              className="flex w-full min-w-0 items-center gap-2 overflow-hidden rounded-xl border border-transparent p-1 pr-1.5 transition hover:border-ink-200 hover:bg-ink-50"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              <Avatar name={user.nomComplet} size="md" tone="dark" />
              <div className="hidden min-w-0 flex-1 text-left lg:block">
                <p
                  title={user.nomComplet}
                  className="truncate text-xs font-semibold text-ink-800"
                >
                  {user.nomComplet}
                </p>
                <p
                  title={`@${user.username}`}
                  className="truncate text-[10px] text-ink-400"
                >
                  @{user.username}
                </p>
              </div>
              <ChevronDown
                size={14}
                className={`shrink-0 text-ink-400 transition ${menuOpen ? "rotate-180" : ""}`}
              />
            </button>

            {menuOpen ? (
              <>
                <div
                  className="fixed inset-0 z-30"
                  onClick={() => setMenuOpen(false)}
                  aria-hidden="true"
                />
                <div
                  role="menu"
                  className="absolute right-0 top-full z-40 mt-2 w-72 animate-fade-in overflow-hidden rounded-2xl border border-ink-100 bg-surface shadow-float"
                >
                  <div className="border-b border-ink-100 bg-ink-50/60 px-4 py-4">
                    <div className="flex items-center gap-3">
                      <Avatar name={user.nomComplet} size="lg" tone="brand" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-ink-900">
                          {user.nomComplet}
                        </p>
                        <p className="truncate text-xs text-ink-400">@{user.username}</p>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <RoleBadge role={user.role} />
                      <span className="truncate rounded-full border border-ink-200 bg-surface px-2.5 py-0.5 text-[10px] font-semibold text-ink-500">
                        {user.role === "ADMIN" ? "Tous les ateliers" : user.serviceNom ?? "—"}
                      </span>
                    </div>
                  </div>

                  <div className="p-1.5">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenPassword();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-medium text-ink-600 transition hover:bg-ink-50 hover:text-ink-900"
                    >
                      <KeyRound size={15} className="text-ink-400" />
                      Modifier mon mot de passe
                    </button>

                    <div className="my-1 flex items-center gap-2 px-3 py-1 text-[10px] text-ink-400">
                      <ShieldCheck size={12} className="text-emerald-500" />
                      Session en mémoire · expiration 12 h
                    </div>

                    <button
                      type="button"
                      role="menuitem"
                      onClick={handleLogout}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-medium text-rose-600 transition hover:bg-rose-50"
                    >
                      <LogOut size={15} />
                      Se déconnecter
                    </button>
                  </div>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <div className="flex h-[42px] items-center justify-between gap-3 border-t border-ink-100/70 px-5 pr-3 xl:px-7 xl:pr-4">
        <div className="flex min-w-0 items-center gap-2 text-[11px]">
          {breadcrumb && breadcrumb.length > 0 ? (
            breadcrumb.map((part, index) => {
              const isLast = index === breadcrumb.length - 1;
              return (
                <span key={`${part}-${index}`} className="flex min-w-0 items-center gap-2">
                  {index > 0 ? <span className="shrink-0 text-ink-300">/</span> : null}
                  {index === 0 ? (
                    <button
                      type="button"
                      onClick={onGoDashboard}
                      className="shrink-0 font-medium text-ink-400 transition hover:text-ink-200"
                    >
                      {part}
                    </button>
                  ) : (
                    <span
                      className={cx(
                        isLast
                          ? "truncate font-semibold text-ink-800"
                          : "shrink-0 font-medium text-ink-400",
                      )}
                    >
                      {part}
                    </span>
                  )}
                </span>
              );
            })
          ) : (
            <>
              <button
                type="button"
                onClick={onGoDashboard}
                className="shrink-0 font-medium text-ink-400 transition hover:text-ink-200"
              >
                Tableau de bord
              </button>
              <span className="shrink-0 text-ink-300">/</span>
              <span className="truncate font-semibold text-ink-800">{subtitle}</span>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2.5 text-[11px] text-ink-400">
          <span className="hidden items-center gap-1.5 sm:flex">
            <CalendarDays size={12} className="text-ink-400" />
            <span className="capitalize">{dateLabel}</span>
            <span className="text-ink-300">·</span>
            <span className="font-mono tabular-nums">{timeLabel}</span>
          </span>
          <span className="hidden h-4 w-px bg-ink-200 sm:block" />
          <label className="sr-only" htmlFor="topbar-language">
            Langue de l'interface
          </label>
          <select
            id="topbar-language"
            defaultValue="fr"
            className="rounded-md border border-ink-100 bg-surface px-2 py-1 text-[10px] font-semibold text-ink-500 outline-none transition focus:border-brand-500/60"
          >
            <option value="fr">FR</option>
          </select>
        </div>
      </div>
    </header>
  );
}

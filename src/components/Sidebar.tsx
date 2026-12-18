import { useEffect, useState } from "react";
import {
  Boxes,
  ChevronRight,
  ClipboardList,
  LayoutDashboard,
  PanelLeftClose,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import {
  ROLE_LABELS,
  roleCanWrite,
  roleHasGlobalScope,
} from "../types";
import type { AppView, AuthUser, Service } from "../types";
import { api } from "../lib/api";
import { cx, formatNumber } from "../lib/format";
import { serviceMeta } from "../lib/theme";

interface SidebarProps {
  user: AuthUser;
  services: Service[];
  view: AppView;
  activeServiceId?: number | null;
  onNavigate: (view: AppView) => void;
  onOpenService: (serviceId: number) => void;
  onClose?: () => void;
  collapsed?: boolean;
  onToggle?: () => void;
  transitioning?: boolean;
  mobileOpen?: boolean;
}

function NavItem({
  active,
  icon: Icon,
  label,
  onClick,
  badge,
  badgeTone = "amber",
  collapsed = false,
}: {
  active: boolean;
  icon: typeof LayoutDashboard;
  label: string;
  onClick: () => void;
  badge?: string;
  badgeTone?: "amber" | "slate";
  collapsed?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={cx(
        "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200",
        collapsed && "lg:justify-center lg:px-0",
        active
          ? "bg-white/10 text-white shadow-sm ring-1 ring-white/10"
          : "text-white/50 hover:bg-white/5 hover:text-white/85",
      )}
    >
      <Icon
        size={18}
        strokeWidth={2}
        className={cx(
          "shrink-0 transition",
          active ? "text-brand-300" : "text-white/35 group-hover:text-white/65",
        )}
      />
      <span className={cx("flex-1 truncate text-left", collapsed && "lg:hidden")}>
        {label}
      </span>
      {badge ? (
        <span
          className={cx(
            "rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide",
            badgeTone === "slate"
              ? "border-white/10 bg-white/5 text-white/50"
              : "border-amber-400/20 bg-amber-500/15 text-amber-300",
            collapsed && "lg:hidden",
          )}
        >
          {badge}
        </span>
      ) : null}
    </button>
  );
}

function activiteServiceLabel(service: Service): string {
  if (service.gestionStock && service.gestionReparation) return "Stock · Réparations";
  return service.gestionStock ? "Stock" : "Réparations";
}

export function Sidebar({
  user,
  services,
  view,
  activeServiceId = null,
  onNavigate,
  onOpenService,
  onClose,
  collapsed = false,
  onToggle,
  transitioning = false,
  mobileOpen = false,
}: SidebarProps) {
  const isAdmin = user.role === "ADMIN";
  const isGlobal = roleHasGlobalScope(user.role);
  const canWrite = roleCanWrite(user.role);
  const canStock = isGlobal || user.serviceGestionStock !== false;
  const canRepair = isGlobal || user.serviceGestionReparation !== false;
  const visibleServices = isGlobal
    ? services
    : services.filter((service) => service.id === user.serviceId);

  const handleNavigate = (nextView: AppView) => {
    onClose?.();
    onNavigate(nextView);
  };

  const handleOpenService = (serviceId: number) => {
    onClose?.();
    onOpenService(serviceId);
  };

  const [repairBadge, setRepairBadge] = useState(0);
  const [serviceCounts, setServiceCounts] = useState<Record<number, number>>({});

  useEffect(() => {
    let active = true;
    const load = () => {
      Promise.all([
        api.getDashboardStats().catch(() => null),
        api.listReparations({}).catch(() => []),
      ]).then(([stats, reparations]) => {
        if (!active) return;
        if (stats) {
          const counts: Record<number, number> = {};
          for (const service of stats.services) {
            counts[service.serviceId] = service.total;
          }
          setServiceCounts(counts);
        }
        const pending = reparations.filter(
          (item) =>
            item.situationActuelle !== "REPARE" &&
            item.situationActuelle !== "REFORME" &&
            item.situationActuelle !== "NON_REPARE",
        ).length;
        setRepairBadge(pending);
      });
    };
    load();
    const onDataChanged = () => load();
    window.addEventListener("atelierpro:data-changed", onDataChanged);
    return () => {
      active = false;
      window.removeEventListener("atelierpro:data-changed", onDataChanged);
    };
  }, [view, user.id]);

  return (
    <aside
      className={cx(
        "fixed inset-y-0 left-0 z-40 flex w-[264px] flex-col overflow-hidden border-r border-white/[0.06] bg-night text-white transition-all duration-200 ease-in-out",
        collapsed ? "lg:w-[92px]" : "lg:w-[264px]",
        mobileOpen ? "translate-x-0 shadow-2xl" : "-translate-x-full lg:translate-x-0",
      )}
    >
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-72 opacity-90"
        style={{
          background:
            "radial-gradient(380px 240px at 0% 0%, rgba(224,90,71,0.2), transparent 70%)",
        }}
      />
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.035]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,.9) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.9) 1px, transparent 1px)",
          backgroundSize: "40px 40px",
        }}
      />

      <div
        className={cx(
          "relative z-10 flex items-center justify-between gap-2 px-4 pb-3 pt-4 transition-all duration-200 ease-in-out",
          collapsed && "lg:justify-center lg:gap-0 lg:px-0",
        )}
      >
        <button
          type="button"
          onClick={() => {
            onClose?.();
            onNavigate("dashboard");
          }}
          aria-label="Retour au Tableau de bord"
          title="Retour au Tableau de bord"
          className={cx(
            "flex min-w-0 cursor-pointer items-center gap-2 text-left transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/40",
            collapsed && "lg:w-full lg:justify-center lg:gap-0",
          )}
        >
          <div
            className={cx(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white shadow-lg shadow-brand-500/20 transition-all duration-200",
              collapsed && "lg:h-8 lg:w-8",
            )}
          >
            <Boxes size={20} strokeWidth={2.2} />
          </div>
          <div className={cx("min-w-0", collapsed && "lg:hidden")}>
            <p className="text-[17px] font-bold leading-tight tracking-tight">AtelierPro</p>
            <p className="whitespace-nowrap text-[7.5px] font-semibold uppercase leading-tight tracking-normal text-white/40">
              Gestion de Matériel &amp; Réparations
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={onToggle}
          disabled={transitioning}
          aria-label="Replier la barre latérale"
          title="Replier la barre latérale"
          className={cx(
            "mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-transparent text-[#94A3B8] transition-colors duration-200 hover:border-white/10 hover:bg-white/5 hover:text-white focus-visible:border-brand-400/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400/20 disabled:cursor-not-allowed disabled:opacity-50",
            collapsed && "lg:hidden",
          )}
        >
          <PanelLeftClose size={17} />
        </button>
      </div>

      <div className="sidebar-scroll relative z-10 flex-1 overflow-y-auto px-3 pb-4">
        <p
          className={cx(
            "mb-2 mt-3 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-white/25",
            collapsed && "lg:hidden",
          )}
        >
          Pilotage
        </p>
        <nav className="space-y-1">
          <NavItem
            active={view === "dashboard"}
            icon={LayoutDashboard}
            label="Tableau de bord"
            onClick={() => handleNavigate("dashboard")}
            collapsed={collapsed}
          />
          {canStock ? (
            <NavItem
              active={view === "equipment"}
              icon={Boxes}
              label="Gestion du stock"
              onClick={() => handleNavigate("equipment")}
              badge={canWrite ? undefined : "Lecture"}
              badgeTone="slate"
              collapsed={collapsed}
            />
          ) : null}
          {canRepair ? (
            <NavItem
              active={view === "reparations"}
              icon={ClipboardList}
              label="Suivi des réparations"
              onClick={() => handleNavigate("reparations")}
              badge={repairBadge > 0 ? formatNumber(repairBadge) : undefined}
              collapsed={collapsed}
            />
          ) : null}
          {isAdmin ? (
            <NavItem
              active={view === "admin"}
              icon={Settings2}
              label="Administration"
              onClick={() => handleNavigate("admin")}
              badge="ADMIN"
              collapsed={collapsed}
            />
          ) : null}
        </nav>

        <p
          className={cx(
            "mb-2 mt-7 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-white/25",
            collapsed && "lg:hidden",
          )}
        >
          {isGlobal ? "Les ateliers" : "Mon atelier"}
        </p>
        <div className={cx("space-y-1", collapsed && "lg:mt-4")}>
          {visibleServices.map((service) => {
            const meta = serviceMeta(service.nom);
            const Icon = meta.icon;
            const count = serviceCounts[service.id];
            const isActive = view === "atelier" && activeServiceId === service.id;
            return (
              <button
                key={service.id}
                type="button"
                onClick={() => handleOpenService(service.id)}
                title={service.nom}
                aria-label={service.nom}
                aria-current={isActive ? "page" : undefined}
                aria-pressed={isActive}
                className={cx(
                  "group relative flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-all duration-200",
                  isActive
                    ? "bg-white/[0.08] shadow-sm ring-1 ring-brand-400/35"
                    : "hover:bg-white/5",
                  collapsed && "lg:justify-center lg:px-0",
                )}
              >
                {isActive ? (
                  <span className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-brand-500" />
                ) : null}
                <span
                  className={cx(
                    "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition",
                    meta.soft,
                    isActive && "ring-1 ring-white/15",
                  )}
                >
                  <Icon size={16} className={meta.text} />
                </span>
                <span className={cx("min-w-0 flex-1", collapsed && "lg:hidden")}>
                  <span
                    className={cx(
                      "block truncate text-[12.5px] font-medium transition",
                      isActive
                        ? "text-white"
                        : "text-white/80 group-hover:text-white",
                    )}
                  >
                    {service.nom}
                  </span>
                  <span className="block truncate text-[10px] text-white/35">
                    {activiteServiceLabel(service)}
                  </span>
                </span>
                {count !== undefined ? (
                  <span
                    className={cx(
                      "shrink-0 rounded-md border px-1.5 py-0.5 text-[9.5px] font-semibold tabular-nums transition",
                      isActive
                        ? "border-brand-400/30 bg-brand-500/15 text-brand-300"
                        : "border-white/10 bg-white/[0.04] text-white/40",
                      collapsed && "lg:hidden",
                    )}
                  >
                    {formatNumber(count)}
                  </span>
                ) : null}
                <ChevronRight
                  size={14}
                  className={cx(
                    "shrink-0 transition group-hover:translate-x-0.5",
                    isActive
                      ? "text-brand-300"
                      : "text-white/20 group-hover:text-white/50",
                    collapsed && "lg:hidden",
                  )}
                />
              </button>
            );
          })}
          {visibleServices.length === 0 ? (
            <div
              className={cx(
                "rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3 text-[11px] leading-relaxed text-white/35",
                collapsed && "lg:hidden",
              )}
            >
              Aucun atelier n'est associé à ce compte. Contactez un administrateur.
            </div>
          ) : null}
        </div>

        {isGlobal ? (
          <div
            className={cx(
              "mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-3",
              collapsed && "lg:hidden",
            )}
          >
            <div className="flex items-center gap-2 text-[11px] font-semibold text-white/60">
              <SlidersHorizontal size={13} className="text-brand-300" />
              {isAdmin ? "Accès global complet" : "Accès global"}
            </div>
            <p className="mt-1.5 text-[10px] leading-relaxed text-white/30">
              {isAdmin
                ? "Vous pouvez consulter et administrer l'ensemble des ateliers."
                : canWrite
                  ? "Vous pilotez les ateliers de l'application sans accéder à son administration."
                  : "Consultation en lecture seule de tous les ateliers et de leurs statistiques."}
            </p>
          </div>
        ) : null}
      </div>

      <div
        className={cx(
          "relative z-10 border-t border-white/10 p-4 transition-all duration-200",
          collapsed && "lg:px-2.5",
        )}
      >
        <div
          title="Session sécurisée"
          className={cx(
            "rounded-xl border border-white/10 bg-white/[0.04] p-3.5",
            collapsed && "lg:flex lg:items-center lg:justify-center lg:p-2",
          )}
        >
          <div className="flex items-center gap-2 text-[11px] font-semibold text-white/70">
            <ShieldCheck size={14} className="shrink-0 text-emerald-300" />
            <span className={cx(collapsed && "lg:hidden")}>Session sécurisée</span>
          </div>
          <p
            className={cx(
              "mt-1.5 text-[10px] leading-relaxed text-white/35",
              collapsed && "lg:hidden",
            )}
          >
            {isAdmin
              ? "Privilèges complets"
              : isGlobal
                ? `${ROLE_LABELS[user.role]} · tous les ateliers.`
                : `Périmètre limité à ${user.serviceNom ?? "votre atelier"}.`}
          </p>
        </div>
        <div
          className={cx(
            "mt-3 flex items-center justify-between px-1 text-[10px] text-white/25",
            collapsed && "lg:hidden",
          )}
        >
          <span className="flex items-center gap-1.5">
            <Wrench size={10} />
            AtelierPro
          </span>
          <span>v1.0.0</span>
        </div>
      </div>
    </aside>
  );
}

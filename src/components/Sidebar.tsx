import {
  Boxes,
  ChevronRight,
  ClipboardList,
  LayoutDashboard,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Wrench,
} from "lucide-react";
import {
  ACTIVITE_LABELS,
  ROLE_LABELS,
  activiteAtelier,
  roleCanWrite,
  roleHasGlobalScope,
} from "../types";
import type { AppView, AuthUser, Service } from "../types";
import { cx } from "../lib/format";
import { serviceMeta } from "../lib/theme";

interface SidebarProps {
  user: AuthUser;
  services: Service[];
  view: AppView;
  onNavigate: (view: AppView) => void;
  onOpenService: (serviceId: number) => void;
}

function NavItem({
  active,
  icon: Icon,
  label,
  onClick,
  badge,
}: {
  active: boolean;
  icon: typeof LayoutDashboard;
  label: string;
  onClick: () => void;
  badge?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cx(
        "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition",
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
      <span className="flex-1 text-left">{label}</span>
      {badge ? (
        <span className="rounded-md bg-brand-500/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-brand-300">
          {badge}
        </span>
      ) : null}
    </button>
  );
}

export function Sidebar({ user, services, view, onNavigate, onOpenService }: SidebarProps) {
  const isAdmin = user.role === "ADMIN";
  const isGlobal = roleHasGlobalScope(user.role);
  const canWrite = roleCanWrite(user.role);
  const canStock = isGlobal || user.serviceGestionStock !== false;
  const canRepair = isGlobal || user.serviceGestionReparation !== false;
  const visibleServices = isGlobal
    ? services
    : services.filter((service) => service.id === user.serviceId);

  return (
    <aside className="fixed inset-y-0 left-0 z-30 flex w-[264px] flex-col overflow-hidden bg-ink-950 text-white">
      <div
        className="pointer-events-none absolute inset-x-0 top-0 h-72 opacity-90"
        style={{
          background:
            "radial-gradient(380px 240px at 0% 0%, rgba(249,115,22,0.18), transparent 70%)",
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

      <div className="relative z-10 flex items-center gap-3 px-6 pb-5 pt-6">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500 text-white shadow-lg shadow-brand-500/20">
          <Boxes size={21} strokeWidth={2.2} />
        </div>
        <div>
          <p className="text-[17px] font-bold tracking-tight">AtelierPro</p>
          <p className="text-[9px] font-semibold uppercase tracking-[0.19em] text-white/35">
            Gestion de matériel
          </p>
        </div>
      </div>

      <div className="relative z-10 flex-1 overflow-y-auto px-3 pb-4">
        <p className="mb-2 mt-3 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-white/25">
          Pilotage
        </p>
        <nav className="space-y-1">
          <NavItem
            active={view === "dashboard"}
            icon={LayoutDashboard}
            label="Tableau de bord"
            onClick={() => onNavigate("dashboard")}
          />
          {canStock ? (
            <NavItem
              active={view === "equipment"}
              icon={Boxes}
              label="Gestion du matériel"
              onClick={() => onNavigate("equipment")}
              badge={canWrite ? undefined : "Lecture"}
            />
          ) : null}
          {canRepair ? (
            <NavItem
              active={view === "reparations"}
              icon={ClipboardList}
              label="Suivi des réparations"
              onClick={() => onNavigate("reparations")}
              badge={canWrite ? undefined : "Lecture"}
            />
          ) : null}
          {isAdmin ? (
            <NavItem
              active={view === "admin"}
              icon={Settings2}
              label="Administration"
              onClick={() => onNavigate("admin")}
              badge="Admin"
            />
          ) : null}
        </nav>

        <p className="mb-2 mt-7 px-3 text-[10px] font-bold uppercase tracking-[0.16em] text-white/25">
          {isGlobal ? "Les ateliers" : "Mon atelier"}
        </p>
        <div className="space-y-1">
          {visibleServices.map((service) => {
            const meta = serviceMeta(service.nom);
            const Icon = meta.icon;
            return (
              <button
                key={service.id}
                type="button"
                onClick={() => onOpenService(service.id)}
                className="group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-white/5"
              >
                <span className={cx("flex h-8 w-8 items-center justify-center rounded-lg", meta.soft)}>
                  <Icon size={16} className={meta.text} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-white/75 group-hover:text-white">
                    {service.nom}
                  </span>
                  <span className="block text-[10px] text-white/30">
                    {ACTIVITE_LABELS[activiteAtelier(service)]}
                  </span>
                </span>
                <ChevronRight
                  size={14}
                  className="text-white/20 transition group-hover:translate-x-0.5 group-hover:text-white/50"
                />
              </button>
            );
          })}
          {visibleServices.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-3 text-[11px] leading-relaxed text-white/35">
              Aucun atelier n'est associé à ce compte. Contactez un administrateur.
            </div>
          ) : null}
        </div>

        {isGlobal ? (
          <div className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-3">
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

      <div className="relative z-10 border-t border-white/10 p-4">
        <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3.5">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-white/70">
            <ShieldCheck size={14} className="text-emerald-300" />
            Session sécurisée
          </div>
          <p className="mt-1.5 text-[10px] leading-relaxed text-white/35">
            {isAdmin
              ? "Privilèges administrateur sur tous les ateliers."
              : isGlobal
                ? `${ROLE_LABELS[user.role]} · tous les ateliers.`
                : `Périmètre limité à ${user.serviceNom ?? "votre atelier"}.`}
          </p>
        </div>
        <div className="mt-3 flex items-center justify-between px-1 text-[10px] text-white/25">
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

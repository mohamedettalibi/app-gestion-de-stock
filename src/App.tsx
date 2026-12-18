import { useEffect, useRef, useState } from "react";
import { Boxes, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { useAuth } from "./context/AuthContext";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { EquipmentPage } from "./pages/EquipmentPage";
import { ReparationsPage } from "./pages/ReparationsPage";
import { AdminPage } from "./pages/AdminPage";
import { AtelierPage } from "./pages/AtelierPage";
import { Sidebar } from "./components/Sidebar";
import { Topbar } from "./components/Topbar";
import { ChangePasswordModal } from "./components/ChangePasswordModal";
import { LoginReminderToast } from "./components/LoginReminderToast";
import { useSidebarState } from "./hooks/useSidebarState";
import { api } from "./lib/api";
import { shortServiceName } from "./lib/format";
import { roleHasGlobalScope } from "./types";
import type {
  AppView,
  EquipmentPreset,
  Reparation,
  ReparationPreset,
} from "./types";

const PAGE_TITLES: Record<AppView, string> = {
  dashboard: "Tableau de bord",
  equipment: "Gestion du matériel",
  reparations: "Suivi des réparations",
  admin: "Administration",
  atelier: "Atelier",
};

function Splash() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-night">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(600px 400px at 50% 40%, rgba(224,90,71,0.18), transparent 70%)",
        }}
      />
      <div className="relative flex flex-col items-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-500 text-white shadow-lg shadow-brand-500/25">
          <Boxes size={29} strokeWidth={2.2} />
        </div>
        <p className="mt-4 text-xl font-bold tracking-tight text-white">AtelierPro</p>
        <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.2em] text-white/35">
          Gestion de matériel & maintenance
        </p>
        <div className="mt-7 flex items-center gap-2 text-xs text-white/45">
          <Loader2 size={15} className="animate-spin" />
          Initialisation de la session…
        </div>
      </div>
    </div>
  );
}

function AuthenticatedApp() {
  const { user, services, refreshSession } = useAuth();
  const [view, setView] = useState<AppView>("dashboard");
  const [activeServiceId, setActiveServiceId] = useState<number | null>(null);
  const [equipmentPreset, setEquipmentPreset] = useState<EquipmentPreset>({});
  const [equipmentKey, setEquipmentKey] = useState(0);
  const [reparationPreset, setReparationPreset] = useState<ReparationPreset>({});
  const [reparationKey, setReparationKey] = useState(0);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const {
    isSidebarCollapsed,
    isMobileDrawerOpen,
    isTransitioning: isSidebarTransitioning,
    toggleSidebar,
    openSidebar,
    closeMobileDrawer,
  } = useSidebarState();
  const [urgentRepairs, setUrgentRepairs] = useState<Reparation[]>([]);
  const [reminderOpen, setReminderOpen] = useState(false);
  // Le rappel de connexion est affiché une seule fois par session utilisateur.
  const reminderCheckedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!user) {
      reminderCheckedFor.current = null;
      setReminderOpen(false);
      setUrgentRepairs([]);
      return;
    }
    if (user.mustChangePassword) return;
    const canRepair =
      roleHasGlobalScope(user.role) || user.serviceGestionReparation !== false;
    if (!canRepair) {
      setUrgentRepairs([]);
      setReminderOpen(false);
      return;
    }

    let active = true;
    const reminderKey = `atelier_login_reminder_shown_${user.id}`;
    const load = (allowReminder: boolean) => {
      api
        .listReparations({})
        .then((all) => {
          if (!active) return;
          const pending = all
            .filter(
              (item) =>
                item.situationActuelle === "INSTANCE" || item.situationActuelle === null,
            )
            .sort((a, b) => b.datePerception.localeCompare(a.datePerception));
          setUrgentRepairs(pending);
          if (pending.length === 0) {
            setReminderOpen(false);
            return;
          }
          if (!allowReminder || reminderCheckedFor.current === reminderKey) return;

          let alreadyShown = false;
          try {
            alreadyShown = window.sessionStorage.getItem(reminderKey) === "1";
          } catch {
            alreadyShown = false;
          }
          if (alreadyShown) {
            reminderCheckedFor.current = reminderKey;
            return;
          }
          try {
            window.sessionStorage.setItem(reminderKey, "1");
          } catch {
            // sessionStorage indisponible : le ref évite un double affichage.
          }
          reminderCheckedFor.current = reminderKey;
          setReminderOpen(true);
        })
        // Rappel informatif : une erreur réseau ne doit pas gêner la connexion.
        .catch(() => undefined);
    };

    load(true);
    const onDataChanged = () => load(false);
    window.addEventListener("atelierpro:data-changed", onDataChanged);
    return () => {
      active = false;
      window.removeEventListener("atelierpro:data-changed", onDataChanged);
    };
  }, [user]);

  useEffect(() => {
    if (user?.role !== "ADMIN" && view === "admin") {
      setView("dashboard");
    }
  }, [user?.role, view]);

  // Un atelier qui ne gère pas une activité n'a pas accès à la page associée.
  const canStock =
    roleHasGlobalScope(user?.role) || user?.serviceGestionStock !== false;
  const canRepair =
    roleHasGlobalScope(user?.role) || user?.serviceGestionReparation !== false;

  useEffect(() => {
    if (!canStock && view === "equipment") setView("dashboard");
    if (!canRepair && view === "reparations") setView("dashboard");
  }, [canStock, canRepair, view]);

  useEffect(() => {
    if (view !== "atelier" || activeServiceId == null) return;
    const service = services.find((item) => item.id === activeServiceId);
    if (!service) return;
    const hasStockAccess = canStock && service.gestionStock;
    const hasRepairAccess = canRepair && service.gestionReparation;
    if (!hasStockAccess && !hasRepairAccess) {
      setActiveServiceId(null);
      setView("dashboard");
    }
  }, [view, activeServiceId, services, canStock, canRepair]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [view]);

  if (!user) return <LoginPage />;

  // Tant que le mot de passe temporaire n'est pas remplacé, aucune page métier
  // n'est montée : cela évite les appels API refusés et force le changement.
  if (user.mustChangePassword) {
    return (
      <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-night px-4">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(620px 420px at 50% 40%, rgba(224,90,71,0.18), transparent 70%)",
          }}
        />
        <div className="relative w-full max-w-md rounded-3xl border border-white/10 bg-white/[0.04] p-7 text-center shadow-2xl backdrop-blur">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-500 text-white shadow-lg shadow-brand-500/25">
            <ShieldCheck size={28} strokeWidth={2.2} />
          </div>
          <h1 className="mt-5 text-xl font-bold tracking-tight text-white">
            Sécurisation du compte
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-white/55">
            Bonjour {user.nomComplet}. Votre mot de passe est temporaire : définissez
            un nouveau mot de passe pour accéder à AtelierPro.
          </p>
          <div className="mt-5 flex items-center justify-center gap-2 rounded-xl border border-amber-400/20 bg-amber-400/10 px-3.5 py-2.5 text-[11px] leading-relaxed text-amber-200">
            <KeyRound size={14} className="shrink-0" />
            Cette étape est obligatoire et ne peut pas être ignorée.
          </div>
        </div>

        <ChangePasswordModal
          open
          required
          onClose={() => undefined}
          onChanged={async () => {
            await refreshSession();
          }}
        />
      </div>
    );
  }

  const openEquipment = (preset: EquipmentPreset = {}) => {
    closeMobileDrawer();
    setEquipmentPreset(preset);
    setEquipmentKey((value) => value + 1);
    setView("equipment");
  };

  const openReparations = (preset: ReparationPreset = {}) => {
    closeMobileDrawer();
    setReparationPreset(preset);
    setReparationKey((value) => value + 1);
    setView("reparations");
  };

  const navigate = (nextView: AppView) => {
    closeMobileDrawer();
    if (nextView === "equipment") {
      setEquipmentPreset({});
      setEquipmentKey((value) => value + 1);
    }
    if (nextView === "reparations") {
      setReparationPreset({});
      setReparationKey((value) => value + 1);
    }
    if (nextView !== "atelier") {
      setActiveServiceId(null);
    }
    setView(nextView);
  };

  const openAtelier = (serviceId: number) => {
    const service = services.find((item) => item.id === serviceId);
    if (!service) return;
    const hasStockAccess = canStock && service.gestionStock;
    const hasRepairAccess = canRepair && service.gestionReparation;
    if (!hasStockAccess && !hasRepairAccess) return;
    closeMobileDrawer();
    setActiveServiceId(serviceId);
    setView("atelier");
  };

  const activeService =
    activeServiceId != null
      ? services.find((item) => item.id === activeServiceId) ?? null
      : null;
  const atelierTitle =
    activeService != null
      ? `Atelier ${shortServiceName(activeService.nom)}`
      : PAGE_TITLES.atelier;

  return (
    <div className="min-h-screen bg-surface-2">
      {isMobileDrawerOpen ? (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-[2px] lg:hidden"
          onClick={closeMobileDrawer}
          aria-hidden="true"
        />
      ) : null}
      <Sidebar
        user={user}
        services={services}
        view={view}
        activeServiceId={view === "atelier" ? activeServiceId : null}
        onNavigate={navigate}
        onOpenService={openAtelier}
        onClose={closeMobileDrawer}
        collapsed={isSidebarCollapsed}
        onToggle={toggleSidebar}
        transitioning={isSidebarTransitioning}
        mobileOpen={isMobileDrawerOpen}
      />
      <div
        className={`min-h-screen min-w-0 overflow-x-hidden transition-all duration-200 ease-in-out ${
          isSidebarCollapsed ? "lg:ml-[92px]" : "lg:ml-[264px]"
        }`}
      >
        <Topbar
          pageTitle={view === "atelier" ? atelierTitle : PAGE_TITLES[view]}
          breadcrumb={
            view === "atelier" && activeService
              ? ["Espace de travail", "Les Ateliers", atelierTitle]
              : view === "admin"
                ? ["Espace de travail", "Administration"]
                : view === "reparations"
                  ? ["Espace de travail", "Suivi des réparations"]
                  : undefined
          }
          onOpenPassword={() => setPasswordOpen(true)}
          onOpenEquipment={openEquipment}
          onOpenReparations={openReparations}
          onGoDashboard={() => navigate("dashboard")}
          notificationCount={urgentRepairs.length}
          pendingRepairs={urgentRepairs}
          sidebarCollapsed={isSidebarCollapsed}
          mobileDrawerOpen={isMobileDrawerOpen}
          sidebarTransitioning={isSidebarTransitioning}
          onOpenSidebar={openSidebar}
        />
        <main className="mx-auto w-full min-w-0 max-w-[1600px] overflow-x-hidden px-6 py-6 xl:px-8 xl:py-7">
          {view === "dashboard" ? (
            <DashboardPage
              onOpenEquipment={openEquipment}
              onOpenReparations={openReparations}
            />
          ) : null}
          {view === "equipment" ? (
            <EquipmentPage key={equipmentKey} preset={equipmentPreset} />
          ) : null}
          {view === "reparations" ? (
            <ReparationsPage key={reparationKey} preset={reparationPreset} />
          ) : null}
          {view === "admin" ? <AdminPage /> : null}
          {view === "atelier" ? (
            <AtelierPage
              key={activeServiceId ?? "none"}
              service={activeService}
              onBack={() => navigate("dashboard")}
            />
          ) : null}
        </main>
      </div>

      <ChangePasswordModal
        open={passwordOpen || Boolean(user?.mustChangePassword)}
        required={Boolean(user?.mustChangePassword)}
        onClose={() => {
          if (!user?.mustChangePassword) setPasswordOpen(false);
        }}
        onChanged={async () => {
          await refreshSession();
        }}
      />

      {reminderOpen && urgentRepairs.length > 0 ? (
        <LoginReminderToast
          repairs={urgentRepairs}
          onClose={() => setReminderOpen(false)}
          onView={() => {
            setReminderOpen(false);
            if (urgentRepairs.length === 1) {
              openReparations({ search: String(urgentRepairs[0].numeroOrdre) });
            } else {
              openReparations();
            }
          }}
        />
      ) : null}
    </div>
  );
}

export default function App() {
  const { user, loading } = useAuth();

  if (loading) return <Splash />;
  if (!user) return <LoginPage />;
  return <AuthenticatedApp />;
}

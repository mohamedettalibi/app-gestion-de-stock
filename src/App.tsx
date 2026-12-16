import { useEffect, useRef, useState } from "react";
import { Boxes, KeyRound, Loader2, ShieldCheck } from "lucide-react";
import { useAuth } from "./context/AuthContext";
import { LoginPage } from "./pages/LoginPage";
import { DashboardPage } from "./pages/DashboardPage";
import { EquipmentPage } from "./pages/EquipmentPage";
import { ReparationsPage } from "./pages/ReparationsPage";
import { AdminPage } from "./pages/AdminPage";
import { Sidebar } from "./components/Sidebar";
import { Topbar } from "./components/Topbar";
import { ChangePasswordModal } from "./components/ChangePasswordModal";
import { UrgentRepairsModal } from "./components/UrgentRepairsModal";
import { api } from "./lib/api";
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
};

function Splash() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-ink-950">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(600px 400px at 50% 40%, rgba(249,115,22,0.16), transparent 70%)",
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
  const [equipmentPreset, setEquipmentPreset] = useState<EquipmentPreset>({});
  const [equipmentKey, setEquipmentKey] = useState(0);
  const [reparationPreset, setReparationPreset] = useState<ReparationPreset>({});
  const [reparationKey, setReparationKey] = useState(0);
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [urgentRepairs, setUrgentRepairs] = useState<Reparation[]>([]);
  const [urgentOpen, setUrgentOpen] = useState(false);
  // Un seul rappel par ouverture de session (réinitialisé à la déconnexion).
  const urgentCheckedFor = useRef<number | null>(null);

  useEffect(() => {
    if (!user) {
      urgentCheckedFor.current = null;
      setUrgentOpen(false);
      return;
    }
    if (user.mustChangePassword) return;
    const canRepair =
      roleHasGlobalScope(user.role) || user.serviceGestionReparation !== false;
    if (!canRepair || urgentCheckedFor.current === user.id) return;
    urgentCheckedFor.current = user.id;

    Promise.all([
      api.listReparations({ priorite: "URGENTE" }),
      api.listReparations({ priorite: "CRITIQUE" }),
    ])
      .then(([urgentes, critiques]) => {
        const pending = [...critiques, ...urgentes]
          .filter((item) => item.statutReparation !== "EXPEDIE_RETOURNE")
          .sort((a, b) => {
            if (a.priorite !== b.priorite) {
              return a.priorite === "CRITIQUE" ? -1 : 1;
            }
            return b.dateReception.localeCompare(a.dateReception);
          });
        if (pending.length > 0) {
          setUrgentRepairs(pending);
          setUrgentOpen(true);
        }
      })
      // Rappel informatif : une erreur réseau ne doit pas gêner la connexion.
      .catch(() => undefined);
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
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [view]);

  if (!user) return <LoginPage />;

  // Tant que le mot de passe temporaire n'est pas remplacé, aucune page métier
  // n'est montée : cela évite les appels API refusés et force le changement.
  if (user.mustChangePassword) {
    return (
      <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-ink-950 px-4">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(620px 420px at 50% 40%, rgba(249,115,22,0.16), transparent 70%)",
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
    setEquipmentPreset(preset);
    setEquipmentKey((value) => value + 1);
    setView("equipment");
  };

  const openReparations = (preset: ReparationPreset = {}) => {
    setReparationPreset(preset);
    setReparationKey((value) => value + 1);
    setView("reparations");
  };

  const navigate = (nextView: AppView) => {
    if (nextView === "equipment") {
      setEquipmentPreset({});
      setEquipmentKey((value) => value + 1);
    }
    if (nextView === "reparations") {
      setReparationPreset({});
      setReparationKey((value) => value + 1);
    }
    setView(nextView);
  };

  return (
    <div className="min-h-screen bg-[#f5f6f8]">
      <Sidebar
        user={user}
        services={services}
        view={view}
        onNavigate={navigate}
        onOpenService={(serviceId) => {
          const service = services.find((item) => item.id === serviceId);
          // Un atelier sans stock mais avec réparations ouvre directement son suivi.
          if (service && !service.gestionStock && service.gestionReparation) {
            openReparations({ serviceId });
          } else {
            openEquipment({ serviceId });
          }
        }}
      />
      <div className="ml-[264px] min-h-screen">
        <Topbar pageTitle={PAGE_TITLES[view]} onOpenPassword={() => setPasswordOpen(true)} />
        <main className="mx-auto w-full max-w-[1600px] px-6 py-6 xl:px-8 xl:py-7">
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

      <UrgentRepairsModal
        open={urgentOpen}
        onClose={() => setUrgentOpen(false)}
        repairs={urgentRepairs}
        onViewAll={() => openReparations()}
      />
    </div>
  );
}

export default function App() {
  const { user, loading } = useAuth();

  if (loading) return <Splash />;
  if (!user) return <LoginPage />;
  return <AuthenticatedApp />;
}

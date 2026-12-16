import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  Boxes,
  CircleAlert,
  Database,
  Eye,
  EyeOff,
  Layers,
  LockKeyhole,
  ShieldCheck,
  UserRound,
  Wrench,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../lib/api";
import { Button, Input } from "../components/ui";

const ACTIVITES = [
  { nom: "Gestion de stock", icon: Boxes, color: "text-sky-300" },
  { nom: "Suivi des réparations", icon: Wrench, color: "text-violet-300" },
  { nom: "Stock + réparation", icon: Layers, color: "text-emerald-300" },
];

export function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!username.trim() || !password) {
      setError("Veuillez renseigner votre identifiant et votre mot de passe.");
      return;
    }

    setSubmitting(true);
    try {
      await login(username.trim(), password);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Connexion impossible. Vérifiez vos identifiants.",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen bg-ink-950">
      {/* Panneau de présentation */}
      <aside className="relative hidden w-[54%] flex-col justify-between overflow-hidden border-r border-white/10 p-12 lg:flex xl:p-16">
        <div
          className="pointer-events-none absolute inset-0 opacity-80"
          style={{
            background:
              "radial-gradient(700px 500px at 12% 0%, rgba(249,115,22,0.20), transparent 65%), radial-gradient(600px 600px at 95% 90%, rgba(14,165,233,0.16), transparent 60%)",
          }}
        />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,.8) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.8) 1px, transparent 1px)",
            backgroundSize: "44px 44px",
          }}
        />

        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-500 text-white shadow-lg shadow-brand-500/25">
            <Boxes size={24} strokeWidth={2.2} />
          </div>
          <div>
            <p className="text-lg font-bold tracking-tight text-white">AtelierPro</p>
            <p className="text-[11px] font-medium uppercase tracking-[0.18em] text-white/40">
              Gestion de matériel & maintenance
            </p>
          </div>
        </div>

        <div className="relative z-10 max-w-xl">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-semibold text-white/70">
            <Wrench size={13} className="text-brand-300" />
            Ateliers cloisonnés · Une seule source de vérité
          </div>
          <h1 className="mt-6 text-4xl font-bold leading-[1.1] tracking-tight text-white xl:text-5xl">
            Le parc matériel
            <br />
            <span className="bg-gradient-to-r from-brand-300 to-amber-200 bg-clip-text text-transparent">
              sous contrôle.
            </span>
          </h1>
          <p className="mt-5 max-w-lg text-sm leading-relaxed text-white/55">
            Suivez chaque équipement, de son entrée à sa sortie, avec un cloisonnement
            strict par atelier et une traçabilité complète des interventions.
          </p>

          <div className="mt-9 grid gap-2.5">
            {ACTIVITES.map((activite) => (
              <div
                key={activite.nom}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 backdrop-blur-sm"
              >
                <div className="flex items-center gap-3">
                  <activite.icon size={17} className={activite.color} />
                  <span className="text-sm font-medium text-white/85">{activite.nom}</span>
                </div>
                <span className="rounded-full bg-emerald-400/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
                  Inclus
                </span>
              </div>
            ))}
          </div>

          <div className="mt-8 grid grid-cols-2 gap-4 border-t border-white/10 pt-6">
            <div className="flex items-start gap-2.5">
              <ShieldCheck size={17} className="mt-0.5 text-brand-300" />
              <div>
                <p className="text-xs font-semibold text-white/80">Accès cloisonné</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-white/40">
                  Chaque utilisateur ne voit que son atelier.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <Database size={17} className="mt-0.5 text-brand-300" />
              <div>
                <p className="text-xs font-semibold text-white/80">Données locales</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-white/40">
                  Stockage local SQLite, sans service externe.
                </p>
              </div>
            </div>
          </div>
        </div>

        <div className="relative z-10 flex items-center gap-2 text-[11px] text-white/35">
          <LockKeyhole size={13} />
          Mots de passe hachés avec Argon2 · Session conservée en mémoire
        </div>
      </aside>

      {/* Formulaire */}
      <main className="relative flex flex-1 flex-col items-center justify-center bg-[#f5f6f8] px-5 py-10 sm:px-10">
        <div className="w-full max-w-[420px]">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-500 text-white">
              <Boxes size={22} />
            </div>
            <div>
              <p className="font-bold tracking-tight text-ink-950">AtelierPro</p>
              <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-ink-400">
                Gestion de matériel
              </p>
            </div>
          </div>

          <div className="card p-7 sm:p-8">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-ink-950 text-white">
              <LockKeyhole size={20} />
            </div>
            <h2 className="mt-5 text-2xl font-bold tracking-tight text-ink-950">
              Bienvenue
            </h2>
            <p className="mt-1.5 text-sm text-ink-500">
              Connectez-vous pour accéder à votre espace de gestion.
            </p>

            <form onSubmit={handleSubmit} className="mt-7 space-y-4">
              <Input
                label="Identifiant"
                placeholder="Votre identifiant"
                autoComplete="username"
                autoFocus
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                leadingIcon={<UserRound size={16} />}
                disabled={submitting}
              />

              <Input
                label="Mot de passe"
                type={showPassword ? "text" : "password"}
                placeholder="Votre mot de passe"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                leadingIcon={<LockKeyhole size={16} />}
                disabled={submitting}
                trailing={
                  <button
                    type="button"
                    onClick={() => setShowPassword((value) => !value)}
                    className="rounded-lg p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
                    aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                }
              />

              {error ? (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
                >
                  <CircleAlert size={17} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              ) : null}

              <Button
                type="submit"
                className="h-11 w-full"
                loading={submitting}
                rightIcon={!submitting ? <ArrowRight size={17} /> : undefined}
              >
                Se connecter
              </Button>
            </form>

            <p className="mt-5 text-center text-xs leading-relaxed text-ink-400">
              Mot de passe oublié ? Contactez votre administrateur pour une
              réinitialisation sécurisée.
            </p>
          </div>

          <div className="mt-6 flex items-center justify-between px-1 text-[11px] text-ink-400">
            <span>AtelierPro v1.0</span>
            <span className="flex items-center gap-1.5">
              <ShieldCheck size={12} />
              Session locale sécurisée
            </span>
          </div>
        </div>
      </main>
    </div>
  );
}

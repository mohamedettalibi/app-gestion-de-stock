import { useState, type FormEvent } from "react";
import {
  ArrowRight,
  Boxes,
  CircleAlert,
  Eye,
  EyeOff,
  Layers,
  LockKeyhole,
  UserRound,
  Wrench,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../lib/api";
import { Button, Input } from "../components/ui";

const MODULES = [
  {
    titre: "Gestion de stock",
    description: "Entrées, sorties et états du matériel.",
    icon: Boxes,
    tone: "bg-sky-400/10 text-sky-300",
  },
  {
    titre: "Suivi des réparations",
    description: "Dossiers, statuts et expéditions.",
    icon: Wrench,
    tone: "bg-violet-400/10 text-violet-300",
  },
  {
    titre: "Ateliers & activités",
    description: "Une organisation adaptée à chaque service.",
    icon: Layers,
    tone: "bg-emerald-400/10 text-emerald-300",
  },
];

function BrandMark({
  compact = false,
  onLight = false,
}: {
  compact?: boolean;
  onLight?: boolean;
}) {
  return (
    <div className="flex items-center gap-3">
      <img
        src="/icon.png"
        alt=""
        className={
          compact
            ? "h-10 w-10 rounded-xl"
            : "h-12 w-12 rounded-2xl shadow-lg shadow-black/20"
        }
      />
      <div>
        <p
          className={`font-bold tracking-tight ${
            compact ? "text-base" : "text-lg"
          } ${onLight ? "text-ink-950" : "text-white"}`}
        >
          AtelierPro
        </p>
        <p
          className={`text-[10px] font-semibold uppercase tracking-[0.18em] ${
            onLight ? "text-ink-400" : "text-white/40"
          }`}
        >
          Gestion de matériel
        </p>
      </div>
    </div>
  );
}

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
    <div className="min-h-screen bg-white lg:grid lg:grid-cols-[1.12fr_0.88fr]">
      {/* Panneau de présentation */}
      <aside className="relative hidden min-h-screen flex-col justify-between overflow-hidden bg-ink-950 p-12 lg:flex xl:p-16">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(900px 620px at 4% -8%, rgba(254,125,18,0.20), transparent 62%), radial-gradient(760px 680px at 108% 108%, rgba(14,165,233,0.14), transparent 64%)",
          }}
        />
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.045]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,.9) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.9) 1px, transparent 1px)",
            backgroundSize: "48px 48px",
          }}
        />
        <div className="pointer-events-none absolute -left-40 top-1/3 h-[420px] w-[420px] rounded-full bg-brand-500/10 blur-3xl" />

        <div className="relative z-10">
          <BrandMark />
        </div>

        <div className="relative z-10 max-w-2xl py-12">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5 text-[11px] font-medium text-white/60">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            Plateforme interne de gestion
          </div>

          <h1 className="mt-6 text-[2.65rem] font-bold leading-[1.08] tracking-tight text-white xl:text-[3.2rem]">
            La gestion du matériel
            <br />
            <span className="bg-gradient-to-r from-brand-300 via-amber-200 to-brand-400 bg-clip-text text-transparent">
              plus simple au quotidien.
            </span>
          </h1>
          <p className="mt-5 max-w-lg text-sm leading-relaxed text-white/55 xl:text-[15px]">
            Centralisez le suivi du stock, les dossiers de réparation et l'activité de
            vos ateliers dans une interface unique, claire et rapide.
          </p>

          <div className="mt-10 grid gap-3 sm:grid-cols-3">
            {MODULES.map((module) => (
              <div
                key={module.titre}
                className="rounded-2xl border border-white/10 bg-white/[0.045] p-4 backdrop-blur-sm transition hover:border-white/15 hover:bg-white/[0.07]"
              >
                <span
                  className={`flex h-9 w-9 items-center justify-center rounded-xl ${module.tone}`}
                >
                  <module.icon size={17} />
                </span>
                <p className="mt-3 text-[13px] font-semibold text-white/90">
                  {module.titre}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-white/40">
                  {module.description}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 flex items-center justify-between border-t border-white/10 pt-6 text-[11px] text-white/35">
          <span>© 2026 AtelierPro</span>
          <span>Version 1.0</span>
        </div>
      </aside>

      {/* Formulaire */}
      <main className="relative flex min-h-screen flex-col overflow-hidden bg-[#f6f7f9]">
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -right-24 -top-24 h-72 w-72 rounded-full bg-brand-200/30 blur-3xl" />
          <div className="absolute -bottom-20 -left-20 h-72 w-72 rounded-full bg-sky-200/20 blur-3xl" />
        </div>

        <div className="relative flex flex-1 flex-col items-center justify-center px-5 py-10 sm:px-10">
          <div className="w-full max-w-[430px] animate-fade-in">
            <div className="mb-8 flex items-center justify-between lg:hidden">
              <BrandMark compact onLight />
              <span className="rounded-full border border-ink-200 bg-white px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-ink-500">
                Espace interne
              </span>
            </div>

            <div className="overflow-hidden rounded-[26px] border border-white bg-white shadow-[0_24px_70px_-30px_rgba(13,17,25,0.35)]">
              <div className="h-1 w-full bg-gradient-to-r from-brand-500 via-brand-400 to-amber-300" />
              <div className="p-7 sm:p-9">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-brand-600">
                      <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
                      Espace interne
                    </div>
                    <h2 className="mt-3 text-[26px] font-bold leading-tight tracking-tight text-ink-950">
                      Connexion
                    </h2>
                    <p className="mt-1.5 text-sm leading-relaxed text-ink-500">
                      Saisissez vos identifiants pour accéder à votre espace de gestion.
                    </p>
                  </div>
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-ink-950 text-white shadow-lg shadow-ink-950/15">
                    <LockKeyhole size={19} />
                  </span>
                </div>

                <form onSubmit={handleSubmit} className="mt-7 space-y-4">
                  <Input
                    label="Identifiant"
                    placeholder="Votre identifiant"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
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
                        aria-label={
                          showPassword
                            ? "Masquer le mot de passe"
                            : "Afficher le mot de passe"
                        }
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
                    className="h-12 w-full rounded-xl text-sm shadow-lg shadow-brand-600/20"
                    loading={submitting}
                    rightIcon={!submitting ? <ArrowRight size={17} /> : undefined}
                  >
                    Se connecter
                  </Button>
                </form>

                <div className="mt-6 border-t border-ink-100 pt-5">
                  <p className="flex items-start gap-2 text-[11px] leading-relaxed text-ink-400">
                    <LockKeyhole size={13} className="mt-0.5 shrink-0 text-ink-300" />
                    <span>
                      Mot de passe oublié ? Contactez votre administrateur pour une
                      réinitialisation.
                    </span>
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-6 flex items-center justify-between px-1 text-[11px] text-ink-400">
              <span>AtelierPro v1.0</span>
              <span>Gestion de matériel & maintenance</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

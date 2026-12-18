import { useState, type FormEvent } from "react";
import {
  CircleAlert,
  Eye,
  EyeOff,
  Loader2,
  LockKeyhole,
  Settings,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { ApiError } from "../lib/api";
import { cx } from "../lib/format";
import { Input } from "../components/ui";

const REMEMBERED_USERNAME_KEY = "atelierpro_remembered_username";

function readRememberedUsername(): string {
  try {
    return window.localStorage.getItem(REMEMBERED_USERNAME_KEY) ?? "";
  } catch {
    return "";
  }
}

function saveRememberedUsername(username: string, remember: boolean) {
  try {
    if (remember) {
      window.localStorage.setItem(REMEMBERED_USERNAME_KEY, username);
    } else {
      window.localStorage.removeItem(REMEMBERED_USERNAME_KEY);
    }
  } catch {
    // Stockage local indisponible : la connexion reste possible.
  }
}

export function LoginPage() {
  const { login } = useAuth();
  const [username, setUsername] = useState(readRememberedUsername);
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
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
      saveRememberedUsername(username.trim(), remember);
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
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-surface-2 px-4 py-10">
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.045) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.045) 1px, transparent 1px)",
          backgroundSize: "36px 36px",
        }}
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(620px 420px at 50% 42%, rgba(55,65,78,0.28), transparent 72%)",
        }}
      />

      <main className="relative z-10 flex w-full max-w-[450px] flex-col items-center">
        <div className="w-full animate-fade-in overflow-hidden rounded-2xl border border-white/[0.09] bg-surface px-7 py-7 shadow-[0_28px_80px_-32px_rgba(0,0,0,0.85)] sm:px-8 sm:py-8">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white shadow-lg shadow-brand-500/25">
              <Settings size={22} strokeWidth={2.2} />
            </span>
            <div className="min-w-0">
              <p className="truncate text-[18px] font-bold leading-tight tracking-tight text-white">
                AtelierPro
              </p>
              <p className="mt-0.5 truncate text-[9px] font-semibold uppercase tracking-[0.12em] text-ink-400">
                Gestion de matériel &amp; réparations · v1.0.0
              </p>
            </div>
          </div>

          <div className="mt-5 border-t border-white/[0.08]" />

          <div className="mt-6">
            <h1 className="text-[26px] font-bold leading-tight tracking-tight text-white">
              Connexion
            </h1>
            <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-400">
              Accès intranet ateliers — Radar, Radio &amp; Informatique
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <Input
              label="Identifiant ou Email"
              placeholder="Ex : admin ou admin@atelier.pro"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              leadingIcon={<UserRound size={16} />}
              disabled={submitting}
              className="h-11 py-2.5 text-[12.5px]"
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
              className="h-11 py-2.5 pr-11 text-[12.5px]"
              trailing={
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="rounded-lg p-1.5 text-ink-400 transition hover:bg-white/[0.06] hover:text-ink-200"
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

            <div className="flex items-center justify-between gap-3 pt-0.5">
              <label className="flex cursor-pointer select-none items-center gap-2 text-[11.5px] font-medium text-ink-600">
                <input
                  type="checkbox"
                  checked={remember}
                  onChange={(event) => setRemember(event.target.checked)}
                  className="h-3.5 w-3.5 rounded border-white/20 bg-white/[0.06] accent-emerald-500"
                />
                Rester connecté
              </label>
              <button
                type="button"
                onClick={() => setForgotOpen((open) => !open)}
                aria-expanded={forgotOpen}
                className="text-[11.5px] font-medium text-ink-400 underline-offset-2 transition hover:text-ink-200 hover:underline"
              >
                Mot de passe oublié ?
              </button>
            </div>

            {forgotOpen ? (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-xl border border-sky-400/25 bg-sky-500/10 px-3.5 py-3 text-[11px] leading-relaxed text-sky-200"
              >
                <LockKeyhole size={14} className="mt-0.5 shrink-0" />
                <span className="min-w-0 flex-1">
                  Contactez votre administrateur pour obtenir une réinitialisation
                  sécurisée de votre mot de passe.
                </span>
                <button
                  type="button"
                  onClick={() => setForgotOpen(false)}
                  aria-label="Masquer l'aide de réinitialisation"
                  className="rounded p-0.5 text-sky-300/70 transition hover:bg-white/10 hover:text-white"
                >
                  <X size={13} />
                </button>
              </div>
            ) : null}

            {error ? (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-3 text-[12px] text-rose-200"
              >
                <CircleAlert size={16} className="mt-0.5 shrink-0" />
                <span className="min-w-0 break-words">{error}</span>
              </div>
            ) : null}

            <button
              type="submit"
              disabled={submitting}
              className={cx(
                "inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 text-sm font-semibold text-white shadow-lg shadow-brand-500/20 transition hover:bg-brand-600 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/25",
                submitting && "cursor-not-allowed opacity-70",
              )}
            >
              {submitting ? (
                <Loader2 size={17} className="animate-spin" />
              ) : (
                <LockKeyhole size={16} />
              )}
              Se connecter
            </button>
          </form>
        </div>

        <div className="mt-7 flex flex-col items-center gap-2.5 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-1 text-[10.5px] font-medium text-emerald-300">
            <ShieldCheck size={12} />
            Connexion sécurisée · Chiffrement SSL
          </span>
          <p className="text-[10.5px] text-ink-400/75">
            © 2026 AtelierPro — Plateforme interne d'ateliers techniques · v1.0.0
          </p>
        </div>
      </main>
    </div>
  );
}

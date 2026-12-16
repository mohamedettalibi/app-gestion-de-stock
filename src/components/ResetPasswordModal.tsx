import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { api, ApiError } from "../lib/api";
import type { AuthUser } from "../types";
import { Button, Input, Modal, Toggle } from "./ui";
import { useToast } from "./ToastProvider";

export function ResetPasswordModal({
  open,
  onClose,
  target,
}: {
  open: boolean;
  onClose: () => void;
  target: AuthUser | null;
}) {
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPassword("");
    setConfirmPassword("");
    setMustChangePassword(true);
    setShowPassword(false);
    setError(null);
    setSubmitting(false);
  }, [open, target]);

  if (!target) return null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError("Le nouveau mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    if (password !== confirmPassword) {
      setError("La confirmation ne correspond pas au nouveau mot de passe.");
      return;
    }

    setSubmitting(true);
    try {
      await api.resetPassword(target.id, password, mustChangePassword);
      toast.success(
        mustChangePassword
          ? `Le mot de passe de « ${target.username} » a été changé. Un nouveau changement sera exigé à sa prochaine connexion.`
          : `Le mot de passe de « ${target.username} » a été changé. Le titulaire peut se connecter immédiatement.`,
      );
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Réinitialisation impossible.");
    } finally {
      setSubmitting(false);
    }
  };

  const toggle = (
    <button
      type="button"
      onClick={() => setShowPassword((value) => !value)}
      className="rounded-lg p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
      aria-label={showPassword ? "Masquer" : "Afficher"}
    >
      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
    </button>
  );

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Changer le mot de passe"
      subtitle={`Compte @${target.username} · ${target.nomComplet}`}
      icon={<KeyRound size={19} />}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Annuler
          </Button>
          <Button type="submit" form="reset-password-form" loading={submitting}>
            Enregistrer
          </Button>
        </>
      }
    >
      <form id="reset-password-form" onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-[11px] leading-relaxed text-amber-800">
          {mustChangePassword
            ? "Communiquez le nouveau mot de passe au titulaire par un canal sécurisé. Le compte est déverrouillé et le titulaire devra le changer à sa prochaine connexion. L'opération est enregistrée dans le journal d'audit."
            : "Communiquez le nouveau mot de passe au titulaire par un canal sécurisé. Le compte est déverrouillé et le titulaire pourra se connecter directement avec ce mot de passe. L'opération est enregistrée dans le journal d'audit."}
        </div>
        <Input
          label="Nouveau mot de passe"
          type={showPassword ? "text" : "password"}
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="new-password"
          hint="8 caractères minimum."
          trailing={toggle}
        />
        <Input
          label="Confirmer le mot de passe"
          type={showPassword ? "text" : "password"}
          required
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          autoComplete="new-password"
        />
        <Toggle
          checked={mustChangePassword}
          onChange={setMustChangePassword}
          label="Changement obligatoire à la prochaine connexion"
          description="Recommandé après un mot de passe communiqué par un administrateur. Désactivez cette option pour autoriser une connexion immédiate."
        />
        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
          >
            {error}
          </div>
        ) : null}
      </form>
    </Modal>
  );
}

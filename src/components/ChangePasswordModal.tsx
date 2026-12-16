import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, KeyRound } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { Button, Input, Modal } from "./ui";
import { useToast } from "./ToastProvider";

export function ChangePasswordModal({
  open,
  onClose,
  required = false,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  /** Mode forcé après une réinitialisation ou pour le compte initial. */
  required?: boolean;
  onChanged?: () => void | Promise<void>;
}) {
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setError(null);
    setSubmitting(false);
  }, [open]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (newPassword.length < 8) {
      setError("Le nouveau mot de passe doit contenir au moins 8 caractères.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("La confirmation ne correspond pas au nouveau mot de passe.");
      return;
    }
    if (newPassword === currentPassword) {
      setError("Le nouveau mot de passe doit être différent de l'actuel.");
      return;
    }

    setSubmitting(true);
    try {
      await api.changeOwnPassword(currentPassword, newPassword);
      await onChanged?.();
      toast.success(
        required
          ? "Mot de passe modifié. Vous pouvez maintenant utiliser l'application."
          : "Votre mot de passe a été mis à jour.",
      );
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Modification impossible.");
    } finally {
      setSubmitting(false);
    }
  };

  const visibilityToggle = (
    <button
      type="button"
      onClick={() => setShowPassword((value) => !value)}
      className="rounded-lg p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
      aria-label={showPassword ? "Masquer les mots de passe" : "Afficher les mots de passe"}
    >
      {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
    </button>
  );

  // En mode obligatoire, la modale ne peut être fermée ni par Échap ni par un
  // clic sur l'arrière-plan.
  const dismiss = required ? () => {} : onClose;

  return (
    <Modal
      open={open}
      onClose={dismiss}
      title={required ? "Changement de mot de passe obligatoire" : "Modifier mon mot de passe"}
      subtitle={
        required
          ? "Votre mot de passe actuel est temporaire. Définissez un nouveau mot de passe pour accéder à l'application."
          : "Le nouveau mot de passe doit contenir au moins 8 caractères."
      }
      icon={<KeyRound size={19} />}
      size="md"
      hideClose={required}
      footer={
        <>
          {required ? null : (
            <Button variant="secondary" onClick={onClose} disabled={submitting}>
              Annuler
            </Button>
          )}
          <Button type="submit" form="change-password-form" loading={submitting}>
            {required ? "Définir le nouveau mot de passe" : "Mettre à jour"}
          </Button>
        </>
      }
    >
      <form id="change-password-form" onSubmit={handleSubmit} className="space-y-4">
        {required ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-[11px] leading-relaxed text-amber-800">
            Pour des raisons de sécurité, ce changement est obligatoire avant toute
            consultation ou modification des données.
          </div>
        ) : null}
        <Input
          label="Mot de passe actuel"
          type={showPassword ? "text" : "password"}
          autoComplete="current-password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          required
          disabled={submitting}
          trailing={visibilityToggle}
        />
        <Input
          label="Nouveau mot de passe"
          type={showPassword ? "text" : "password"}
          autoComplete="new-password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          required
          disabled={submitting}
          hint="8 caractères minimum. Évitez les mots de passe réutilisés."
        />
        <Input
          label="Confirmer le nouveau mot de passe"
          type={showPassword ? "text" : "password"}
          autoComplete="new-password"
          value={confirmPassword}
          onChange={(event) => setConfirmPassword(event.target.value)}
          required
          disabled={submitting}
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

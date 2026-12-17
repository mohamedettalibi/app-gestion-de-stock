import { useEffect, useState, type FormEvent } from "react";
import { Eye, EyeOff, ShieldCheck, UserPlus } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { formatDateTime } from "../lib/format";
import { ROLE_DESCRIPTIONS } from "../types";
import type { AuthUser, Role, Service } from "../types";
import { Button, Input, Modal, Select, Toggle } from "./ui";
import { useToast } from "./ToastProvider";

interface UserFormModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: (user: AuthUser) => void;
  target: AuthUser | null;
  services: Service[];
}

export function UserFormModal({
  open,
  onClose,
  onSaved,
  target,
  services,
}: UserFormModalProps) {
  const toast = useToast();
  const [username, setUsername] = useState("");
  const [nomComplet, setNomComplet] = useState("");
  const [role, setRole] = useState<Role>("USER");
  const [serviceId, setServiceId] = useState("");
  const [actif, setActif] = useState(true);
  const [mustChangePassword, setMustChangePassword] = useState(true);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setUsername(target?.username ?? "");
    setNomComplet(target?.nomComplet ?? "");
    setRole(target?.role ?? "USER");
    setServiceId(
      target?.serviceId ? String(target.serviceId) : target ? "" : services[0] ? String(services[0].id) : "",
    );
    setActif(target?.actif ?? true);
    setMustChangePassword(target?.mustChangePassword ?? true);
    setPassword("");
    setConfirmPassword("");
    setShowPassword(false);
    setError(null);
    setSubmitting(false);
  }, [open, target, services]);

  const handleRoleChange = (nextRole: Role) => {
    setRole(nextRole);
    if (nextRole === "USER" && !serviceId && services[0]) {
      setServiceId(String(services[0].id));
    } else if (nextRole !== "USER") {
      // Les rôles globaux (administrateur, manager, consultation) ne sont pas
      // cloisonnés : aucun atelier n'est imposé.
      setServiceId("");
    }
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (role === "USER" && !serviceId) {
      setError("Un utilisateur standard doit être affecté à un atelier.");
      return;
    }
    if (!target) {
      if (password.length < 8) {
        setError("Le mot de passe initial doit contenir au moins 8 caractères.");
        return;
      }
      if (password !== confirmPassword) {
        setError("La confirmation du mot de passe ne correspond pas.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const saved = target
        ? await api.updateUser({
            id: target.id,
            username: username.trim(),
            nomComplet: nomComplet.trim(),
            role,
            serviceId: serviceId ? Number(serviceId) : null,
            actif,
          })
        : await api.createUser({
            username: username.trim(),
            nomComplet: nomComplet.trim(),
            password,
            role,
            serviceId: serviceId ? Number(serviceId) : null,
            actif,
            mustChangePassword,
          });

      toast.success(
        target
          ? `Le compte « ${saved.username} » a été mis à jour.`
          : `Le compte « ${saved.username} » a été créé.`,
      );
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Enregistrement impossible.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={target ? "Modifier le compte" : "Créer un compte utilisateur"}
      subtitle={
        target
          ? `Compte @${target.username} · créé le ${formatDateTime(target.createdAt)}`
          : "Le compte pourra se connecter immédiatement après sa création."
      }
      icon={target ? <ShieldCheck size={19} /> : <UserPlus size={19} />}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Annuler
          </Button>
          <Button type="submit" form="user-form" loading={submitting}>
            {target ? "Enregistrer les modifications" : "Créer le compte"}
          </Button>
        </>
      }
    >
      <form id="user-form" onSubmit={handleSubmit} className="space-y-5">
        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
          >
            {error}
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Identifiant"
            required
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="Ex. j.dupont"
            autoComplete="off"
            hint="3 à 32 caractères : lettres, chiffres, . _ -"
          />
          <Input
            label="Nom complet"
            required
            value={nomComplet}
            onChange={(event) => setNomComplet(event.target.value)}
            placeholder="Ex. Jean Dupont"
            autoComplete="off"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="Rôle"
            required
            value={role}
            onChange={(event) => handleRoleChange(event.target.value as Role)}
          >
            <option value="USER">Utilisateur</option>
            {target?.role === "MANAGER" ? (
              <option value="MANAGER">Manager (compte existant)</option>
            ) : null}
            <option value="DASHBOARD">Vue tableau de bord</option>
            <option value="ADMIN">Administrateur</option>
          </Select>
          <Select
            label="Atelier affecté"
            required={role === "USER"}
            value={serviceId}
            onChange={(event) => setServiceId(event.target.value)}
            hint={
              role === "USER"
                ? "Obligatoire : cloisonne l'accès au matériel de cet atelier."
                : "Optionnel : ce rôle conserve un accès global à tous les ateliers."
            }
          >
            <option value="">Aucun atelier (accès global)</option>
            {services.map((service) => (
              <option key={service.id} value={service.id}>
                {service.nom}
              </option>
            ))}
          </Select>
        </div>

        <p className="rounded-xl border border-ink-100 bg-ink-50/60 px-3.5 py-2.5 text-[11px] leading-relaxed text-ink-500">
          {ROLE_DESCRIPTIONS[role]}
        </p>

        {!target ? (
          <div className="grid gap-4 rounded-xl border border-ink-100 bg-ink-50/50 p-4 sm:grid-cols-2">
            <Input
              label="Mot de passe initial"
              type={showPassword ? "text" : "password"}
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="new-password"
              hint={
                mustChangePassword
                  ? "8 caractères minimum. Un changement sera exigé à la première connexion."
                  : "8 caractères minimum. Le titulaire pourra se connecter directement."
              }
              trailing={
                <button
                  type="button"
                  onClick={() => setShowPassword((value) => !value)}
                  className="rounded-lg p-1.5 text-ink-400 hover:bg-ink-100 hover:text-ink-700"
                  aria-label={showPassword ? "Masquer" : "Afficher"}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              }
            />
            <Input
              label="Confirmer le mot de passe"
              type={showPassword ? "text" : "password"}
              required
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              autoComplete="new-password"
            />
            <div className="sm:col-span-2">
              <Toggle
                checked={mustChangePassword}
                onChange={setMustChangePassword}
                label="Changement de mot de passe obligatoire"
                description="Le titulaire devra définir un nouveau mot de passe à sa première connexion. Recommandé pour tout mot de passe communiqué par un administrateur."
              />
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-ink-100 bg-ink-50/50 px-4 py-3 text-[11px] leading-relaxed text-ink-500">
            Le mot de passe n'est pas modifié depuis ce formulaire. Utilisez l'action
            « Réinitialiser le mot de passe » depuis la liste des comptes.
          </div>
        )}

        <div className="rounded-xl border border-ink-100 p-4">
          <Toggle
            checked={actif}
            onChange={setActif}
            label="Compte actif"
            description="Un compte inactif ne peut pas se connecter et perd immédiatement sa session."
          />
        </div>
      </form>
    </Modal>
  );
}

import { useEffect, useState, type FormEvent } from "react";
import { Boxes, ClipboardList, Layers, Plus, Store } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, ApiError } from "../lib/api";
import {
  ACTIVITE_LABELS,
  activiteAtelier,
  type ActiviteAtelier,
  type CreateServicePayload,
} from "../types";
import { Badge, Button, Input, Modal, Select, Textarea } from "../components/ui";
import { useToast } from "../components/ToastProvider";

const ACTIVITE_ICONS = {
  STOCK: Boxes,
  REPARATION: ClipboardList,
  MIXTE: Layers,
} as const;

const ACTIVITE_TONES = {
  STOCK: "sky",
  REPARATION: "amber",
  MIXTE: "emerald",
} as const;

function ServiceFormModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const { refreshServices } = useAuth();
  const toast = useToast();
  const [nom, setNom] = useState("");
  const [description, setDescription] = useState("");
  const [activite, setActivite] = useState<ActiviteAtelier>("MIXTE");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setNom("");
    setDescription("");
    setActivite("MIXTE");
    setError(null);
    setSubmitting(false);
  }, [open]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (nom.trim().length < 2) {
      setError("Le nom de l'atelier doit contenir au moins 2 caractères.");
      return;
    }

    const payload: CreateServicePayload = {
      nom: nom.trim(),
      description: description.trim(),
      gestionStock: activite !== "REPARATION",
      gestionReparation: activite !== "STOCK",
    };

    setSubmitting(true);
    try {
      const created = await api.createService(payload);
      await refreshServices();
      toast.success(
        `L'atelier « ${created.nom} » a été créé (${ACTIVITE_LABELS[
          activiteAtelier(created)
        ].toLowerCase()}).`,
      );
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Création impossible.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Nouvel atelier"
      subtitle="Nom, description et activité prise en charge par l'atelier"
      icon={<Store size={19} />}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Annuler
          </Button>
          <Button
            type="submit"
            form="service-form"
            loading={submitting}
            leftIcon={<Plus size={16} />}
          >
            Créer l'atelier
          </Button>
        </>
      }
    >
      <form id="service-form" onSubmit={handleSubmit} className="space-y-5">
        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
          >
            {error}
          </div>
        ) : null}

        <Input
          label="Nom de l'atelier"
          required
          maxLength={120}
          placeholder="Ex. Atelier Maintenance"
          value={nom}
          onChange={(event) => setNom(event.target.value)}
          hint="Le nom doit être unique (2 à 120 caractères)."
        />

        <Select
          label="Activité de l'atelier"
          required
          value={activite}
          onChange={(event) => setActivite(event.target.value as ActiviteAtelier)}
          hint="Ce choix détermine les modules accessibles aux utilisateurs de l'atelier."
        >
          <option value="STOCK">Gestion de stock</option>
          <option value="REPARATION">Réparation</option>
          <option value="MIXTE">Gestion de stock + réparation</option>
        </Select>

        <Textarea
          label="Description"
          maxLength={300}
          placeholder="Rôle de l'atelier, périmètre, remarques…"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          hint="Facultatif, 300 caractères maximum."
        />
      </form>
    </Modal>
  );
}

export function ServicesTab({ refreshSignal = 0 }: { refreshSignal?: number }) {
  const { services, refreshServices } = useAuth();
  const [formOpen, setFormOpen] = useState(false);

  useEffect(() => {
    if (refreshSignal <= 0) return;
    void refreshServices();
  }, [refreshSignal, refreshServices]);

  return (
    <div className="space-y-4">
      <div className="card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900">
            <Store size={16} className="text-brand-600" />
            Ateliers et activités
          </h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-ink-500">
            Ajoutez un atelier et choisissez s'il gère le stock, les réparations ou les
            deux. Les utilisateurs affectés ne voient que les modules correspondants.
          </p>
        </div>
        <Button leftIcon={<Plus size={16} />} onClick={() => setFormOpen(true)}>
          Nouvel atelier
        </Button>
      </div>

      {services.length === 0 ? (
        <div className="card px-6 py-12 text-center">
          <Store size={28} className="mx-auto text-ink-300" />
          <h3 className="mt-3 text-sm font-bold text-ink-900">Aucun atelier</h3>
          <p className="mt-1 text-xs text-ink-500">
            Créez le premier atelier pour pouvoir y affecter des utilisateurs.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {services.map((service) => {
            const activite = activiteAtelier(service);
            const Icon = ACTIVITE_ICONS[activite];
            return (
              <article key={service.id} className="card flex flex-col gap-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-night text-white">
                      <Icon size={17} />
                    </span>
                    <div className="min-w-0">
                      <h3 className="truncate text-sm font-bold text-ink-900">{service.nom}</h3>
                      <p className="text-[11px] text-ink-400">Atelier #{service.id}</p>
                    </div>
                  </div>
                  <Badge tone={ACTIVITE_TONES[activite]} dot={false}>
                    {ACTIVITE_LABELS[activite]}
                  </Badge>
                </div>
                <p className="min-h-[2.5rem] text-xs leading-relaxed text-ink-500">
                  {service.description || "Aucune description."}
                </p>
                <div className="flex flex-wrap gap-1.5 border-t border-ink-100 pt-3">
                  {service.gestionStock ? (
                    <Badge tone="sky" dot={false}>
                      <Boxes size={11} /> Stock
                    </Badge>
                  ) : null}
                  {service.gestionReparation ? (
                    <Badge tone="amber" dot={false}>
                      <ClipboardList size={11} /> Réparation
                    </Badge>
                  ) : null}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ServiceFormModal open={formOpen} onClose={() => setFormOpen(false)} />
    </div>
  );
}

import { useEffect, useState, type FormEvent } from "react";
import { CalendarDays, Info, Wrench } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { formatDate } from "../lib/format";
import type { Equipement, EquipementEtat } from "../types";
import { ETATS } from "../types";
import {
  Badge,
  Button,
  EtatBadge,
  Input,
  Modal,
  Select,
  Textarea,
} from "./ui";
import { useToast } from "./ToastProvider";

export function InterventionModal({
  open,
  onClose,
  onSaved,
  equipment,
}: {
  open: boolean;
  onClose: () => void;
  onSaved: (equipement: Equipement) => void;
  equipment: Equipement | null;
}) {
  const toast = useToast();
  const [etat, setEtat] = useState<EquipementEtat>("En attente");
  const [dateSortie, setDateSortie] = useState("");
  const [technicien, setTechnicien] = useState("");
  const [observation, setObservation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open || !equipment) return;
    setEtat(equipment.etatMateriel);
    setDateSortie(equipment.dateSortie ?? "");
    setTechnicien(equipment.technicienResponsable);
    setObservation(equipment.observation ?? "");
    setError(null);
    setSubmitting(false);
  }, [open, equipment]);

  if (!equipment) return null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!technicien.trim()) {
      setError("Le technicien responsable est obligatoire.");
      return;
    }
    if (dateSortie && dateSortie < equipment.dateEntree) {
      setError("La date de sortie ne peut pas précéder la date d'entrée.");
      return;
    }

    setSubmitting(true);
    try {
      const saved = await api.updateIntervention({
        id: equipment.id,
        etatMateriel: etat,
        dateSortie: dateSortie || null,
        technicienResponsable: technicien.trim(),
        observation: observation.trim() || null,
      });
      toast.success(`L'intervention sur « ${saved.nomMateriel} » a été enregistrée.`);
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
      title="Mettre à jour l'intervention"
      subtitle={`${equipment.nomMateriel} · ${equipment.serviceNom}`}
      icon={<Wrench size={19} />}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Annuler
          </Button>
          <Button
            type="submit"
            form="intervention-form"
            loading={submitting}
            leftIcon={<Wrench size={15} />}
          >
            Enregistrer l'intervention
          </Button>
        </>
      }
    >
      <form id="intervention-form" onSubmit={handleSubmit} className="space-y-5">
        <div className="rounded-xl border border-ink-100 bg-ink-50/60 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="slate" dot={false}>
              N° {equipment.numeroReparation}
            </Badge>
            <EtatBadge etat={equipment.etatMateriel} />
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 text-[11px] text-ink-500">
            <div>
              <span className="block text-[9px] font-semibold uppercase tracking-wide text-ink-400">
                Référence / série
              </span>
              <span className="mt-0.5 block font-medium text-ink-700">
                {equipment.reference} · {equipment.numeroSerie}
              </span>
            </div>
            <div>
              <span className="block text-[9px] font-semibold uppercase tracking-wide text-ink-400">
                Entrée dans l'atelier
              </span>
              <span className="mt-0.5 block font-medium text-ink-700">
                {formatDate(equipment.dateEntree)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-start gap-2.5 rounded-xl border border-sky-100 bg-sky-50 px-3.5 py-3 text-xs text-sky-800">
          <Info size={16} className="mt-0.5 shrink-0" />
          <p className="leading-relaxed">
            Vous pouvez uniquement renseigner l'état, la date de sortie, le technicien et
            l'observation.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Select
            label="État du matériel"
            required
            value={etat}
            onChange={(event) => setEtat(event.target.value as EquipementEtat)}
          >
            {ETATS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
          <Input
            label="Date de sortie"
            type="date"
            value={dateSortie}
            min={equipment.dateEntree}
            onChange={(event) => setDateSortie(event.target.value)}
            leadingIcon={<CalendarDays size={15} />}
          />
          <div className="sm:col-span-2">
            <Input
              label="Technicien responsable"
              required
              value={technicien}
              onChange={(event) => setTechnicien(event.target.value)}
              placeholder="Nom du technicien"
            />
          </div>
          <div className="sm:col-span-2">
            <Textarea
              label="Observation"
              value={observation}
              onChange={(event) => setObservation(event.target.value)}
              placeholder="Diagnostic, actions réalisées, pièces remplacées…"
              maxLength={2000}
              hint="2 000 caractères maximum."
            />
          </div>
        </div>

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

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  CalendarDays,
  ClipboardList,
  FileText,
  Hash,
  Save,
  Wrench,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { todayIso } from "../lib/format";
import {
  REPARATION_NATURES,
  REPARATION_NATURE_LABELS,
  REPARATION_SITUATIONS,
  REPARATION_SITUATION_LABELS,
  type Reparation,
  type ReparationNature,
  type ReparationPayload,
  type ReparationSituation,
  type Service,
} from "../types";
import { Button, Input, Modal, Select, Textarea } from "./ui";
import { useToast } from "./ToastProvider";

interface ReparationFormModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: (reparation: Reparation) => void;
  reparation: Reparation | null;
  services: Service[];
  defaultServiceId?: number | null;
  canChooseService: boolean;
}

interface FormState {
  serviceId: string;
  numeroOrdre: string;
  datePerception: string;
  reference: string;
  numeroFicheArrivee: string;
  designationMateriel: string;
  numeroSerie: string;
  unite: string;
  panneSignalee: string;
  diagnosticInterne: string;
  natureIntervention: "" | ReparationNature;
  numeroFicheDiagnostic: string;
  dateEnvoi: string;
  situationActuelle: "" | ReparationSituation;
  dateReversement: string;
  referenceReversement: string;
  observation: string;
}

function emptyState(serviceId?: number | null): FormState {
  return {
    serviceId: serviceId ? String(serviceId) : "",
    numeroOrdre: "",
    datePerception: todayIso(),
    reference: "",
    numeroFicheArrivee: "",
    designationMateriel: "",
    numeroSerie: "",
    unite: "",
    panneSignalee: "",
    diagnosticInterne: "",
    natureIntervention: "",
    numeroFicheDiagnostic: "",
    dateEnvoi: "",
    situationActuelle: "",
    dateReversement: "",
    referenceReversement: "",
    observation: "",
  };
}

function fromReparation(reparation: Reparation): FormState {
  return {
    serviceId: String(reparation.serviceId),
    numeroOrdre: String(reparation.numeroOrdre),
    datePerception: reparation.datePerception,
    reference: reparation.reference,
    numeroFicheArrivee: reparation.numeroFicheArrivee,
    designationMateriel: reparation.designationMateriel,
    numeroSerie: reparation.numeroSerie,
    unite: reparation.unite,
    panneSignalee: reparation.panneSignalee,
    diagnosticInterne: reparation.diagnosticInterne,
    natureIntervention: reparation.natureIntervention ?? "",
    numeroFicheDiagnostic: reparation.numeroFicheDiagnostic,
    dateEnvoi: reparation.dateEnvoi ?? "",
    situationActuelle: reparation.situationActuelle ?? "",
    dateReversement: reparation.dateReversement ?? "",
    referenceReversement: reparation.referenceReversement,
    observation: reparation.observation,
  };
}

function Section({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Wrench;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="rounded-xl border border-ink-100 bg-surface p-4">
      <div className="mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.12em] text-ink-500">
        <Icon size={14} className="text-brand-500" />
        {title}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
    </section>
  );
}

export function ReparationFormModal({
  open,
  onClose,
  onSaved,
  reparation,
  services,
  defaultServiceId,
  canChooseService,
}: ReparationFormModalProps) {
  const toast = useToast();
  const [form, setForm] = useState<FormState>(emptyState(defaultServiceId));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isEdit = Boolean(reparation);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setForm(
      reparation
        ? fromReparation(reparation)
        : emptyState(defaultServiceId ?? (services[0]?.id ?? null)),
    );
  }, [open, reparation, defaultServiceId, services]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const serviceId = Number(form.serviceId) || 0;
    if (!serviceId) {
      setError("Sélectionnez un atelier.");
      return;
    }
    if (!form.datePerception) {
      setError("La date de perception est obligatoire.");
      return;
    }
    if (!form.designationMateriel.trim()) {
      setError("La désignation du matériel est obligatoire.");
      return;
    }
    let numeroOrdre: number | null = null;
    if (form.numeroOrdre.trim()) {
      const parsed = Number(form.numeroOrdre);
      if (!Number.isInteger(parsed) || parsed < 1) {
        setError("Le n° d'ordre doit être un entier supérieur ou égal à 1.");
        return;
      }
      numeroOrdre = parsed;
    }

    const payload: ReparationPayload = {
      id: reparation?.id ?? null,
      serviceId,
      numeroOrdre,
      datePerception: form.datePerception,
      reference: form.reference.trim(),
      numeroFicheArrivee: form.numeroFicheArrivee.trim(),
      designationMateriel: form.designationMateriel.trim(),
      numeroSerie: form.numeroSerie.trim(),
      unite: form.unite.trim(),
      panneSignalee: form.panneSignalee.trim(),
      diagnosticInterne: form.diagnosticInterne.trim(),
      natureIntervention: form.natureIntervention || null,
      numeroFicheDiagnostic: form.numeroFicheDiagnostic.trim(),
      dateEnvoi: form.dateEnvoi || null,
      situationActuelle: form.situationActuelle || null,
      dateReversement: form.dateReversement || null,
      referenceReversement: form.referenceReversement.trim(),
      observation: form.observation.trim(),
    };

    setSaving(true);
    try {
      const saved = isEdit
        ? await api.updateReparation(payload)
        : await api.createReparation(payload);
      toast.success(
        isEdit
          ? `Le dossier n° ordre ${saved.numeroOrdre} a été mis à jour.`
          : `Le dossier n° ordre ${saved.numeroOrdre} a été enregistré.`,
      );
      onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Enregistrement impossible.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="3xl"
      icon={<ClipboardList size={19} />}
      title={isEdit ? "Modifier la réparation" : "Nouvelle réparation"}
      subtitle={
        isEdit
          ? `Dossier n° ordre ${reparation?.numeroOrdre} · ${reparation?.designationMateriel}`
          : "Saisie alignée sur le modèle officiel de suivi des réparations."
      }
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button
            type="submit"
            form="reparation-form"
            loading={saving}
            leftIcon={<Save size={15} />}
          >
            {isEdit ? "Enregistrer" : "Créer le dossier"}
          </Button>
        </>
      }
    >
      <form id="reparation-form" onSubmit={handleSubmit} className="space-y-4">
        {error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            {error}
          </div>
        ) : null}

        <Section icon={FileText} title="Identification & réception">
          <Select
            label="Atelier"
            required
            value={form.serviceId}
            disabled={!canChooseService || isEdit}
            onChange={(event) => update("serviceId", event.target.value)}
          >
            <option value="">Sélectionner un atelier</option>
            {services.map((service) => (
              <option key={service.id} value={service.id}>
                {service.nom}
              </option>
            ))}
          </Select>
          <Input
            label="N°ORDRE"
            type="number"
            min={1}
            value={form.numeroOrdre}
            placeholder="Auto si vide"
            onChange={(event) => update("numeroOrdre", event.target.value)}
            leadingIcon={<Hash size={15} />}
            hint="Unique par atelier · auto-généré s'il est laissé vide."
          />
          <Input
            label="DATE PERCEPTION"
            type="date"
            required
            value={form.datePerception}
            onChange={(event) => update("datePerception", event.target.value)}
            leadingIcon={<CalendarDays size={15} />}
          />
          <Input
            label="REFERENCE"
            value={form.reference}
            maxLength={150}
            onChange={(event) => update("reference", event.target.value)}
          />
          <Input
            label="N° FICHE ARRIVEE"
            value={form.numeroFicheArrivee}
            maxLength={150}
            onChange={(event) => update("numeroFicheArrivee", event.target.value)}
          />
        </Section>

        <Section icon={Wrench} title="Matériel & panne">
          <div className="sm:col-span-2">
            <Input
              label="DESIGNATION MAT"
              required
              value={form.designationMateriel}
              maxLength={250}
              onChange={(event) => update("designationMateriel", event.target.value)}
              placeholder="Ex. RADAR"
            />
          </div>
          <Input
            label="N°SERIE"
            value={form.numeroSerie}
            maxLength={150}
            onChange={(event) => update("numeroSerie", event.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="UNTE"
              value={form.unite}
              maxLength={50}
              onChange={(event) => update("unite", event.target.value)}
              placeholder="Ex. 4°BSF"
            />
            <Input
              label="PANNE SIGNALER"
              value={form.panneSignalee}
              maxLength={4000}
              onChange={(event) => update("panneSignalee", event.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <Textarea
              label="DIAGNOSTIC INTERNE"
              rows={2}
              maxLength={4000}
              value={form.diagnosticInterne}
              onChange={(event) => update("diagnosticInterne", event.target.value)}
            />
          </div>
        </Section>

        <Section icon={ClipboardList} title="Intervention & fiche diagnostic">
          <Select
            label="NATURE D'INTERVENTION"
            value={form.natureIntervention}
            onChange={(event) =>
              update("natureIntervention", event.target.value as FormState["natureIntervention"])
            }
          >
            <option value="">Non définie</option>
            {REPARATION_NATURES.map((nature) => (
              <option key={nature} value={nature}>
                {REPARATION_NATURE_LABELS[nature]}
              </option>
            ))}
          </Select>
          <Input
            label="N° FICHE DIAGNOSTIC"
            value={form.numeroFicheDiagnostic}
            maxLength={150}
            onChange={(event) => update("numeroFicheDiagnostic", event.target.value)}
          />
          <Input
            label="DATE D'ENVOI"
            type="date"
            value={form.dateEnvoi}
            onChange={(event) => update("dateEnvoi", event.target.value)}
          />
        </Section>

        <Section icon={CalendarDays} title="Situation actuelle & reversement">
          <Select
            label="SITUATION ACTUELLE"
            value={form.situationActuelle}
            onChange={(event) =>
              update("situationActuelle", event.target.value as FormState["situationActuelle"])
            }
          >
            <option value="">En cours</option>
            {REPARATION_SITUATIONS.map((situation) => (
              <option key={situation} value={situation}>
                {REPARATION_SITUATION_LABELS[situation]}
              </option>
            ))}
          </Select>
          <Input
            label="DATE REVERSMENT"
            type="date"
            value={form.dateReversement}
            onChange={(event) => update("dateReversement", event.target.value)}
          />
          <Input
            label="REFERENCE (reversement)"
            value={form.referenceReversement}
            maxLength={200}
            onChange={(event) => update("referenceReversement", event.target.value)}
          />
          <div className="sm:col-span-2">
            <Textarea
              label="OBSERVATION"
              rows={2}
              maxLength={4000}
              value={form.observation}
              onChange={(event) => update("observation", event.target.value)}
            />
          </div>
        </Section>
      </form>
    </Modal>
  );
}

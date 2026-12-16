import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  CalendarDays,
  ClipboardList,
  Hash,
  PackageSearch,
  Save,
  Wrench,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { todayIso } from "../lib/format";
import { REPARATION_PRIORITES, REPARATION_PRIORITE_LABELS } from "../types";
import type {
  Equipement,
  Reparation,
  ReparationPayload,
  ReparationPriorite,
  Service,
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
  equipementId: string;
  numeroReparation: string;
  provenance: string;
  dateReception: string;
  panneDeclaree: string;
  nomMateriel: string;
  marque: string;
  modele: string;
  numeroSerie: string;
  quantite: string;
  unite: string;
  technicienResponsable: string;
  priorite: ReparationPriorite;
  diagnosticTechnicien: string;
  travauxEffectues: string;
  piecesRemplacees: string;
}

function emptyState(serviceId?: number | null): FormState {
  return {
    serviceId: serviceId ? String(serviceId) : "",
    equipementId: "",
    numeroReparation: "",
    provenance: "",
    dateReception: todayIso(),
    panneDeclaree: "",
    nomMateriel: "",
    marque: "",
    modele: "",
    numeroSerie: "",
    quantite: "1",
    unite: "Unité",
    technicienResponsable: "",
    priorite: "NORMALE",
    diagnosticTechnicien: "",
    travauxEffectues: "",
    piecesRemplacees: "",
  };
}

function fromReparation(reparation: Reparation): FormState {
  return {
    serviceId: String(reparation.serviceId),
    equipementId: reparation.equipementId ? String(reparation.equipementId) : "",
    numeroReparation: reparation.numeroReparation,
    provenance: reparation.provenance,
    dateReception: reparation.dateReception,
    panneDeclaree: reparation.panneDeclaree,
    nomMateriel: reparation.nomMateriel,
    marque: reparation.marque,
    modele: reparation.modele,
    numeroSerie: reparation.numeroSerie,
    quantite: String(reparation.quantite),
    unite: reparation.unite,
    technicienResponsable: reparation.technicienResponsable,
    priorite: reparation.priorite,
    diagnosticTechnicien: reparation.diagnosticTechnicien ?? "",
    travauxEffectues: reparation.travauxEffectues ?? "",
    piecesRemplacees: reparation.piecesRemplacees ?? "",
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
    <section className="rounded-xl border border-ink-100 bg-white p-4">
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
  const [equipements, setEquipements] = useState<Equipement[]>([]);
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

  const serviceId = Number(form.serviceId) || 0;

  useEffect(() => {
    if (!open || !serviceId) {
      setEquipements([]);
      return;
    }
    let active = true;
    api
      .listEquipements({ serviceId })
      .then((data) => {
        if (active) setEquipements(data);
      })
      .catch(() => {
        if (active) setEquipements([]);
      });
    return () => {
      active = false;
    };
  }, [open, serviceId]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const selectedService = useMemo(
    () => services.find((service) => service.id === serviceId) ?? null,
    [services, serviceId],
  );

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);

    if (!serviceId) {
      setError("Sélectionnez un atelier.");
      return;
    }
    const quantite = Number(form.quantite);
    if (!Number.isInteger(quantite) || quantite < 1) {
      setError("La quantité doit être un entier supérieur ou égal à 1.");
      return;
    }

    const payload: ReparationPayload = {
      id: reparation?.id ?? null,
      serviceId,
      equipementId: form.equipementId ? Number(form.equipementId) : null,
      numeroReparation: form.numeroReparation.trim() || null,
      provenance: form.provenance.trim(),
      dateReception: form.dateReception,
      panneDeclaree: form.panneDeclaree.trim(),
      nomMateriel: form.nomMateriel.trim(),
      marque: form.marque.trim(),
      modele: form.modele.trim(),
      numeroSerie: form.numeroSerie.trim(),
      quantite,
      unite: form.unite.trim(),
      technicienResponsable: form.technicienResponsable.trim(),
      priorite: form.priorite,
      diagnosticTechnicien: form.diagnosticTechnicien.trim() || null,
      travauxEffectues: form.travauxEffectues.trim() || null,
      piecesRemplacees: form.piecesRemplacees.trim() || null,
    };

    setSaving(true);
    try {
      const saved = isEdit
        ? await api.updateReparation(payload)
        : await api.createReparation(payload);
      toast.success(
        isEdit
          ? `Le dossier « ${saved.numeroReparation} » a été mis à jour.`
          : `Le dossier « ${saved.numeroReparation} » a été réceptionné.`,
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
      title={isEdit ? "Modifier le dossier de réparation" : "Réception d'un matériel"}
      subtitle={
        isEdit
          ? reparation?.numeroReparation
          : "Créez un dossier de réparation : le numéro est généré automatiquement s'il est laissé vide."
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

        <Section icon={PackageSearch} title="Identification & provenance">
          <Select
            label="Atelier"
            required
            value={form.serviceId}
            disabled={!canChooseService || isEdit}
            onChange={(event) => {
              update("serviceId", event.target.value);
              update("equipementId", "");
            }}
          >
            <option value="">Sélectionner un atelier</option>
            {services.map((service) => (
              <option key={service.id} value={service.id}>
                {service.nom}
              </option>
            ))}
          </Select>
          <Input
            label="N° de réparation"
            placeholder="Auto-généré si vide"
            value={form.numeroReparation}
            maxLength={100}
            onChange={(event) => update("numeroReparation", event.target.value)}
            leadingIcon={<Hash size={15} />}
            hint="Unicité contrôlée par atelier."
          />
          <Input
            label="Provenance / service émetteur"
            required
            value={form.provenance}
            maxLength={200}
            onChange={(event) => update("provenance", event.target.value)}
            placeholder="Ex. Service opérations"
          />
          <Input
            label="Date de réception"
            type="date"
            required
            value={form.dateReception}
            onChange={(event) => update("dateReception", event.target.value)}
            leadingIcon={<CalendarDays size={15} />}
          />
          <Select
            label="Équipement du stock à lier (facultatif)"
            value={form.equipementId}
            onChange={(event) => update("equipementId", event.target.value)}
          >
            <option value="">Aucun lien</option>
            {equipements.map((equipement) => (
              <option key={equipement.id} value={equipement.id}>
                {equipement.nomMateriel} · {equipement.numeroReparation}
              </option>
            ))}
          </Select>
          <Input
            label="Technicien responsable"
            required
            value={form.technicienResponsable}
            maxLength={150}
            onChange={(event) => update("technicienResponsable", event.target.value)}
          />
        </Section>

        <Section icon={Wrench} title="Matériel & panne">
          <Input
            label="Nom du matériel"
            required
            value={form.nomMateriel}
            maxLength={200}
            onChange={(event) => update("nomMateriel", event.target.value)}
          />
          <Input
            label="N° de série"
            value={form.numeroSerie}
            maxLength={150}
            onChange={(event) => update("numeroSerie", event.target.value)}
          />
          <Input
            label="Marque"
            value={form.marque}
            maxLength={100}
            onChange={(event) => update("marque", event.target.value)}
          />
          <Input
            label="Modèle"
            value={form.modele}
            maxLength={100}
            onChange={(event) => update("modele", event.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Quantité"
              type="number"
              min={1}
              max={1_000_000}
              required
              value={form.quantite}
              onChange={(event) => update("quantite", event.target.value)}
            />
            <Input
              label="Unité"
              required
              placeholder="Ex. Unité, lot, kg, m…"
              value={form.unite}
              maxLength={50}
              onChange={(event) => update("unite", event.target.value)}
              hint="Saisissez librement l'unité de mesure."
            />
          </div>
          <Select
            label="Priorité"
            value={form.priorite}
            onChange={(event) =>
              update("priorite", event.target.value as ReparationPriorite)
            }
          >
            {REPARATION_PRIORITES.map((priorite) => (
              <option key={priorite} value={priorite}>
                {REPARATION_PRIORITE_LABELS[priorite]}
              </option>
            ))}
          </Select>
          <div className="sm:col-span-2">
            <Textarea
              label="Panne déclarée"
              required
              rows={3}
              maxLength={2000}
              value={form.panneDeclaree}
              onChange={(event) => update("panneDeclaree", event.target.value)}
              placeholder="Symptômes constatés à la réception…"
            />
          </div>
        </Section>

        <Section icon={ClipboardList} title="Diagnostic & travaux (facultatif à la réception)">
          <div className="sm:col-span-2">
            <Textarea
              label="Diagnostic technicien"
              rows={2}
              maxLength={4000}
              value={form.diagnosticTechnicien}
              onChange={(event) => update("diagnosticTechnicien", event.target.value)}
            />
          </div>
          <Textarea
            label="Travaux effectués"
            rows={2}
            maxLength={4000}
            value={form.travauxEffectues}
            onChange={(event) => update("travauxEffectues", event.target.value)}
          />
          <Textarea
            label="Pièces remplacées"
            rows={2}
            maxLength={4000}
            value={form.piecesRemplacees}
            onChange={(event) => update("piecesRemplacees", event.target.value)}
          />
        </Section>

        {selectedService ? (
          <p className="text-[11px] text-ink-400">
            Le dossier sera rattaché à <strong className="text-ink-600">{selectedService.nom}</strong>.
            Les utilisateurs ne voient que les dossiers de leur atelier.
          </p>
        ) : null}
      </form>
    </Modal>
  );
}

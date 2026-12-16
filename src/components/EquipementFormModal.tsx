import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  Boxes,
  CalendarDays,
  CircleAlert,
  ClipboardList,
  Hash,
  Pencil,
  Wrench,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { todayIso } from "../lib/format";
import type {
  Equipement,
  EquipementEtat,
  EquipementPayload,
  Service,
} from "../types";
import { ETATS } from "../types";
import { Button, Input, Modal, Select, Textarea } from "./ui";
import { useToast } from "./ToastProvider";

interface EquipementFormModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: (equipement: Equipement) => void;
  equipment: Equipement | null;
  services: Service[];
  defaultServiceId?: number | null;
  /** L'utilisateur peut-il choisir l'atelier ? (admin uniquement) */
  canChooseService?: boolean;
}

interface FormState {
  serviceId: string;
  numeroReparation: string;
  reference: string;
  nomMateriel: string;
  marque: string;
  modele: string;
  numeroSerie: string;
  quantite: string;
  unite: string;
  etatMateriel: EquipementEtat;
  dateEntree: string;
  dateSortie: string;
  technicienResponsable: string;
  observation: string;
}

function FormSection({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: typeof Boxes;
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <section>
      <div className="mb-3 flex items-center gap-2.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-ink-950 text-white">
          <Icon size={15} />
        </span>
        <div>
          <h3 className="text-xs font-bold uppercase tracking-[0.08em] text-ink-800">{title}</h3>
          <p className="text-[11px] text-ink-400">{description}</p>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
    </section>
  );
}

export function EquipementFormModal({
  open,
  onClose,
  onSaved,
  equipment,
  services,
  defaultServiceId,
  canChooseService = true,
}: EquipementFormModalProps) {
  const toast = useToast();
  const [form, setForm] = useState<FormState>(() => ({
    serviceId: "",
    numeroReparation: "",
    reference: "",
    nomMateriel: "",
    marque: "",
    modele: "",
    numeroSerie: "",
    quantite: "1",
    unite: "Unité",
    etatMateriel: "En attente",
    dateEntree: todayIso(),
    dateSortie: "",
    technicienResponsable: "",
    observation: "",
  }));
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    const fallbackService =
      defaultServiceId ?? services[0]?.id ?? null;

    if (equipment) {
      setForm({
        serviceId: String(equipment.serviceId),
        numeroReparation: equipment.numeroReparation,
        reference: equipment.reference,
        nomMateriel: equipment.nomMateriel,
        marque: equipment.marque,
        modele: equipment.modele,
        numeroSerie: equipment.numeroSerie,
        quantite: String(equipment.quantite),
        unite: equipment.unite,
        etatMateriel: equipment.etatMateriel,
        dateEntree: equipment.dateEntree,
        dateSortie: equipment.dateSortie ?? "",
        technicienResponsable: equipment.technicienResponsable,
        observation: equipment.observation ?? "",
      });
    } else {
      setForm({
        serviceId: fallbackService ? String(fallbackService) : "",
        numeroReparation: "",
        reference: "",
        nomMateriel: "",
        marque: "",
        modele: "",
        numeroSerie: "",
        quantite: "1",
        unite: "Unité",
        etatMateriel: "En attente",
        dateEntree: todayIso(),
        dateSortie: "",
        technicienResponsable: "",
        observation: "",
      });
    }
    setError(null);
    setErrorCode(null);
    setSubmitting(false);
  }, [open, equipment, defaultServiceId, services]);

  const update = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setErrorCode(null);

    if (!form.serviceId) {
      setError("Veuillez sélectionner un atelier.");
      return;
    }
    if (!form.numeroReparation.trim() || !form.reference.trim() || !form.nomMateriel.trim()) {
      setError("Les champs d'identification principaux sont obligatoires.");
      return;
    }
    if (form.dateSortie && form.dateSortie < form.dateEntree) {
      setError("La date de sortie ne peut pas précéder la date d'entrée.");
      return;
    }

    const payload: EquipementPayload = {
      id: equipment?.id ?? null,
      serviceId: Number(form.serviceId),
      numeroReparation: form.numeroReparation.trim(),
      reference: form.reference.trim(),
      nomMateriel: form.nomMateriel.trim(),
      marque: form.marque.trim(),
      modele: form.modele.trim(),
      numeroSerie: form.numeroSerie.trim(),
      quantite: Number(form.quantite) || 1,
      unite: form.unite.trim(),
      etatMateriel: form.etatMateriel,
      dateEntree: form.dateEntree,
      dateSortie: form.dateSortie || null,
      technicienResponsable: form.technicienResponsable.trim(),
      observation: form.observation.trim() || null,
    };

    setSubmitting(true);
    try {
      const saved = equipment
        ? await api.updateEquipement(payload)
        : await api.createEquipement(payload);
      toast.success(
        equipment
          ? `Le matériel « ${saved.nomMateriel} » a été mis à jour.`
          : `Le matériel « ${saved.nomMateriel} » a été ajouté.`,
      );
      onSaved(saved);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setErrorCode(err.code);
      } else {
        setError("Enregistrement impossible.");
        setErrorCode(null);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={equipment ? "Modifier le matériel" : "Ajouter un matériel"}
      subtitle={
        equipment
          ? `Fiche n° ${equipment.numeroReparation} · ${equipment.serviceNom}`
          : "Renseignez la fiche complète de l'équipement. Les champs marqués * sont obligatoires."
      }
      icon={equipment ? <Pencil size={19} /> : <Boxes size={19} />}
      size="3xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Annuler
          </Button>
          <Button
            type="submit"
            form="equipment-form"
            loading={submitting}
            leftIcon={<ClipboardList size={16} />}
          >
            {equipment ? "Enregistrer les modifications" : "Créer le matériel"}
          </Button>
        </>
      }
    >
      <form id="equipment-form" onSubmit={handleSubmit} className="space-y-7">
        {error ? (
          <div
            role="alert"
            className={
              errorCode === "DUPLICATE"
                ? "rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-800"
                : "rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700"
            }
          >
            <div className="flex items-start gap-2.5">
              {errorCode === "DUPLICATE" ? (
                <CircleAlert size={17} className="mt-0.5 shrink-0" />
              ) : null}
              <div>
                {errorCode === "DUPLICATE" ? (
                  <p className="font-semibold">Doublon détecté</p>
                ) : null}
                <p className={errorCode === "DUPLICATE" ? "mt-0.5 leading-relaxed" : undefined}>
                  {error}
                </p>
                {errorCode === "DUPLICATE" ? (
                  <p className="mt-1 text-[11px] leading-relaxed text-amber-700/80">
                    Vérifiez le n° de réparation (unique par atelier) et le n° de série
                    (unique tous ateliers confondus), puis corrigez la fiche.
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        ) : null}

        <FormSection
          icon={Boxes}
          title="Identification"
          description="Références de l'équipement et atelier de rattachement"
        >
          <Select
            label="Service / Atelier"
            required
            value={form.serviceId}
            disabled={!canChooseService}
            onChange={(event) => update("serviceId", event.target.value)}
            className="lg:col-span-1"
          >
            <option value="">Sélectionner un atelier…</option>
            {services.map((service) => (
              <option key={service.id} value={service.id}>
                {service.nom}
              </option>
            ))}
          </Select>
          <Input
            label="N° réparation"
            required
            placeholder="Ex. RAD-2026-001"
            value={form.numeroReparation}
            onChange={(event) => update("numeroReparation", event.target.value)}
            leadingIcon={<Hash size={15} />}
          />
          <Input
            label="Référence"
            required
            placeholder="Référence interne"
            value={form.reference}
            onChange={(event) => update("reference", event.target.value)}
          />
          <Input
            label="Nom du matériel"
            required
            placeholder="Ex. Unité de traitement radar"
            value={form.nomMateriel}
            onChange={(event) => update("nomMateriel", event.target.value)}
          />
          <Input
            label="Marque"
            required
            placeholder="Ex. Thales"
            value={form.marque}
            onChange={(event) => update("marque", event.target.value)}
          />
          <Input
            label="Modèle"
            required
            placeholder="Ex. TRS-4D"
            value={form.modele}
            onChange={(event) => update("modele", event.target.value)}
          />
          <Input
            label="N° série"
            required
            placeholder="Numéro de série constructeur"
            value={form.numeroSerie}
            onChange={(event) => update("numeroSerie", event.target.value)}
          />
        </FormSection>

        <div className="h-px bg-ink-100" />

        <FormSection
          icon={Wrench}
          title="Suivi & intervention"
          description="Quantité, localisation temporelle et technicien en charge"
        >
          <Input
            label="Quantité"
            type="number"
            min={1}
            max={1000000}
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
          <Select
            label="État du matériel"
            required
            value={form.etatMateriel}
            onChange={(event) => update("etatMateriel", event.target.value as EquipementEtat)}
          >
            {ETATS.map((etat) => (
              <option key={etat} value={etat}>
                {etat}
              </option>
            ))}
          </Select>
          <Input
            label="Date d'entrée"
            type="date"
            required
            value={form.dateEntree}
            onChange={(event) => update("dateEntree", event.target.value)}
            leadingIcon={<CalendarDays size={15} />}
          />
          <Input
            label="Date de sortie"
            type="date"
            value={form.dateSortie}
            min={form.dateEntree || undefined}
            onChange={(event) => update("dateSortie", event.target.value)}
            leadingIcon={<CalendarDays size={15} />}
            hint="Laisser vide tant que le matériel est présent."
          />
          <Input
            label="Technicien responsable"
            required
            placeholder="Nom du technicien"
            value={form.technicienResponsable}
            onChange={(event) => update("technicienResponsable", event.target.value)}
          />
        </FormSection>

        <div className="h-px bg-ink-100" />

        <FormSection
          icon={Pencil}
          title="Observations"
          description="Remarques et précisions sur l'intervention"
        >
          <div className="sm:col-span-2 lg:col-span-3">
            <Textarea
              label="Observation"
              placeholder="Remarques, diagnostics, pièces à remplacer…"
              value={form.observation}
              onChange={(event) => update("observation", event.target.value)}
              maxLength={2000}
              hint="2 000 caractères maximum."
            />
          </div>
        </FormSection>
      </form>
    </Modal>
  );
}

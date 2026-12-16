import {
  Boxes,
  Building2,
  CalendarDays,
  FileText,
  Hash,
  Pencil,
  PenLine,
  Printer,
  Trash2,
  UserRound,
  Wrench,
} from "lucide-react";
import { formatDate, formatDateTime } from "../lib/format";
import { serviceMeta } from "../lib/theme";
import type { Equipement } from "../types";
import {
  Badge,
  Button,
  DetailItem,
  EtatBadge,
  Modal,
} from "./ui";

export function EquipementDetailModal({
  open,
  onClose,
  equipment,
  canEdit,
  canDelete,
  readOnly,
  onEdit,
  onRequestDelete,
}: {
  open: boolean;
  onClose: () => void;
  equipment: Equipement | null;
  canEdit: boolean;
  canDelete: boolean;
  readOnly: boolean;
  onEdit: (equipment: Equipement) => void;
  onRequestDelete: (equipment: Equipement) => void;
}) {
  if (!equipment) return null;

  const meta = serviceMeta(equipment.serviceNom);
  const ServiceIcon = meta.icon;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Fiche récapitulative"
      subtitle="Consultation et impression du matériel"
      icon={<FileText size={19} />}
      size="xl"
      footer={
        <>
          <Button variant="ghost" leftIcon={<Printer size={15} />} onClick={() => window.print()}>
            Imprimer
          </Button>
          {canDelete ? (
            <Button
              variant="secondary"
              leftIcon={<Trash2 size={15} />}
              className="text-rose-600 hover:border-rose-200 hover:bg-rose-50"
              onClick={() => onRequestDelete(equipment)}
            >
              Supprimer
            </Button>
          ) : null}
          {canEdit ? (
            <Button
              variant="secondary"
              leftIcon={<Pencil size={15} />}
              onClick={() => onEdit(equipment)}
            >
              Modifier
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onClose}>
            Fermer
          </Button>
        </>
      }
    >
      <div id="print-fiche" className="rounded-2xl border border-ink-100 bg-white p-6">
        <div className="flex items-start justify-between gap-4 border-b border-ink-100 pb-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-ink-950 text-white">
              <Boxes size={22} />
            </div>
            <div>
              <p className="text-base font-bold tracking-tight text-ink-950">AtelierPro</p>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-400">
                Gestion de matériel & maintenance
              </p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-brand-600">
              Fiche de matériel
            </p>
            <p className="mt-1 font-mono text-xs font-semibold text-ink-700">
              #{String(equipment.id).padStart(5, "0")}
            </p>
            <p className="mt-0.5 text-[10px] text-ink-400">
              Éditée le {formatDateTime(new Date().toISOString())}
            </p>
          </div>
        </div>

        <div className={`mt-5 flex items-start justify-between gap-4 rounded-xl border p-4 ${meta.border} ${meta.soft}`}>
          <div className="flex items-start gap-3">
            <div className={`flex h-10 w-10 items-center justify-center rounded-lg bg-white/80 ${meta.text}`}>
              <ServiceIcon size={20} />
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-ink-400">
                Atelier
              </p>
              <p className="text-sm font-bold text-ink-900">{equipment.serviceNom}</p>
              <p className="mt-0.5 text-[11px] text-ink-500">
                N° réparation {equipment.numeroReparation} · Réf. {equipment.reference}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap justify-end gap-1.5">
            <EtatBadge etat={equipment.etatMateriel} />
          </div>
        </div>

        <div className="mt-5">
          <h3 className="text-lg font-bold tracking-tight text-ink-950">
            {equipment.nomMateriel}
          </h3>
          <p className="mt-0.5 text-xs text-ink-500">
            {equipment.marque} · {equipment.modele}
          </p>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
          <DetailItem label="Marque" value={equipment.marque} icon={Building2} />
          <DetailItem label="Modèle" value={equipment.modele} icon={Boxes} />
          <DetailItem label="N° série" value={equipment.numeroSerie} icon={Hash} />
          <DetailItem
            label="Quantité"
            value={`${equipment.quantite} ${equipment.unite}`}
            icon={Boxes}
          />
          <DetailItem
            label="Technicien responsable"
            value={equipment.technicienResponsable}
            icon={UserRound}
          />
          <DetailItem label="État du matériel" value={equipment.etatMateriel} icon={Wrench} />
          <DetailItem
            label="Date d'entrée"
            value={formatDate(equipment.dateEntree)}
            icon={CalendarDays}
          />
          <DetailItem
            label="Date de sortie"
            value={equipment.dateSortie ? formatDate(equipment.dateSortie) : "—"}
            icon={CalendarDays}
          />
        </dl>

        <div className="mt-5 rounded-xl border border-ink-100 bg-ink-50/50 p-4">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.11em] text-ink-400">
            <PenLine size={12} />
            Observation
          </p>
          <p className="mt-1.5 whitespace-pre-wrap text-sm leading-relaxed text-ink-700">
            {equipment.observation || "Aucune observation renseignée."}
          </p>
        </div>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 pt-4 text-[10px] text-ink-400">
          <span>
            Créé par{" "}
            <strong className="font-semibold text-ink-600">
              {equipment.createdByNom ?? "—"}
              {equipment.createdBy ? ` (compte #${equipment.createdBy})` : ""}
            </strong>
          </span>
          <span>
            Dernière modification :{" "}
            <strong className="font-semibold text-ink-600">
              {formatDateTime(equipment.updatedAt)}
            </strong>
          </span>
        </div>

        <div className="mt-8 grid grid-cols-2 gap-8">
          <div>
            <div className="h-10 border-b border-ink-300" />
            <p className="mt-1.5 text-[10px] font-medium text-ink-400">
              Technicien responsable
            </p>
          </div>
          <div>
            <div className="h-10 border-b border-ink-300" />
            <p className="mt-1.5 text-[10px] font-medium text-ink-400">
              Visa administration
            </p>
          </div>
        </div>
      </div>

      {readOnly ? (
        <div className="no-print mt-5 rounded-xl border border-sky-100 bg-sky-50 px-3.5 py-3 text-[11px] leading-relaxed text-sky-800">
          <Badge tone="sky" dot={false} className="mr-1.5">
            Lecture seule
          </Badge>
          Ce compte de consultation ne peut effectuer aucune modification.
        </div>
      ) : null}
    </Modal>
  );
}

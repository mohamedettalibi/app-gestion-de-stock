import { useEffect, useState } from "react";
import {
  ArrowRightLeft,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  FileText,
  Hash,
  PackageCheck,
  Pencil,
  Printer,
  Trash2,
  UserRound,
  Wrench,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { formatDate, formatDateTime } from "../lib/format";
import {
  prioriteLabel,
  REPARATION_PRIORITE_TONES,
  REPARATION_STATUT_TONES,
  statutLabel,
} from "../lib/reparation";
import { serviceMeta } from "../lib/theme";
import type {
  Reparation,
  ReparationDetail,
  ReparationEvent,
} from "../types";
import {
  Badge,
  Button,
  DetailItem,
  LoadingState,
  Modal,
} from "./ui";

const EVENT_META: Record<string, { label: string; tone: "slate" | "brand" | "emerald" | "amber" | "rose" | "sky" | "violet" | "zinc" }> = {
  CREATION: { label: "Réception", tone: "sky" },
  MODIFICATION: { label: "Modification", tone: "slate" },
  STATUT_CHANGE: { label: "Changement de statut", tone: "amber" },
  VALIDATION: { label: "Validation", tone: "emerald" },
  EXPEDITION: { label: "Expédition", tone: "violet" },
};

function EventRow({ event }: { event: ReparationEvent }) {
  const meta = EVENT_META[event.action] ?? { label: event.action, tone: "slate" as const };
  return (
    <li className="relative pl-6">
      <span className="absolute left-0 top-1.5 h-2 w-2 rounded-full bg-brand-500 ring-4 ring-brand-50" />
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={meta.tone} dot={false}>
          {meta.label}
        </Badge>
        <span className="text-[10px] text-ink-400">{formatDateTime(event.createdAt)}</span>
        <span className="text-[10px] font-medium text-ink-500">
          {event.username ?? "Système"}
        </span>
      </div>
      {event.details ? (
        <p className="mt-1 text-xs leading-relaxed text-ink-600">{event.details}</p>
      ) : null}
    </li>
  );
}

export function ReparationDetailModal({
  open,
  onClose,
  reparation,
  canEdit,
  canDelete,
  onEdit,
  onRequestDelete,
  onOpenStatut,
  onOpenExpedition,
}: {
  open: boolean;
  onClose: () => void;
  reparation: Reparation | null;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: (reparation: Reparation) => void;
  onRequestDelete: (reparation: Reparation) => void;
  onOpenStatut: (reparation: Reparation) => void;
  onOpenExpedition: (reparation: Reparation) => void;
}) {
  const [detail, setDetail] = useState<ReparationDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !reparation) {
      setDetail(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getReparation(reparation.id)
      .then((data) => {
        if (active) setDetail(data);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : "Chargement impossible.");
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, reparation?.id]);

  if (!reparation) return null;

  const current = detail?.reparation ?? reparation;
  const events = detail?.events ?? [];
  const meta = serviceMeta(current.serviceNom);
  const ServiceIcon = meta.icon;
  const canExpedite =
    canEdit &&
    (current.statutReparation === "REPARE" ||
      current.statutReparation === "IRREPARABLE") &&
    !current.dateSortie;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="3xl"
      icon={<ClipboardList size={19} />}
      title={`Dossier ${current.numeroReparation}`}
      subtitle={`${current.nomMateriel} · ${statutLabel(current.statutReparation)}`}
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
              onClick={() => onRequestDelete(current)}
            >
              Supprimer
            </Button>
          ) : null}
          {canEdit ? (
            <Button
              variant="secondary"
              leftIcon={<Pencil size={15} />}
              onClick={() => onEdit(current)}
            >
              Modifier
            </Button>
          ) : null}
          {canExpedite ? (
            <Button
              leftIcon={<PackageCheck size={15} />}
              onClick={() => onOpenExpedition(current)}
            >
              Expédier
            </Button>
          ) : canEdit ? (
            <Button
              variant="secondary"
              leftIcon={<ArrowRightLeft size={15} />}
              onClick={() => onOpenStatut(current)}
              disabled={
                current.statutReparation === "REPARE" ||
                current.statutReparation === "IRREPARABLE" ||
                current.statutReparation === "EXPEDIE_RETOURNE"
              }
            >
              Changer le statut
            </Button>
          ) : null}
          <Button variant="secondary" onClick={onClose}>
            Fermer
          </Button>
        </>
      }
    >
      {loading && !detail ? (
        <LoadingState label="Chargement du dossier…" />
      ) : error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
          {error}
        </div>
      ) : (
        <div id="print-fiche" className="rounded-2xl border border-ink-100 bg-white p-6">
          <div className="flex items-start justify-between gap-4 border-b border-ink-100 pb-5">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-ink-950 text-white">
                <Wrench size={21} />
              </div>
              <div>
                <p className="text-base font-bold tracking-tight text-ink-950">AtelierPro</p>
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-400">
                  Gestion des réparations
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-brand-600">
                Fiche de réparation
              </p>
              <p className="mt-1 font-mono text-xs font-semibold text-ink-700">
                {current.numeroReparation}
              </p>
              <p className="mt-0.5 text-[10px] text-ink-400">
                Éditée le {formatDateTime(new Date().toISOString())}
              </p>
            </div>
          </div>

          <div
            className={`mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${meta.border} ${meta.soft}`}
          >
            <div className="flex items-center gap-3">
              <div className={`flex h-10 w-10 items-center justify-center rounded-lg bg-white/80 ${meta.text}`}>
                <ServiceIcon size={20} />
              </div>
              <div>
                <p className="text-sm font-bold text-ink-900">{current.serviceNom}</p>
                <p className="text-[11px] text-ink-500">
                  Provenance : {current.provenance}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={REPARATION_STATUT_TONES[current.statutReparation]}>
                {statutLabel(current.statutReparation)}
              </Badge>
              <Badge tone={REPARATION_PRIORITE_TONES[current.priorite]} dot={false}>
                Priorité {prioriteLabel(current.priorite)}
              </Badge>
            </div>
          </div>

          <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <DetailItem
              label="Matériel"
              icon={Wrench}
              value={`${current.nomMateriel}${
                current.marque || current.modele
                  ? ` · ${[current.marque, current.modele].filter(Boolean).join(" ")}`
                  : ""
              }`}
            />
            <DetailItem label="N° de série" icon={Hash} value={current.numeroSerie || "—"} />
            <DetailItem
              label="Quantité"
              icon={ClipboardList}
              value={`${current.quantite} ${current.unite}`}
            />
            <DetailItem
              label="Date de réception"
              icon={CalendarDays}
              value={formatDate(current.dateReception)}
            />
            <DetailItem
              label="Technicien responsable"
              icon={UserRound}
              value={current.technicienResponsable}
            />
            <DetailItem
              label="Équipement lié au stock"
              icon={Building2}
              value={
                current.equipementNumero
                  ? `${current.equipementNom ?? "Équipement"} (${current.equipementNumero})`
                  : "Aucun lien"
              }
            />
            <DetailItem
              label="Fin de réparation"
              icon={CheckCircle2}
              value={formatDate(current.dateFinReparation)}
            />
            <DetailItem
              label="Date de sortie"
              icon={PackageCheck}
              value={formatDate(current.dateSortie)}
            />
            <DetailItem
              label="Bon de sortie"
              icon={FileText}
              value={current.bonSortie || "—"}
            />
          </dl>

          <div className="mt-5 space-y-3">
            <div className="rounded-xl border border-ink-100 bg-ink-50/40 p-4">
              <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-400">
                Panne déclarée
              </p>
              <p className="mt-1.5 whitespace-pre-wrap text-sm text-ink-700">
                {current.panneDeclaree}
              </p>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                { label: "Diagnostic technicien", value: current.diagnosticTechnicien },
                { label: "Travaux effectués", value: current.travauxEffectues },
                { label: "Pièces remplacées", value: current.piecesRemplacees },
              ].map((item) => (
                <div key={item.label} className="rounded-xl border border-ink-100 p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-[0.11em] text-ink-400">
                    {item.label}
                  </p>
                  <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-ink-600">
                    {item.value || "Non renseigné"}
                  </p>
                </div>
              ))}
            </div>
            {current.destinataireRetour ? (
              <div className="rounded-xl border border-ink-100 p-3.5">
                <p className="text-[10px] font-bold uppercase tracking-[0.11em] text-ink-400">
                  Destinataire du retour
                </p>
                <p className="mt-1.5 text-xs text-ink-600">{current.destinataireRetour}</p>
              </div>
            ) : null}
          </div>

          <div className="mt-5 border-t border-ink-100 pt-4">
            <p className="mb-3 text-[10px] font-bold uppercase tracking-[0.12em] text-ink-400">
              Historique du dossier ({events.length})
            </p>
            {events.length === 0 ? (
              <p className="text-xs text-ink-400">Aucun événement enregistré.</p>
            ) : (
              <ol className="space-y-3 border-l border-ink-100 pl-1">
                {events.map((event) => (
                  <EventRow key={event.id} event={event} />
                ))}
              </ol>
            )}
          </div>

          <div className="mt-6 grid grid-cols-2 gap-8 border-t border-dashed border-ink-200 pt-5 text-[10px] text-ink-400">
            <div>
              <p className="font-semibold uppercase tracking-wide">Réceptionné par</p>
              <div className="mt-8 border-t border-ink-300" />
            </div>
            <div>
              <p className="font-semibold uppercase tracking-wide">Restitué à</p>
              <div className="mt-8 border-t border-ink-300" />
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}

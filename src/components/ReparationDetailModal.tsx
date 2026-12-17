import { useEffect, useState } from "react";
import {
  CalendarDays,
  ClipboardList,
  FileText,
  Hash,
  Pencil,
  Printer,
  Trash2,
  Wrench,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { formatDate, formatDateTime } from "../lib/format";
import {
  natureLabel,
  REPARATION_NATURE_TONES,
  REPARATION_SITUATION_TONES,
  situationLabel,
} from "../lib/reparation";
import { serviceMeta } from "../lib/theme";
import type { Reparation, ReparationDetail, ReparationEvent } from "../types";
import { Badge, Button, DetailItem, LoadingState, Modal } from "./ui";

const EVENT_META: Record<
  string,
  { label: string; tone: "slate" | "brand" | "emerald" | "amber" | "rose" | "sky" | "violet" | "zinc" }
> = {
  CREATION: { label: "Création", tone: "sky" },
  IMPORT: { label: "Import Excel", tone: "violet" },
  MODIFICATION: { label: "Modification", tone: "slate" },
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

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-ink-100 bg-ink-50/30 p-4">
      <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-ink-400">
        {title}
      </p>
      <div className="space-y-1.5 text-xs text-ink-700">{children}</div>
    </div>
  );
}

function Line({ label, value }: { label: string; value?: string | null }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-ink-400">{label}</span>
      <span className="text-right font-medium text-ink-800">{value || "—"}</span>
    </div>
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
}: {
  open: boolean;
  onClose: () => void;
  reparation: Reparation | null;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: (reparation: Reparation) => void;
  onRequestDelete: (reparation: Reparation) => void;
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

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="3xl"
      icon={<ClipboardList size={19} />}
      title={`Dossier n° ordre ${current.numeroOrdre}`}
      subtitle={`${current.designationMateriel} · ${current.serviceNom}`}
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
                  Suivi des réparations
                </p>
              </div>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-brand-600">
                Fiche de réparation
              </p>
              <p className="mt-1 font-mono text-xs font-semibold text-ink-700">
                N°ORDRE {current.numeroOrdre}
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
                  Date perception : {formatDate(current.datePerception)}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {current.situationActuelle ? (
                <Badge tone={REPARATION_SITUATION_TONES[current.situationActuelle]}>
                  {situationLabel(current.situationActuelle)}
                </Badge>
              ) : (
                <Badge tone="slate" dot={false}>
                  En cours
                </Badge>
              )}
              {current.natureIntervention ? (
                <Badge tone={REPARATION_NATURE_TONES[current.natureIntervention]} dot={false}>
                  {natureLabel(current.natureIntervention)}
                </Badge>
              ) : null}
            </div>
          </div>

          <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3">
            <DetailItem
              label="Désignation matériel"
              icon={Wrench}
              value={current.designationMateriel}
            />
            <DetailItem label="N° série" icon={Hash} value={current.numeroSerie || "—"} />
            <DetailItem label="Unité" icon={ClipboardList} value={current.unite || "—"} />
            <DetailItem
              label="Date perception"
              icon={CalendarDays}
              value={formatDate(current.datePerception)}
            />
            <DetailItem
              label="Référence"
              icon={FileText}
              value={current.reference || "—"}
            />
            <DetailItem
              label="N° fiche arrivée"
              icon={FileText}
              value={current.numeroFicheArrivee || "—"}
            />
            <DetailItem
              label="N° fiche diagnostic"
              icon={FileText}
              value={current.numeroFicheDiagnostic || "—"}
            />
            <DetailItem
              label="Date d'envoi"
              icon={CalendarDays}
              value={formatDate(current.dateEnvoi)}
            />
            <DetailItem
              label="Date reversement"
              icon={CalendarDays}
              value={formatDate(current.dateReversement)}
            />
          </dl>

          <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Block title="Panne signaler">
              <p className="whitespace-pre-wrap">{current.panneSignalee || "Non renseigné"}</p>
            </Block>
            <Block title="Diagnostic interne">
              <p className="whitespace-pre-wrap">{current.diagnosticInterne || "Non renseigné"}</p>
            </Block>
            <Block title="Référence (reversement)">
              <p className="whitespace-pre-wrap">{current.referenceReversement || "—"}</p>
            </Block>
            <Block title="Observation">
              <p className="whitespace-pre-wrap">{current.observation || "—"}</p>
            </Block>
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
        </div>
      )}
    </Modal>
  );
}

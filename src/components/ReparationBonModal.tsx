import { CalendarDays, ClipboardList, FileText, Hash, Printer, Wrench } from "lucide-react";
import { formatDate, formatDateTime } from "../lib/format";
import {
  natureLabel,
  reparationOrderCode,
  reparationWorkflow,
} from "../lib/reparation";
import { serviceMeta } from "../lib/theme";
import type { Reparation } from "../types";
import { Button, DetailItem, Modal } from "./ui";

export type BonMode = "bon" | "sortie";

export function ReparationBonModal({
  open,
  onClose,
  reparation,
  mode,
}: {
  open: boolean;
  onClose: () => void;
  reparation: Reparation | null;
  mode: BonMode;
}) {
  if (!reparation) return null;

  const workflow = reparationWorkflow(reparation);
  const meta = serviceMeta(reparation.serviceNom);
  const ServiceIcon = meta.icon;
  const isSortie = mode === "sortie";
  const documentTitle = isSortie ? "BON DE SORTIE" : "BON D'ENTRÉE";
  const documentNumber =
    (isSortie ? reparation.referenceReversement : reparation.numeroFicheArrivee) ||
    reparation.numeroFicheArrivee ||
    reparationOrderCode(reparation);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      icon={<FileText size={19} />}
      title={isSortie ? "Bon de sortie atelier" : "Bon d'entrée atelier"}
      subtitle={`${reparationOrderCode(reparation)} · ${reparation.designationMateriel}`}
      footer={
        <>
          <Button
            variant="ghost"
            leftIcon={<Printer size={15} />}
            onClick={() => window.print()}
          >
            Imprimer
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Fermer
          </Button>
        </>
      }
    >
      <div
        id="print-fiche"
        className="rounded-2xl border border-ink-100 bg-surface p-6"
      >
        <div className="flex items-start justify-between gap-4 border-b border-ink-100 pb-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-night text-white">
              <Wrench size={21} />
            </div>
            <div>
              <p className="text-base font-bold tracking-tight text-ink-950">
                AtelierPro
              </p>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-ink-400">
                Circuit numérique Unité ➔ Magasin ➔ Ateliers ➔ Unité
              </p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-brand-600">
              {documentTitle}
            </p>
            <p className="mt-1 font-mono text-xs font-semibold text-ink-700">
              N° {documentNumber}
            </p>
            <p className="mt-0.5 text-[10px] text-ink-400">
              Édité le {formatDateTime(new Date().toISOString())}
            </p>
          </div>
        </div>

        <div
          className={`mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4 ${meta.border} ${meta.soft}`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 items-center justify-center rounded-lg bg-white/10 ${meta.text}`}
            >
              <ServiceIcon size={20} />
            </div>
            <div>
              <p className="text-sm font-bold text-ink-900">{reparation.serviceNom}</p>
              <p className="text-[11px] text-ink-500">
                Dossier {reparationOrderCode(reparation)} · Perception{" "}
                {formatDate(reparation.datePerception)}
              </p>
            </div>
          </div>
          <span
            className={`inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-1 text-[10px] font-semibold ${workflow.className}`}
          >
            {workflow.label}
          </span>
        </div>

        <dl className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3">
          <DetailItem
            label="N° ordre"
            icon={Hash}
            value={reparationOrderCode(reparation)}
          />
          <DetailItem
            label="Bon d'entrée / fiche arrivée"
            icon={FileText}
            value={reparation.numeroFicheArrivee || "—"}
          />
          <DetailItem
            label="Date perception"
            icon={CalendarDays}
            value={formatDate(reparation.datePerception)}
          />
          <DetailItem
            label="Désignation matériel"
            icon={Wrench}
            value={reparation.designationMateriel}
          />
          <DetailItem
            label="N° série"
            icon={Hash}
            value={reparation.numeroSerie || "—"}
          />
          <DetailItem
            label="Unité"
            icon={ClipboardList}
            value={reparation.unite || "—"}
          />
          <DetailItem
            label="Référence"
            icon={FileText}
            value={reparation.reference || "—"}
          />
          <DetailItem
            label="Nature d'intervention"
            icon={ClipboardList}
            value={natureLabel(reparation.natureIntervention)}
          />
          <DetailItem
            label={isSortie ? "Date de reversement" : "Date d'envoi"}
            icon={CalendarDays}
            value={formatDate(
              isSortie ? reparation.dateReversement : reparation.dateEnvoi,
            )}
          />
        </dl>

        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-ink-100 bg-ink-50/30 p-4">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-ink-400">
              Panne signalée
            </p>
            <p className="whitespace-pre-wrap text-xs text-ink-700">
              {reparation.panneSignalee || "Non renseigné"}
            </p>
          </div>
          <div className="rounded-xl border border-ink-100 bg-ink-50/30 p-4">
            <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.12em] text-ink-400">
              {isSortie ? "Observation / référence sortie" : "Diagnostic interne"}
            </p>
            <p className="whitespace-pre-wrap text-xs text-ink-700">
              {isSortie
                ? reparation.referenceReversement ||
                  reparation.observation ||
                  "—"
                : reparation.diagnosticInterne || "Non renseigné"}
            </p>
          </div>
        </div>

        <div className="mt-6 grid grid-cols-2 gap-6 border-t border-ink-100 pt-5 text-[11px] text-ink-500">
          <div>
            <p className="font-semibold text-ink-700">Signature Atelier</p>
            <p className="mt-1">
              {workflow.signed ? workflow.signatureLabel : "En attente de signature"}
            </p>
            <div className="mt-6 border-t border-dashed border-ink-300 pt-1 text-[10px] text-ink-400">
              Cachet et signature
            </div>
          </div>
          <div>
            <p className="font-semibold text-ink-700">Signature Magasin</p>
            <p className="mt-1">Unité ➔ Magasin ➔ Ateliers ➔ Unité</p>
            <div className="mt-6 border-t border-dashed border-ink-300 pt-1 text-[10px] text-ink-400">
              Cachet et signature
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}

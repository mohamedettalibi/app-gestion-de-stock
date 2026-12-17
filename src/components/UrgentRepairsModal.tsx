import { AlertTriangle, BellRing, ChevronRight } from "lucide-react";
import type { Reparation } from "../types";
import { formatDate, formatNumber } from "../lib/format";
import { situationLabel } from "../lib/reparation";
import { Badge, Button, Modal } from "./ui";

const MAX_ROWS = 6;

export function UrgentRepairsModal({
  open,
  onClose,
  repairs,
  onViewAll,
}: {
  open: boolean;
  onClose: () => void;
  repairs: Reparation[];
  onViewAll: () => void;
}) {
  const enInstance = repairs.filter((item) => item.situationActuelle === "INSTANCE").length;
  const enCours = repairs.length - enInstance;
  const visible = repairs.slice(0, MAX_ROWS);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Rappel : réparations à suivre"
      subtitle="Dossiers en instance ou sans situation dans votre périmètre"
      icon={<BellRing size={19} />}
      size="2xl"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Plus tard
          </Button>
          <Button
            rightIcon={<ChevronRight size={16} />}
            onClick={() => {
              onClose();
              onViewAll();
            }}
          >
            Voir les réparations
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-ink-200 bg-ink-50 px-3 py-1 text-[11px] font-semibold text-ink-600">
            <AlertTriangle size={12} className="text-brand-500" />
            {formatNumber(repairs.length)} dossier(s) à suivre
          </span>
          {enInstance > 0 ? (
            <Badge tone="amber" dot={false}>
              {formatNumber(enInstance)} en instance
            </Badge>
          ) : null}
          {enCours > 0 ? (
            <Badge tone="sky" dot={false}>
              {formatNumber(enCours)} en cours
            </Badge>
          ) : null}
        </div>

        <ul className="space-y-2">
          {visible.map((reparation) => (
            <li
              key={reparation.id}
              className="flex flex-col gap-2 rounded-xl border border-ink-100 bg-white px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-start gap-2.5">
                <Badge
                  tone={reparation.situationActuelle === "INSTANCE" ? "amber" : "sky"}
                  dot={false}
                >
                  {situationLabel(reparation.situationActuelle)}
                </Badge>
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-ink-800">
                    {reparation.designationMateriel}{" "}
                    <span className="font-mono text-[10px] font-medium text-ink-400">
                      N°{reparation.numeroOrdre}
                    </span>
                  </p>
                  <p className="mt-0.5 truncate text-[11px] text-ink-500">
                    {reparation.serviceNom} · reçu le {formatDate(reparation.datePerception)}
                  </p>
                </div>
              </div>
              <span className="shrink-0 font-mono text-[10px] text-ink-400">
                {reparation.numeroFicheArrivee || reparation.reference || "—"}
              </span>
            </li>
          ))}
        </ul>

        {repairs.length > MAX_ROWS ? (
          <p className="text-center text-[11px] text-ink-400">
            + {formatNumber(repairs.length - MAX_ROWS)} autre(s) dossier(s) dans le suivi des
            réparations.
          </p>
        ) : null}
      </div>
    </Modal>
  );
}

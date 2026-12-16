import { useEffect, useState, type FormEvent } from "react";
import { ArrowRightLeft, ClipboardList } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { statutLabel } from "../lib/reparation";
import { todayIso } from "../lib/format";
import {
  REPARATION_TRANSITIONS,
  type Reparation,
  type ReparationStatut,
} from "../types";
import { Button, Input, Modal, Select, Textarea } from "./ui";
import { useToast } from "./ToastProvider";

export function ReparationStatutModal({
  open,
  onClose,
  reparation,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  reparation: Reparation | null;
  onSaved: (reparation: Reparation) => void;
}) {
  const toast = useToast();
  const [statut, setStatut] = useState<ReparationStatut>("EN_COURS_REPARATION");
  const [diagnostic, setDiagnostic] = useState("");
  const [travaux, setTravaux] = useState("");
  const [pieces, setPieces] = useState("");
  const [dateFin, setDateFin] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const transitions = reparation
    ? REPARATION_TRANSITIONS[reparation.statutReparation]
    : [];

  useEffect(() => {
    if (!open || !reparation) return;
    const first = REPARATION_TRANSITIONS[reparation.statutReparation][0];
    setStatut(first ?? "EN_COURS_REPARATION");
    setDiagnostic(reparation.diagnosticTechnicien ?? "");
    setTravaux(reparation.travauxEffectues ?? "");
    setPieces(reparation.piecesRemplacees ?? "");
    setDateFin(reparation.dateFinReparation ?? todayIso());
    setError(null);
  }, [open, reparation]);

  if (!reparation) return null;

  const isTerminal = statut === "REPARE" || statut === "IRREPARABLE";

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const updated = await api.changeReparationStatut({
        id: reparation.id,
        statut,
        diagnosticTechnicien: diagnostic.trim() || null,
        travauxEffectues: travaux.trim() || null,
        piecesRemplacees: pieces.trim() || null,
        dateFinReparation: isTerminal ? dateFin || null : null,
      });
      toast.success(
        `Dossier ${updated.numeroReparation} : ${statutLabel(updated.statutReparation)}.`,
      );
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Changement de statut impossible.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      icon={<ArrowRightLeft size={19} />}
      title="Mettre à jour l'avancement"
      subtitle={`${reparation.numeroReparation} · ${statutLabel(reparation.statutReparation)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button
            type="submit"
            form="reparation-statut-form"
            loading={saving}
            disabled={transitions.length === 0}
          >
            Enregistrer le statut
          </Button>
        </>
      }
    >
      {transitions.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800">
          Ce dossier est dans un état terminal. Utilisez l'action d'expédition pour le
          clôturer et le retourner au service émetteur.
        </div>
      ) : (
        <form id="reparation-statut-form" onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
              {error}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Nouveau statut"
              required
              value={statut}
              onChange={(event) => setStatut(event.target.value as ReparationStatut)}
            >
              {transitions.map((option) => (
                <option key={option} value={option}>
                  {statutLabel(option)}
                </option>
              ))}
            </Select>
            <Input
              label="Date de fin de réparation"
              type="date"
              value={dateFin}
              min={reparation.dateReception}
              disabled={!isTerminal}
              onChange={(event) => setDateFin(event.target.value)}
              hint={
                isTerminal
                  ? "Obligatoire pour clôturer l'intervention."
                  : "Renseignée automatiquement à la clôture."
              }
            />
          </div>

          <Textarea
            label="Diagnostic technicien"
            rows={2}
            maxLength={4000}
            value={diagnostic}
            onChange={(event) => setDiagnostic(event.target.value)}
          />
          <Textarea
            label="Travaux effectués"
            rows={2}
            maxLength={4000}
            value={travaux}
            onChange={(event) => setTravaux(event.target.value)}
          />
          <Textarea
            label="Pièces remplacées"
            rows={2}
            maxLength={4000}
            value={pieces}
            onChange={(event) => setPieces(event.target.value)}
          />

          <div className="flex items-start gap-2 rounded-xl border border-ink-100 bg-ink-50 px-3.5 py-2.5 text-[11px] text-ink-500">
            <ClipboardList size={14} className="mt-0.5 shrink-0 text-ink-400" />
            Chaque changement est horodaté et enregistré dans la timeline du dossier et
            dans le journal d'audit.
          </div>
        </form>
      )}
    </Modal>
  );
}

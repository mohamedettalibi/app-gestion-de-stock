import { useEffect, useState, type FormEvent } from "react";
import { PackageCheck, ShieldCheck } from "lucide-react";
import { api, ApiError } from "../lib/api";
import { formatDate, todayIso } from "../lib/format";
import type { Reparation } from "../types";
import { Button, Input, Modal } from "./ui";
import { useToast } from "./ToastProvider";

export function ReparationExpeditionModal({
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
  const [dateSortie, setDateSortie] = useState(todayIso());
  const [bonSortie, setBonSortie] = useState("");
  const [destinataire, setDestinataire] = useState("");
  const [dateFin, setDateFin] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !reparation) return;
    setDateSortie(todayIso());
    setBonSortie("");
    setDestinataire(reparation.provenance);
    setDateFin(reparation.dateFinReparation ?? todayIso());
    setError(null);
  }, [open, reparation]);

  if (!reparation) return null;

  const ready =
    reparation.statutReparation === "REPARE" ||
    reparation.statutReparation === "IRREPARABLE";

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const updated = await api.expedierReparation({
        id: reparation.id,
        dateSortie,
        destinataireRetour: destinataire.trim() || null,
        bonSortie: bonSortie.trim(),
        dateFinReparation: dateFin || null,
      });
      toast.success(
        `Dossier ${updated.numeroReparation} expédié / retourné (bon ${updated.bonSortie}).`,
      );
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Expédition impossible.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      icon={<PackageCheck size={19} />}
      title="Expédition / retour du matériel"
      subtitle={`${reparation.numeroReparation} · ${reparation.nomMateriel}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Annuler
          </Button>
          <Button
            type="submit"
            form="reparation-expedition-form"
            loading={saving}
            disabled={!ready}
          >
            Confirmer l'expédition
          </Button>
        </>
      }
    >
      <form id="reparation-expedition-form" onSubmit={handleSubmit} className="space-y-4">
        {!ready ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            L'expédition exige un dossier « Réparé » ou « Irréparable ».
          </div>
        ) : (
          <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
            <ShieldCheck size={15} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">Dossier prêt à expédier</p>
              <p className="mt-0.5 text-[11px] text-emerald-700/80">
                Réception le {formatDate(reparation.dateReception)} · Technicien{" "}
                {reparation.technicienResponsable}
              </p>
            </div>
          </div>
        )}

        {error ? (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
            {error}
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Date de sortie"
            type="date"
            required
            value={dateSortie}
            min={reparation.dateReception}
            onChange={(event) => setDateSortie(event.target.value)}
          />
          <Input
            label="Bon de sortie"
            required
            maxLength={150}
            value={bonSortie}
            onChange={(event) => setBonSortie(event.target.value)}
            placeholder="Ex. BS-2026-001"
            hint="Référence obligatoire du bon de retour."
          />
          <Input
            label="Destinataire du retour"
            maxLength={200}
            value={destinataire}
            onChange={(event) => setDestinataire(event.target.value)}
          />
          <Input
            label="Date de fin de réparation"
            type="date"
            value={dateFin}
            min={reparation.dateReception}
            onChange={(event) => setDateFin(event.target.value)}
          />
        </div>
      </form>
    </Modal>
  );
}

import { useEffect, useMemo, useState } from "react";
import {
  CircleAlert,
  CircleCheck,
  FileSpreadsheet,
  Upload,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { formatDate, formatNumber } from "../lib/format";
import { natureLabel, situationLabel } from "../lib/reparation";
import type {
  ReparationImportPreview,
  ReparationImportReport,
  Service,
} from "../types";
import { Badge, Button, Modal, Select } from "./ui";
import { useToast } from "./ToastProvider";

export function ReparationImportModal({
  open,
  onClose,
  onImported,
  services,
  isGlobal,
  userServiceId,
  userServiceNom,
  defaultServiceId,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
  services: Service[];
  isGlobal: boolean;
  userServiceId: number | null;
  userServiceNom: string | null;
  defaultServiceId?: number | null;
}) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [serviceId, setServiceId] = useState("");
  const [preview, setPreview] = useState<ReparationImportPreview | null>(null);
  const [report, setReport] = useState<ReparationImportReport | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setReport(null);
    setPreview(null);
    setError(null);
    setImporting(false);
    setAnalyzing(false);
    const preferred = defaultServiceId
      ? services.find((service) => service.id === defaultServiceId)
      : null;
    setServiceId(
      isGlobal
        ? preferred
          ? String(preferred.id)
          : services[0]
            ? String(services[0].id)
            : ""
        : userServiceId
          ? String(userServiceId)
          : "",
    );
  }, [open, isGlobal, services, userServiceId, defaultServiceId]);

  const targetServiceId = useMemo(() => {
    const value = Number(serviceId);
    return Number.isFinite(value) && value > 0 ? value : null;
  }, [serviceId]);

  const handleAnalyze = async () => {
    if (!file) {
      setError("Sélectionnez d'abord un fichier Excel ou CSV.");
      return;
    }
    if (isGlobal && !targetServiceId) {
      setError("Sélectionnez l'atelier de destination.");
      return;
    }
    setError(null);
    setReport(null);
    setPreview(null);
    setAnalyzing(true);
    try {
      const result = await api.previewReparationsImport(file, targetServiceId);
      setPreview(result);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Analyse du fichier impossible.");
    } finally {
      setAnalyzing(false);
    }
  };

  const handleImport = async () => {
    if (!file || !preview) return;
    setError(null);
    setImporting(true);
    try {
      const result = await api.importReparationsFile(file, targetServiceId);
      setReport(result);
      toast.success(
        `${result.imported} réparation(s) importée(s) dans « ${preview.serviceNom} ».`,
        "Import terminé",
      );
      if (result.imported > 0) onImported();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Import impossible.");
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="3xl"
      icon={<Upload size={19} />}
      title="Importer depuis Excel"
      subtitle="Reprise de l'archive existante (.xlsx, .xls ou .csv) au format officiel SUIVI REPARATIONS ATELIER"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={importing}>
            Fermer
          </Button>
          <Button
            variant="secondary"
            onClick={handleAnalyze}
            loading={analyzing}
            disabled={!file || importing}
          >
            Analyser le fichier
          </Button>
          <Button
            onClick={handleImport}
            loading={importing}
            disabled={!preview || preview.validRows === 0 || Boolean(report)}
          >
            Importer {preview ? `${formatNumber(preview.validRows)} ligne(s)` : "les lignes valides"}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700"
          >
            <CircleAlert size={15} className="mt-0.5 shrink-0" />
            {error}
          </div>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-ink-700">
              Fichier à importer
            </label>
            <input
              type="file"
              accept=".xlsx,.xls,.xlsb,.csv"
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                setPreview(null);
                setReport(null);
                setError(null);
              }}
              className="block w-full cursor-pointer rounded-xl border border-ink-200 bg-surface px-3 py-2 text-xs text-ink-700 file:mr-3 file:rounded-lg file:border-0 file:bg-night file:px-3 file:py-1.5 file:text-[11px] file:font-semibold file:text-white"
            />
            <p className="mt-1.5 text-[11px] text-ink-400">
              Colonnes attendues : N°ORDRE, DATE PERCEPTION, REFERENCE, N° FICHE ARRIVEE,
              DESIGNATION MAT, N°SERIE, UNTE, PANNE SIGNALER, DIAGNOSTIC INTERNE, nature
              d'intervention, fiche diagnostic, situation actuelle, DATE REVERSMENT,
              REFERENCE, OBSERVATION.
            </p>
          </div>
          <div>
            {isGlobal ? (
              <Select
                label="Atelier de destination"
                required
                value={serviceId}
                onChange={(event) => {
                  setServiceId(event.target.value);
                  setPreview(null);
                  setReport(null);
                }}
              >
                <option value="">Sélectionner un atelier</option>
                {services.map((service) => (
                  <option key={service.id} value={service.id}>
                    {service.nom}
                  </option>
                ))}
              </Select>
            ) : (
              <div>
                <span className="mb-1.5 block text-xs font-semibold text-ink-700">
                  Atelier de destination
                </span>
                <div className="flex h-[42px] items-center rounded-xl border border-ink-200 bg-ink-50 px-3 text-xs font-medium text-ink-600">
                  {userServiceNom ?? "Votre atelier"}
                </div>
                <p className="mt-1.5 text-[11px] text-ink-400">
                  L'import est automatiquement affecté à votre atelier.
                </p>
              </div>
            )}
          </div>
        </div>

        {report ? (
          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-xs text-emerald-900">
            <div className="flex items-center gap-2 font-semibold">
              <CircleCheck size={16} />
              Import terminé : {formatNumber(report.imported)} ligne(s) importée(s)
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge tone="emerald" dot={false}>
                Importées : {formatNumber(report.imported)}
              </Badge>
              <Badge tone="amber" dot={false}>
                Doublons ignorés : {formatNumber(report.skippedDuplicates)}
              </Badge>
              <Badge tone="rose" dot={false}>
                Erreurs : {formatNumber(report.skippedErrors)}
              </Badge>
              <Badge tone="slate" dot={false}>
                Lignes analysées : {formatNumber(report.totalRows)}
              </Badge>
            </div>
            {report.errors.length > 0 ? (
              <IssueList title="Lignes en erreur (non importées)" issues={report.errors} tone="rose" />
            ) : null}
            {report.duplicates.length > 0 ? (
              <IssueList title="Doublons ignorés" issues={report.duplicates} tone="amber" />
            ) : null}
          </div>
        ) : null}

        {preview && !report ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-ink-100 bg-surface p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-ink-400">
                  Lignes analysées
                </p>
                <p className="mt-1 text-lg font-bold text-ink-900">
                  {formatNumber(preview.totalRows)}
                </p>
              </div>
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/50 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-600">
                  Lignes valides
                </p>
                <p className="mt-1 text-lg font-bold text-emerald-700">
                  {formatNumber(preview.validRows)}
                </p>
              </div>
              <div className="rounded-xl border border-amber-100 bg-amber-50/60 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-600">
                  Doublons
                </p>
                <p className="mt-1 text-lg font-bold text-amber-700">
                  {formatNumber(preview.duplicateRows)}
                </p>
              </div>
              <div className="rounded-xl border border-rose-100 bg-rose-50/60 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-rose-600">
                  Lignes en erreur
                </p>
                <p className="mt-1 text-lg font-bold text-rose-700">
                  {formatNumber(preview.errorRows)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-500">
              <FileSpreadsheet size={14} className="text-brand-500" />
              <span>
                Fichier <strong className="text-ink-700">{preview.fileName}</strong> · Atelier
                cible : <strong className="text-ink-700">{preview.serviceNom}</strong> ·
                Colonnes détectées : {formatNumber(preview.columnsDetected.length)}
              </span>
            </div>

            {preview.errors.length > 0 ? (
              <IssueList title="Lignes en erreur (ignorées)" issues={preview.errors} tone="rose" />
            ) : null}
            {preview.duplicates.length > 0 ? (
              <IssueList title="Doublons détectés (ignorés)" issues={preview.duplicates} tone="amber" />
            ) : null}

            {preview.rows.length > 0 ? (
              <div className="overflow-hidden rounded-xl border border-ink-100">
                <div className="border-b border-ink-100 bg-ink-50/60 px-4 py-2.5 text-[11px] font-semibold text-ink-600">
                  Aperçu des lignes valides ({formatNumber(preview.validRows)})
                </div>
                <div className="max-h-64 overflow-auto">
                  <table className="w-full min-w-[760px] text-left text-[11px]">
                    <thead className="sticky top-0 bg-surface text-[10px] uppercase tracking-wide text-ink-400">
                      <tr className="border-b border-ink-100">
                        <th className="px-3 py-2 font-semibold">N°ORDRE</th>
                        <th className="px-3 py-2 font-semibold">DATE PERCEPTION</th>
                        <th className="px-3 py-2 font-semibold">REFERENCE</th>
                        <th className="px-3 py-2 font-semibold">DESIGNATION MAT</th>
                        <th className="px-3 py-2 font-semibold">N°SERIE</th>
                        <th className="px-3 py-2 font-semibold">NATURE</th>
                        <th className="px-3 py-2 font-semibold">SITUATION</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-50">
                      {preview.rows.map((row, index) => (
                        <tr key={`${row.numeroOrdre ?? "auto"}-${index}`}>
                          <td className="px-3 py-2 font-mono text-ink-700">
                            {row.numeroOrdre ?? "auto"}
                          </td>
                          <td className="px-3 py-2 text-ink-600">
                            {formatDate(row.datePerception)}
                          </td>
                          <td className="px-3 py-2 text-ink-600">{row.reference || "—"}</td>
                          <td className="px-3 py-2 font-medium text-ink-800">
                            {row.designationMateriel}
                          </td>
                          <td className="px-3 py-2 text-ink-600">{row.numeroSerie || "—"}</td>
                          <td className="px-3 py-2 text-ink-600">
                            {row.natureIntervention ? natureLabel(row.natureIntervention) : "—"}
                          </td>
                          <td className="px-3 py-2 text-ink-600">
                            {row.situationActuelle ? situationLabel(row.situationActuelle) : "En cours"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </>
        ) : null}
      </div>
    </Modal>
  );
}

function IssueList({
  title,
  issues,
  tone,
}: {
  title: string;
  issues: { row: number; message: string }[];
  tone: "rose" | "amber";
}) {
  return (
    <details className="rounded-xl border border-ink-100 bg-surface/70 px-3.5 py-2.5" open={issues.length <= 5}>
      <summary className="cursor-pointer text-[11px] font-semibold text-ink-700">
        {title} ({issues.length})
      </summary>
      <ul className="mt-2 space-y-1 text-[11px]">
        {issues.slice(0, 100).map((issue, index) => (
          <li
            key={`${issue.row}-${index}`}
            className={tone === "rose" ? "text-rose-700" : "text-amber-700"}
          >
            Ligne {issue.row} : {issue.message}
          </li>
        ))}
        {issues.length > 100 ? (
          <li className="text-ink-400">… et {issues.length - 100} autre(s) ligne(s).</li>
        ) : null}
      </ul>
    </details>
  );
}

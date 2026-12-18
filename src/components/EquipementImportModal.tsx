import { useEffect, useMemo, useState } from "react";
import {
  CircleAlert,
  CircleCheck,
  FileSpreadsheet,
  Upload,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { formatDate, formatNumber, shortServiceName } from "../lib/format";
import type {
  Equipement,
  EquipementEtat,
  EquipementPayload,
  Service,
} from "../types";
import { ETATS } from "../types";
import { Badge, Button, Modal, Select } from "./ui";
import { useToast } from "./ToastProvider";

interface PreviewRow {
  rowNumber: number;
  serviceNom: string;
  payload: EquipementPayload;
  designate: string;
  reference: string;
}

interface PreviewIssue {
  row: number;
  message: string;
}

interface ImportPreview {
  fileName: string;
  totalRows: number;
  validRows: number;
  duplicateRows: number;
  errorRows: number;
  rows: PreviewRow[];
  errors: PreviewIssue[];
  duplicates: PreviewIssue[];
}

interface ImportReport {
  imported: number;
  failed: number;
  errors: PreviewIssue[];
}

const ETAT_ALIASES: Record<string, EquipementEtat> = {
  fonctionnel: "Fonctionnel",
  disponible: "Fonctionnel",
  operationnel: "Fonctionnel",
  "en panne": "En panne",
  panne: "En panne",
  "hors service": "En panne",
  "en reparation": "En réparation",
  reparation: "En réparation",
  "en attente": "En attente",
  attente: "En attente",
  reforme: "Réformé",
};

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function normalizeKey(value: string): string {
  return normalizeText(value)
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

function parseEtat(value: string): EquipementEtat | null {
  const normalized = normalizeText(value).replace(/[^a-z]+/g, " ").trim();
  if (!normalized) return null;
  if (ETAT_ALIASES[normalized]) return ETAT_ALIASES[normalized];
  return (
    ETATS.find((etat) => normalizeText(etat) === normalized) ?? null
  );
}

function dateToIso(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/** Renvoie une date ISO (AAAA-MM-JJ), "" si vide, null si invalide. */
function parseDateCell(value: unknown): string | null {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : dateToIso(value);
  }
  if (typeof value === "number" && value > 20000 && value < 80000) {
    // Numéro de série Excel si la cellule n'a pas été convertie en Date.
    const millis = Math.round((value - 25569) * 86_400_000);
    return dateToIso(new Date(millis));
  }
  const text = String(value).trim();
  if (!text) return "";
  if (/^\d{4}-\d{2}-\d{2}/.test(text)) return text.slice(0, 10);
  const match = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text);
  if (match) {
    return `${match[3]}-${match[2].padStart(2, "0")}-${match[1].padStart(2, "0")}`;
  }
  const parsed = new Date(text);
  return Number.isNaN(parsed.getTime()) ? null : dateToIso(parsed);
}

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? "" : dateToIso(value);
  }
  return String(value).trim();
}

function serviceCandidates(services: Service[], value: string): Service | null {
  const normalized = normalizeText(value).trim();
  if (!normalized) return null;
  return (
    services.find((service) => {
      const full = normalizeText(service.nom);
      const short = normalizeText(shortServiceName(service.nom));
      return (
        full === normalized ||
        short === normalized ||
        normalized.includes(short) ||
        full.includes(normalized)
      );
    }) ?? null
  );
}

export function EquipementImportModal({
  open,
  onClose,
  onImported,
  services,
  existing,
  isGlobal,
  userServiceId,
  userServiceNom,
  defaultServiceId,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
  services: Service[];
  existing: Equipement[];
  isGlobal: boolean;
  userServiceId: number | null;
  userServiceNom: string | null;
  defaultServiceId?: number | null;
}) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [targetServiceId, setTargetServiceId] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setPreview(null);
    setReport(null);
    setError(null);
    setAnalyzing(false);
    setImporting(false);
    setProgress(0);
    const preferred = defaultServiceId
      ? services.find((service) => service.id === defaultServiceId)
      : null;
    const fallback = preferred ?? services[0];
    setTargetServiceId(fallback ? String(fallback.id) : "");
  }, [open, services, defaultServiceId]);

  const targetService = useMemo(
    () => services.find((service) => String(service.id) === targetServiceId) ?? null,
    [services, targetServiceId],
  );

  const resetAnalysis = () => {
    setPreview(null);
    setReport(null);
    setError(null);
  };

  const handleAnalyze = async () => {
    if (!file) {
      setError("Sélectionnez d'abord un fichier Excel ou CSV.");
      return;
    }
    if (isGlobal && !targetService) {
      setError("Sélectionnez l'atelier de destination par défaut.");
      return;
    }
    setError(null);
    setReport(null);
    setPreview(null);
    setAnalyzing(true);

    try {
      const XLSX = await import("xlsx");
      const workbook = file.name.toLowerCase().endsWith(".csv")
        ? XLSX.read(await file.text(), { type: "string", cellDates: true })
        : XLSX.read(await file.arrayBuffer(), {
            type: "array",
            cellDates: true,
          });

      const sheetName = workbook.SheetNames[0];
      const sheet = sheetName ? workbook.Sheets[sheetName] : undefined;
      if (!sheet) {
        throw new Error("Le classeur ne contient aucune feuille exploitable.");
      }
      const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: "",
      });

      const forcedService =
        !isGlobal && userServiceId
          ? { id: userServiceId, nom: userServiceNom ?? "Mon atelier" }
          : null;

      const existingSeries = new Set(
        existing.map((item) => item.numeroSerie.trim().toLowerCase()),
      );
      const existingNumbers = new Set(
        existing.map(
          (item) =>
            `${item.serviceId}|${item.numeroReparation.trim().toLowerCase()}`,
        ),
      );
      const seenSeries = new Set<string>();
      const seenNumbers = new Set<string>();

      const rows: PreviewRow[] = [];
      const errors: PreviewIssue[] = [];
      const duplicates: PreviewIssue[] = [];
      let totalRows = 0;

      rawRows.forEach((raw, index) => {
        const rowNumber = index + 2;
        const entries = Object.entries(raw)
          .map(([key, value]) => [normalizeKey(key), value] as const)
          .filter(([key]) => key.length > 0);
        if (entries.every(([, value]) => cellText(value) === "")) return;
        totalRows += 1;

        const get = (predicate: (key: string) => boolean): unknown => {
          const found = entries.find(([key]) => predicate(key));
          return found ? found[1] : "";
        };

        const serviceRaw = cellText(
          get(
            (key) =>
              key === "service" ||
              key === "atelier" ||
              key.includes("service") ||
              key.includes("atelier"),
          ),
        );
        const numeroReparation = cellText(
          get(
            (key) =>
              (key.includes("reparation") && !key.includes("etat")) ||
              key === "code" ||
              key.includes("numero_ordre") ||
              key === "n_ordre",
          ),
        );
        const reference = cellText(
          get((key) => key.includes("reference") && !key.includes("reversement")),
        );
        const nomMateriel = cellText(
          get(
            (key) =>
              (key.includes("nom") && key.includes("materiel")) ||
              key.includes("designation") ||
              key.includes("libelle"),
          ),
        );
        const marque = cellText(get((key) => key === "marque" || key === "brand"));
        const modele = cellText(get((key) => key === "modele" || key === "model"));
        const numeroSerie = cellText(get((key) => key.includes("serie")));
        const quantiteRaw = get(
          (key) =>
            key.includes("quantite") || key === "qte" || key === "qty",
        );
        const unite = cellText(get((key) => key.includes("unite")));
        const etatRaw = cellText(
          get((key) => key.includes("etat") || key === "statut"),
        );
        const dateEntreeRaw = get(
          (key) =>
            key.includes("date") &&
            (key.includes("entree") || key.includes("acquisition")),
        );
        const dateSortieRaw = get(
          (key) =>
            key.includes("date") &&
            (key.includes("sortie") || key.includes("sorti")),
        );
        const technicienResponsable = cellText(
          get((key) => key.includes("technicien") || key.includes("responsable")),
        );
        const observation = cellText(
          get(
            (key) =>
              key.includes("observation") ||
              key.includes("remarque") ||
              key.includes("commentaire"),
          ),
        );

        const issues: string[] = [];

        const service =
          forcedService ??
          serviceCandidates(services, serviceRaw) ??
          targetService;
        if (!service) issues.push("atelier introuvable");

        if (!numeroReparation) issues.push("n° réparation manquant");
        if (!reference) issues.push("référence manquante");
        if (!nomMateriel) issues.push("désignation manquante");
        if (!marque) issues.push("marque manquante");
        if (!modele) issues.push("modèle manquant");
        if (!numeroSerie) issues.push("n° série manquant");
        if (!unite) issues.push("unité manquante");
        if (!technicienResponsable) issues.push("technicien manquant");

        const quantiteText = cellText(quantiteRaw).replace(",", ".");
        const quantite = Number(quantiteText || "0");
        if (!Number.isInteger(quantite) || quantite < 1 || quantite > 1_000_000) {
          issues.push("quantité invalide");
        }

        const etatMateriel = parseEtat(etatRaw);
        if (!etatMateriel) {
          issues.push(`état invalide${etatRaw ? ` (« ${etatRaw} »)` : ""}`);
        }

        const dateEntree = parseDateCell(dateEntreeRaw);
        if (dateEntree === null || dateEntree === "") {
          issues.push("date d'entrée invalide ou manquante");
        }
        const dateSortie = parseDateCell(dateSortieRaw);
        if (dateSortie === null) {
          issues.push("date de sortie invalide");
        }
        if (
          dateEntree &&
          dateSortie &&
          dateEntree > dateSortie
        ) {
          issues.push("date de sortie antérieure à la date d'entrée");
        }

        if (issues.length > 0 || !service || !etatMateriel || !dateEntree) {
          errors.push({ row: rowNumber, message: issues.join(", ") || "ligne invalide" });
          return;
        }

        const serieKey = numeroSerie.toLowerCase();
        const numeroKey = `${service.id}|${numeroReparation.toLowerCase()}`;
        if (
          existingSeries.has(serieKey) ||
          existingNumbers.has(numeroKey) ||
          seenSeries.has(serieKey) ||
          seenNumbers.has(numeroKey)
        ) {
          duplicates.push({
            row: rowNumber,
            message: existingSeries.has(serieKey)
              ? `n° série « ${numeroSerie} » déjà présent`
              : existingNumbers.has(numeroKey)
                ? `n° réparation « ${numeroReparation} » déjà présent dans ${service.nom}`
                : "doublon présent plusieurs fois dans le fichier",
          });
          return;
        }
        seenSeries.add(serieKey);
        seenNumbers.add(numeroKey);

        rows.push({
          rowNumber,
          serviceNom: service.nom,
          designate: nomMateriel,
          reference: reference || numeroReparation,
          payload: {
            serviceId: service.id,
            numeroReparation,
            reference,
            nomMateriel,
            marque,
            modele,
            numeroSerie,
            quantite,
            unite,
            etatMateriel,
            dateEntree,
            dateSortie: dateSortie || null,
            technicienResponsable,
            observation: observation || null,
          },
        });
      });

      if (totalRows === 0) {
        throw new Error("Aucune ligne de matériel détectée dans le fichier.");
      }

      setPreview({
        fileName: file.name,
        totalRows,
        validRows: rows.length,
        duplicateRows: duplicates.length,
        errorRows: errors.length,
        rows,
        errors,
        duplicates,
      });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : err instanceof Error
            ? err.message
            : "Analyse du fichier impossible.",
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleImport = async () => {
    if (!preview || preview.rows.length === 0) return;
    setError(null);
    setImporting(true);
    setProgress(0);
    const importErrors: PreviewIssue[] = [];
    let imported = 0;

    for (let index = 0; index < preview.rows.length; index += 1) {
      const row = preview.rows[index];
      try {
        await api.createEquipement(row.payload);
        imported += 1;
      } catch (err) {
        importErrors.push({
          row: row.rowNumber,
          message:
            err instanceof ApiError
              ? err.message
              : "Création impossible pour cette ligne.",
        });
      }
      setProgress(index + 1);
    }

    const result: ImportReport = {
      imported,
      failed: importErrors.length,
      errors: importErrors,
    };
    setReport(result);
    setImporting(false);

    if (imported > 0) {
      toast.success(
        `${formatNumber(imported)} matériel(s) importé(s) depuis « ${preview.fileName} ».`,
        "Import Excel terminé",
      );
      onImported();
    } else {
      toast.error(
        "Aucun matériel n'a pu être importé. Vérifiez les erreurs ci-dessous.",
        "Import impossible",
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        if (!importing) onClose();
      }}
      size="3xl"
      icon={<Upload size={19} />}
      title="Importer depuis Excel"
      subtitle="Ajout en masse de matériel (.xlsx, .xls ou .csv) via le modèle d'inventaire"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={importing}>
            Fermer
          </Button>
          <Button
            variant="secondary"
            onClick={handleAnalyze}
            loading={analyzing}
            disabled={!file || importing || Boolean(report)}
          >
            Analyser le fichier
          </Button>
          <Button
            onClick={handleImport}
            loading={importing}
            disabled={
              !preview ||
              preview.validRows === 0 ||
              analyzing ||
              Boolean(report)
            }
          >
            {importing
              ? `Import ${progress}/${preview?.validRows ?? 0}…`
              : `Importer ${
                  preview ? `${formatNumber(preview.validRows)} ligne(s)` : "les lignes valides"
                }`}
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
                resetAnalysis();
              }}
              className="block w-full cursor-pointer rounded-xl border border-ink-200 bg-surface px-3 py-2 text-xs text-ink-700 file:mr-3 file:rounded-lg file:border-0 file:bg-night file:px-3 file:py-1.5 file:text-[11px] file:font-semibold file:text-white"
            />
            <p className="mt-1.5 text-[11px] leading-relaxed text-ink-400">
              Colonnes reconnues : Service / Atelier, N° réparation, Référence, Nom du
              matériel, Marque, Modèle, N° série, Quantité, Unité, État du matériel,
              Date d'entrée, Date de sortie, Technicien responsable, Observation.
            </p>
          </div>
          <div>
            {isGlobal ? (
              <Select
                label="Atelier par défaut"
                value={targetServiceId}
                onChange={(event) => {
                  setTargetServiceId(event.target.value);
                  resetAnalysis();
                }}
              >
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
                  {userServiceNom ?? "Mon atelier"}
                </div>
              </div>
            )}
            <p className="mt-1.5 text-[11px] leading-relaxed text-ink-400">
              {isGlobal
                ? "La colonne Service/Atelier du fichier prime si elle correspond à un atelier connu ; sinon l'atelier par défaut est utilisé."
                : "Toutes les lignes sont automatiquement affectées à votre atelier."}
            </p>
          </div>
        </div>

        {preview ? (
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
        ) : null}

        {report ? (
          <div className="space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-4 text-xs text-emerald-900">
            <div className="flex items-center gap-2 font-semibold">
              <CircleCheck size={16} />
              Import terminé : {formatNumber(report.imported)} matériel(s) créé(s)
              {report.failed > 0 ? ` · ${formatNumber(report.failed)} échec(s)` : ""}
            </div>
            {report.errors.length > 0 ? (
              <IssueList
                title="Lignes refusées par le serveur"
                issues={report.errors}
                tone="rose"
              />
            ) : null}
          </div>
        ) : null}

        {preview && !report ? (
          <>
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-ink-500">
              <FileSpreadsheet size={14} className="text-brand-500" />
              <span>
                Fichier <strong className="text-ink-700">{preview.fileName}</strong>
              </span>
              <Badge tone="emerald" dot={false}>
                {formatNumber(preview.validRows)} prête(s)
              </Badge>
              {preview.duplicateRows > 0 ? (
                <Badge tone="amber" dot={false}>
                  {formatNumber(preview.duplicateRows)} doublon(s) ignoré(s)
                </Badge>
              ) : null}
              {preview.errorRows > 0 ? (
                <Badge tone="rose" dot={false}>
                  {formatNumber(preview.errorRows)} en erreur
                </Badge>
              ) : null}
            </div>

            {preview.errors.length > 0 ? (
              <IssueList title="Lignes en erreur (ignorées)" issues={preview.errors} tone="rose" />
            ) : null}
            {preview.duplicates.length > 0 ? (
              <IssueList
                title="Doublons détectés (ignorés)"
                issues={preview.duplicates}
                tone="amber"
              />
            ) : null}

            {preview.rows.length > 0 ? (
              <div className="overflow-hidden rounded-xl border border-ink-100">
                <div className="border-b border-ink-100 bg-ink-50/60 px-4 py-2.5 text-[11px] font-semibold text-ink-600">
                  Aperçu des lignes valides ({formatNumber(preview.rows.length)})
                </div>
                <div className="max-h-64 overflow-auto">
                  <table className="w-full min-w-[860px] text-left text-[11px]">
                    <thead className="sticky top-0 bg-surface text-[10px] uppercase tracking-wide text-ink-400">
                      <tr className="border-b border-ink-100">
                        <th className="px-3 py-2 font-semibold">Code / Réf.</th>
                        <th className="px-3 py-2 font-semibold">Désignation</th>
                        <th className="px-3 py-2 font-semibold">Atelier</th>
                        <th className="px-3 py-2 font-semibold">N° série</th>
                        <th className="px-3 py-2 font-semibold">Qté</th>
                        <th className="px-3 py-2 font-semibold">État</th>
                        <th className="px-3 py-2 font-semibold">Entrée</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink-50">
                      {preview.rows.slice(0, 100).map((row) => (
                        <tr key={`${row.rowNumber}-${row.payload.numeroSerie}`}>
                          <td className="px-3 py-2 font-mono text-ink-700">
                            {row.reference}
                          </td>
                          <td className="max-w-[220px] truncate px-3 py-2 font-medium text-ink-800">
                            {row.designate}
                          </td>
                          <td className="px-3 py-2 text-ink-600">
                            {shortServiceName(row.serviceNom)}
                          </td>
                          <td className="px-3 py-2 font-mono text-ink-600">
                            {row.payload.numeroSerie}
                          </td>
                          <td className="px-3 py-2 text-ink-600">
                            {formatNumber(row.payload.quantite)}
                          </td>
                          <td className="px-3 py-2 text-ink-600">
                            {row.payload.etatMateriel}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2 text-ink-600">
                            {formatDate(row.payload.dateEntree)}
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
  issues: PreviewIssue[];
  tone: "rose" | "amber";
}) {
  return (
    <details
      className="rounded-xl border border-ink-100 bg-surface/70 px-3.5 py-2.5"
      open={issues.length <= 5}
    >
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
          <li className="text-ink-400">
            … et {issues.length - 100} autre(s) ligne(s).
          </li>
        ) : null}
      </ul>
    </details>
  );
}

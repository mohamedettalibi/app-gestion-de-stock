import { useEffect, useMemo, useRef, useState } from "react";
import {
  Boxes,
  ChevronDown,
  CircleAlert,
  ClipboardList,
  Download,
  Eye,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FilterX,
  History,
  PackageOpen,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  Upload,
  Wrench,
  X,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, ApiError, isDesktopRuntime } from "../lib/api";
import { cx, formatDate, formatNumber, shortServiceName } from "../lib/format";
import { ageInDays, buildMonthlyTrend, currentMonthKey } from "../lib/trend";
import {
  EQUIPEMENT_ETAT_CLASSES,
  equipementCategorie,
  equipementEmplacement,
  equipementEtatLabel,
} from "../lib/equipement";
import {
  natureLabel,
  REPARATION_NATURE_TONES,
  REPARATION_SITUATION_TONES,
  situationLabel,
} from "../lib/reparation";
import {
  ETATS,
  REPARATION_NATURES,
  REPARATION_NATURE_LABELS,
  REPARATION_SITUATIONS,
  REPARATION_SITUATION_LABELS,
  roleCanWrite,
  roleHasGlobalScope,
} from "../types";
import type {
  Equipement,
  EquipementFilters,
  Reparation,
  ReparationFilters,
  Service,
} from "../types";
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Input,
  LoadingState,
  Select,
} from "../components/ui";
import { SparkKpiCard } from "../components/Sparkline";
import { DataPagination } from "../components/DataPagination";
import { useToast } from "../components/ToastProvider";
import { EquipementFormModal } from "../components/EquipementFormModal";
import { InterventionModal } from "../components/InterventionModal";
import { EquipementDetailModal } from "../components/EquipementDetailModal";
import { EquipementImportModal } from "../components/EquipementImportModal";
import { ReparationFormModal } from "../components/ReparationFormModal";
import { ReparationDetailModal } from "../components/ReparationDetailModal";
import { ReparationImportModal } from "../components/ReparationImportModal";

type AtelierTab = "stock" | "repair" | "history" | "pieces";
type HistoryType = "RECEPTION" | "EXPEDITION" | "RETOUR";
type PieceKind = "PIECE" | "CONSOMMABLE";

interface HistoryEntry {
  id: string;
  type: HistoryType;
  date: string;
  label: string;
  detail: string;
  actor: string;
  reparation: Reparation;
}

interface PieceEntry {
  id: string;
  kind: PieceKind;
  reference: string;
  designation: string;
  detail: string;
  date: string;
  status: string;
  quantity: string;
  reparation?: Reparation;
  equipement?: Equipement;
}

const HISTORY_TYPE_LABELS: Record<HistoryType, string> = {
  RECEPTION: "Réception",
  EXPEDITION: "Expédition",
  RETOUR: "Retour / clôture",
};

const HISTORY_TYPE_TONES: Record<HistoryType, "sky" | "amber" | "emerald"> = {
  RECEPTION: "sky",
  EXPEDITION: "amber",
  RETOUR: "emerald",
};

function closureDate(reparation: Reparation): string {
  return (
    reparation.dateReversement ||
    reparation.updatedAt ||
    reparation.createdAt ||
    reparation.datePerception
  );
}

function inDateRange(value: string | null | undefined, from: string, to: string): boolean {
  if (!from && !to) return true;
  const normalized = (value ?? "").slice(0, 10);
  if (!normalized) return false;
  if (from && normalized < from) return false;
  if (to && normalized > to) return false;
  return true;
}

function FilterField({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("min-w-0", className)}>
      <span className="mb-1 block truncate text-[10px] font-medium text-ink-400">
        {label}
      </span>
      {children}
    </div>
  );
}

function EtatPill({ etat }: { etat: string }) {
  return (
    <span
      title={etat}
      className={cx(
        "inline-flex items-center whitespace-nowrap rounded-md border px-1.5 py-0.5 text-[9.5px] font-semibold",
        EQUIPEMENT_ETAT_CLASSES[etat] ?? "border-white/10 bg-white/[0.06] text-ink-400",
      )}
    >
      {equipementEtatLabel(etat)}
    </span>
  );
}

export function AtelierPage({
  service,
  onBack,
}: {
  service: Service | null;
  onBack: () => void;
}) {
  const { user, services } = useAuth();
  const toast = useToast();
  const isAdmin = user?.role === "ADMIN";
  const isGlobal = roleHasGlobalScope(user?.role);
  const canWrite = roleCanWrite(user?.role);
  const canManageEquipment = isGlobal && canWrite;

  const [tab, setTab] = useState<AtelierTab>(
    service?.gestionStock ? "stock" : "repair",
  );
  const [equipements, setEquipements] = useState<Equipement[]>([]);
  const [reparations, setReparations] = useState<Reparation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [etat, setEtat] = useState("");
  const [situation, setSituation] = useState("");
  const [nature, setNature] = useState("");
  const [historyType, setHistoryType] = useState("");
  const [pieceType, setPieceType] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [page, setPage] = useState(1);
  const pageSize = 8;

  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exporting, setExporting] = useState<"excel" | "csv" | null>(null);
  const [lastExport, setLastExport] = useState<{
    path: string;
    count: number;
    format: string;
  } | null>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [equipmentFormOpen, setEquipmentFormOpen] = useState(false);
  const [equipmentTarget, setEquipmentTarget] = useState<Equipement | null>(null);
  const [equipmentDetail, setEquipmentDetail] = useState<Equipement | null>(null);
  const [interventionTarget, setInterventionTarget] = useState<Equipement | null>(null);
  const [equipmentDeleteTarget, setEquipmentDeleteTarget] = useState<Equipement | null>(
    null,
  );
  const [repairFormOpen, setRepairFormOpen] = useState(false);
  const [repairTarget, setRepairTarget] = useState<Reparation | null>(null);
  const [repairDetail, setRepairDetail] = useState<Reparation | null>(null);
  const [repairDeleteTarget, setRepairDeleteTarget] = useState<Reparation | null>(null);
  const [deleting, setDeleting] = useState(false);

  const serviceId = service?.id ?? null;
  const canStock = Boolean(service?.gestionStock);
  const canRepair = Boolean(service?.gestionReparation);

  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(searchInput.trim()), 260);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setPage(1);
  }, [search, category, etat, situation, nature, historyType, pieceType, dateFrom, dateTo, tab]);

  useEffect(() => {
    if (!service) {
      setLoading(false);
      setEquipements([]);
      setReparations([]);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      service.gestionStock
        ? api.listEquipements({ serviceId: service.id })
        : Promise.resolve<Equipement[]>([]),
      service.gestionReparation
        ? api.listReparations({ serviceId: service.id })
        : Promise.resolve<Reparation[]>([]),
    ])
      .then(([equipmentRows, reparationRows]) => {
        if (!active) return;
        setEquipements(equipmentRows);
        setReparations(reparationRows);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : "Chargement impossible.");
        setEquipements([]);
        setReparations([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [serviceId, service?.gestionStock, service?.gestionReparation, reloadKey]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!exportMenuRef.current?.contains(event.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setExportMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [exportMenuOpen]);

  const notifyDataChanged = () => {
    window.dispatchEvent(new CustomEvent("atelierpro:data-changed"));
  };

  const refresh = (withEvent = true) => {
    if (withEvent) notifyDataChanged();
    setReloadKey((value) => value + 1);
  };

  const categories = useMemo(
    () =>
      Array.from(new Set(equipements.map(equipementCategorie))).sort((a, b) =>
        a.localeCompare(b, "fr"),
      ),
    [equipements],
  );

  const historyEntries = useMemo<HistoryEntry[]>(() => {
    const entries: HistoryEntry[] = [];
    for (const reparation of reparations) {
      entries.push({
        id: `${reparation.id}-reception`,
        type: "RECEPTION",
        date: reparation.datePerception,
        label: "Réception",
        detail:
          [
            reparation.reference ? `Réf. ${reparation.reference}` : "",
            reparation.panneSignalee ? `Panne : ${reparation.panneSignalee}` : "",
          ]
            .filter(Boolean)
            .join(" · ") || "Dossier réceptionné",
        actor: reparation.createdByNom ?? "—",
        reparation,
      });
      if (reparation.dateEnvoi) {
        entries.push({
          id: `${reparation.id}-expedition`,
          type: "EXPEDITION",
          date: reparation.dateEnvoi,
          label: "Expédition",
          detail:
            [
              reparation.numeroFicheDiagnostic
                ? `Fiche ${reparation.numeroFicheDiagnostic}`
                : "",
              reparation.natureIntervention
                ? natureLabel(reparation.natureIntervention)
                : "",
            ]
              .filter(Boolean)
              .join(" · ") || "Envoi en diagnostic",
          actor: "—",
          reparation,
        });
      }
      if (
        reparation.dateReversement ||
        reparation.situationActuelle === "REPARE" ||
        reparation.situationActuelle === "NON_REPARE" ||
        reparation.situationActuelle === "REFORME"
      ) {
        entries.push({
          id: `${reparation.id}-retour`,
          type: "RETOUR",
          date: closureDate(reparation),
          label: "Retour / clôture",
          detail:
            [
              `Situation : ${situationLabel(reparation.situationActuelle)}`,
              reparation.referenceReversement
                ? `Réf. ${reparation.referenceReversement}`
                : "",
            ]
              .filter(Boolean)
              .join(" · "),
          actor: "—",
          reparation,
        });
      }
    }
    return entries.sort(
      (a, b) =>
        b.date.localeCompare(a.date) ||
        b.reparation.numeroOrdre - a.reparation.numeroOrdre,
    );
  }, [reparations]);

  const piecesItems = useMemo<PieceEntry[]>(() => {
    const items: PieceEntry[] = [];
    for (const reparation of reparations) {
      if (reparation.natureIntervention !== "CHANGEMENT_PIECE") continue;
      items.push({
        id: `piece-${reparation.id}`,
        kind: "PIECE",
        reference: `#${reparation.numeroOrdre}`,
        designation: reparation.designationMateriel,
        detail:
          [reparation.panneSignalee, reparation.diagnosticInterne]
            .filter(Boolean)
            .join(" · ") || "Changement de pièce",
        date: reparation.datePerception,
        status: situationLabel(reparation.situationActuelle),
        quantity: reparation.unite || "—",
        reparation,
      });
    }
    for (const equipement of equipements) {
      if (equipementCategorie(equipement) !== "Consommables") continue;
      items.push({
        id: `consommable-${equipement.id}`,
        kind: "CONSOMMABLE",
        reference: equipement.reference || equipement.numeroReparation,
        designation: equipement.nomMateriel,
        detail:
          [equipement.marque, equipement.modele].filter(Boolean).join(" · ") ||
          equipementEmplacement(equipement),
        date: equipement.dateEntree,
        status: equipement.etatMateriel,
        quantity: `${formatNumber(equipement.quantite)} ${equipement.unite}`.trim(),
        equipement,
      });
    }
    return items.sort((a, b) => b.date.localeCompare(a.date));
  }, [equipements, reparations]);

  const tabs = useMemo<Array<{ id: AtelierTab; label: string; icon: typeof Boxes; count?: number }>>(() => {
    const result: Array<{
      id: AtelierTab;
      label: string;
      icon: typeof Boxes;
      count?: number;
    }> = [];
    if (canStock) {
      result.push({
        id: "stock",
        label: "Stock matériel",
        icon: Boxes,
        count: equipements.length,
      });
    }
    if (canRepair) {
      result.push(
        {
          id: "repair",
          label: "Dossiers de réparation",
          icon: ClipboardList,
          count: reparations.length,
        },
        {
          id: "history",
          label: "Historique d'interventions",
          icon: History,
        },
        {
          id: "pieces",
          label: "Pièces & consommables",
          icon: PackageOpen,
          count: piecesItems.length,
        },
      );
    }
    return result;
  }, [canStock, canRepair, equipements.length, reparations.length, piecesItems.length]);

  useEffect(() => {
    if (tabs.length > 0 && !tabs.some((item) => item.id === tab)) {
      setTab(tabs[0].id);
    }
  }, [tabs, tab]);

  const kpi = useMemo(() => {
    const operationnels = equipements.filter(
      (item) => item.etatMateriel === "Fonctionnel",
    ).length;
    const enRevision = equipements.filter(
      (item) =>
        item.etatMateriel === "En réparation" || item.etatMateriel === "En attente",
    ).length;
    const enCours = reparations.filter(
      (item) => item.situationActuelle === null || item.situationActuelle === "INSTANCE",
    );
    const enRetard = enCours.filter(
      (item) => ageInDays(item.datePerception) > 7,
    );
    const repare = reparations.filter((item) => item.situationActuelle === "REPARE");
    const closed = reparations.filter(
      (item) =>
        item.situationActuelle === "REPARE" ||
        item.situationActuelle === "NON_REPARE" ||
        item.situationActuelle === "REFORME",
    );
    const monthKey = currentMonthKey();
    const terminesMois = repare.filter(
      (item) => closureDate(item).slice(0, 7) === monthKey,
    );
    const successRate = closed.length > 0 ? (repare.length / closed.length) * 100 : 0;

    return {
      operationnels,
      enRevision,
      enCours: enCours.length,
      enRetard: enRetard.length,
      terminesMois: terminesMois.length,
      successRate: successRate.toLocaleString("fr-FR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
      stockTrend: buildMonthlyTrend(
        equipements.map((item) => item.dateEntree),
        6,
      ),
      enCoursTrend: buildMonthlyTrend(
        enCours.map((item) => item.datePerception),
        6,
      ),
      retardTrend: buildMonthlyTrend(
        enRetard.map((item) => item.datePerception),
        6,
      ),
      terminesTrend: buildMonthlyTrend(
        repare.map((item) => closureDate(item)),
        6,
      ),
    };
  }, [equipements, reparations]);

  const searchTerm = search.toLowerCase();

  const filteredEquipements = useMemo(
    () =>
      equipements.filter((item) => {
        if (category && equipementCategorie(item) !== category) return false;
        if (etat && item.etatMateriel !== etat) return false;
        if (!inDateRange(item.dateEntree, dateFrom, dateTo)) return false;
        if (!searchTerm) return true;
        return [
          item.numeroReparation,
          item.reference,
          item.nomMateriel,
          item.marque,
          item.modele,
          item.numeroSerie,
          item.unite,
          item.etatMateriel,
          equipementEtatLabel(item.etatMateriel),
          equipementCategorie(item),
          equipementEmplacement(item),
          item.technicienResponsable,
        ]
          .join(" ")
          .toLowerCase()
          .includes(searchTerm);
      }),
    [equipements, category, etat, dateFrom, dateTo, searchTerm],
  );

  const filteredReparations = useMemo(
    () =>
      reparations.filter((item) => {
        if (situation && item.situationActuelle !== situation) return false;
        if (nature && item.natureIntervention !== nature) return false;
        if (!inDateRange(item.datePerception, dateFrom, dateTo)) return false;
        if (!searchTerm) return true;
        return [
          String(item.numeroOrdre),
          item.reference,
          item.numeroFicheArrivee,
          item.designationMateriel,
          item.numeroSerie,
          item.unite,
          item.panneSignalee,
          item.diagnosticInterne,
          item.numeroFicheDiagnostic,
          item.referenceReversement,
          item.observation,
          item.situationActuelle ?? "",
          situationLabel(item.situationActuelle),
          item.natureIntervention ?? "",
          natureLabel(item.natureIntervention),
          item.createdByNom ?? "",
        ]
          .join(" ")
          .toLowerCase()
          .includes(searchTerm);
      }),
    [reparations, situation, nature, dateFrom, dateTo, searchTerm],
  );

  const filteredHistory = useMemo(
    () =>
      historyEntries.filter((entry) => {
        if (historyType && entry.type !== historyType) return false;
        if (!inDateRange(entry.date, dateFrom, dateTo)) return false;
        if (!searchTerm) return true;
        return [
          entry.label,
          entry.detail,
          entry.actor,
          String(entry.reparation.numeroOrdre),
          entry.reparation.designationMateriel,
          entry.reparation.panneSignalee,
          entry.reparation.diagnosticInterne,
        ]
          .join(" ")
          .toLowerCase()
          .includes(searchTerm);
      }),
    [historyEntries, historyType, dateFrom, dateTo, searchTerm],
  );

  const filteredPieces = useMemo(
    () =>
      piecesItems.filter((item) => {
        if (pieceType && item.kind !== pieceType) return false;
        if (!inDateRange(item.date, dateFrom, dateTo)) return false;
        if (!searchTerm) return true;
        return [item.reference, item.designation, item.detail, item.status, item.quantity]
          .join(" ")
          .toLowerCase()
          .includes(searchTerm);
      }),
    [piecesItems, pieceType, dateFrom, dateTo, searchTerm],
  );

  const totalRows =
    tab === "stock"
      ? filteredEquipements.length
      : tab === "repair"
        ? filteredReparations.length
        : tab === "history"
          ? filteredHistory.length
          : filteredPieces.length;
  const pages = Math.max(1, Math.ceil(totalRows / pageSize));
  const safePage = Math.min(page, pages);
  const start = (safePage - 1) * pageSize;
  const pagedEquipements = filteredEquipements.slice(start, start + pageSize);
  const pagedReparations = filteredReparations.slice(start, start + pageSize);
  const pagedHistory = filteredHistory.slice(start, start + pageSize);
  const pagedPieces = filteredPieces.slice(start, start + pageSize);

  const hasFilters = Boolean(
    search ||
      category ||
      etat ||
      situation ||
      nature ||
      historyType ||
      pieceType ||
      dateFrom ||
      dateTo,
  );

  const resetFilters = () => {
    setSearchInput("");
    setSearch("");
    setCategory("");
    setEtat("");
    setSituation("");
    setNature("");
    setHistoryType("");
    setPieceType("");
    setDateFrom("");
    setDateTo("");
    setPage(1);
  };

  if (!user) return null;

  if (!service) {
    return (
      <div className="card flex flex-col items-center justify-center px-6 py-16 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-300">
          <CircleAlert size={22} />
        </div>
        <h1 className="mt-4 text-base font-bold text-ink-950">Atelier introuvable</h1>
        <p className="mt-1 max-w-md text-sm text-ink-500">
          Cet atelier n'existe plus ou n'est pas accessible avec votre compte.
        </p>
        <Button className="mt-5" variant="secondary" onClick={onBack}>
          Retour au tableau de bord
        </Button>
      </div>
    );
  }

  const shortName = shortServiceName(service.nom);
  const title = `Atelier ${shortName}`;
  const activityLabel =
    service.gestionStock && service.gestionReparation
      ? "Stock · Réparations"
      : service.gestionStock
        ? "Stock"
        : "Réparations";
  const subtitle =
    service.gestionStock && service.gestionReparation
      ? `Gestion du stock, maintenance et suivi des dossiers de réparation dédiés au ${shortName}`
      : service.gestionStock
        ? `Gestion du stock et inventaire du matériel dédié au ${shortName}`
        : `Maintenance et suivi des dossiers de réparation dédiés au ${shortName}`;

  const stockServices = services.filter(
    (item) => item.gestionStock && (isGlobal || item.id === user.serviceId),
  );
  const repairServices = services.filter(
    (item) => item.gestionReparation && (isGlobal || item.id === user.serviceId),
  );

  const openCreateEquipment = () => {
    setEquipmentTarget(null);
    setEquipmentFormOpen(true);
  };

  const openEditEquipment = (equipment: Equipement) => {
    setEquipmentDetail(null);
    setEquipmentTarget(equipment);
    setEquipmentFormOpen(true);
  };

  const openCreateRepair = () => {
    setRepairTarget(null);
    setRepairFormOpen(true);
  };

  const openEditRepair = (reparation: Reparation) => {
    setRepairDetail(null);
    setRepairTarget(reparation);
    setRepairFormOpen(true);
  };

  const handleEquipmentSaved = () => {
    setEquipmentFormOpen(false);
    refresh();
  };

  const handleRepairSaved = (saved: Reparation) => {
    setRepairFormOpen(false);
    setRepairDetail(saved);
    refresh();
  };

  const handleDeleteEquipment = async () => {
    if (!equipmentDeleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteEquipement(equipmentDeleteTarget.id);
      toast.success(
        `Le matériel « ${equipmentDeleteTarget.nomMateriel} » a été supprimé.`,
      );
      setEquipmentDeleteTarget(null);
      setEquipmentDetail(null);
      refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Suppression impossible.");
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteRepair = async () => {
    if (!repairDeleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteReparation(repairDeleteTarget.id);
      toast.success(
        `Le dossier n° ordre ${repairDeleteTarget.numeroOrdre} (${repairDeleteTarget.designationMateriel}) a été supprimé.`,
      );
      setRepairDeleteTarget(null);
      setRepairDetail(null);
      refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Suppression impossible.");
    } finally {
      setDeleting(false);
    }
  };

  const buildEquipementFilters = (): EquipementFilters => ({
    serviceId: service.id,
    search: search || undefined,
    etat: (tab === "stock" ? etat : "") || undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
  });

  const buildReparationFilters = (): ReparationFilters => ({
    serviceId: service.id,
    search: search || undefined,
    situation: (tab === "repair" ? situation : "") || undefined,
    nature:
      (tab === "repair" ? nature : tab === "pieces" ? "CHANGEMENT_PIECE" : "") ||
      undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
  });

  const handleExport = async (format: "excel" | "csv") => {
    setExportMenuOpen(false);
    setExporting(format);
    setLastExport(null);
    try {
      const stockContext = tab === "stock";
      const result = stockContext
        ? format === "excel"
          ? await api.exportEquipementsExcel(buildEquipementFilters())
          : await api.exportEquipementsCsv(buildEquipementFilters())
        : format === "excel"
          ? await api.exportReparationsExcel(buildReparationFilters())
          : await api.exportReparationsCsv(buildReparationFilters());
      const label = format === "excel" ? "Excel" : "CSV";
      setLastExport({ path: result.path, count: result.count, format: label });
      toast.success(
        `${result.count} ligne(s) exportée(s) ${
          isDesktopRuntime
            ? "dans le dossier Téléchargements"
            : "dans les téléchargements du navigateur"
        }.`,
        `Export ${label} prêt`,
      );
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Export impossible.");
    } finally {
      setExporting(null);
    }
  };

  const handlePrimaryAction = () => {
    if (canRepair) {
      openCreateRepair();
    } else if (canStock) {
      openCreateEquipment();
    }
  };

  const primaryLabel = canRepair ? "Nouvelle réparation" : "Nouveau matériel";
  const showImport = canWrite;
  const showPrimary = canWrite && (canRepair || canStock);

  const stockTitle = `Inventaire du stock — ${title}`;
  const repairTitle = `Dossiers de réparation — ${title}`;
  const historyTitle = `Historique d'interventions — ${title}`;
  const piecesTitle = `Pièces & consommables — ${title}`;
  const sectionTitle =
    tab === "stock"
      ? stockTitle
      : tab === "repair"
        ? repairTitle
        : tab === "history"
          ? historyTitle
          : piecesTitle;
  const itemLabel =
    tab === "stock"
      ? "matériel(s)"
      : tab === "repair"
        ? "dossier(s)"
        : tab === "history"
          ? "intervention(s)"
          : "élément(s)";

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[300px]">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <h1
              title={title}
              className="truncate text-[24px] font-bold leading-tight tracking-tight text-ink-950"
            >
              {title}
            </h1>
            <Badge tone="sky" dot={false}>
              <ShieldCheck size={12} /> Périmètre : {shortName}
            </Badge>
            <span className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[10px] font-medium text-ink-400">
              {activityLabel}
            </span>
          </div>
          <p className="mt-1 max-w-3xl truncate text-[11.5px] text-ink-400" title={subtitle}>
            {subtitle}
          </p>
        </div>

        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:justify-end">
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<RefreshCw size={14} />}
            onClick={() => refresh()}
            disabled={loading}
            className="whitespace-nowrap"
          >
            Actualiser
          </Button>
          {showImport ? (
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Upload size={14} />}
              onClick={() => setImportOpen(true)}
              className="whitespace-nowrap"
            >
              Importer Excel
            </Button>
          ) : null}
          <div ref={exportMenuRef} className="relative">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download size={14} />}
              rightIcon={
                <ChevronDown
                  size={12}
                  className={cx("transition", exportMenuOpen && "rotate-180")}
                />
              }
              loading={exporting !== null}
              onClick={() => setExportMenuOpen((open) => !open)}
              aria-haspopup="menu"
              aria-expanded={exportMenuOpen}
              className="whitespace-nowrap"
            >
              Exporter
            </Button>
            {exportMenuOpen ? (
              <div
                role="menu"
                className="absolute right-0 z-30 mt-1.5 w-60 overflow-hidden rounded-xl border border-ink-200 bg-surface p-1.5 shadow-float"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleExport("excel")}
                  className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-white/[0.05]"
                >
                  <FileSpreadsheet size={15} className="mt-0.5 shrink-0 text-emerald-400" />
                  <span>
                    <span className="block text-[11.5px] font-semibold text-ink-800">
                      Excel (.xlsx)
                    </span>
                    <span className="mt-0.5 block text-[10px] text-ink-400">
                      {tab === "stock"
                        ? "Inventaire du stock de l'atelier"
                        : "Dossiers de réparation de l'atelier"}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => handleExport("csv")}
                  className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-white/[0.05]"
                >
                  <FileText size={15} className="mt-0.5 shrink-0 text-sky-400" />
                  <span>
                    <span className="block text-[11.5px] font-semibold text-ink-800">
                      CSV (.csv)
                    </span>
                    <span className="mt-0.5 block text-[10px] text-ink-400">
                      Séparateur point-virgule
                    </span>
                  </span>
                </button>
              </div>
            ) : null}
          </div>
          {showPrimary ? (
            <Button
              size="sm"
              leftIcon={<Plus size={15} />}
              onClick={handlePrimaryAction}
              className="whitespace-nowrap"
            >
              {primaryLabel}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SparkKpiCard
          label="Matériels en stock"
          value={canStock ? formatNumber(equipements.length) : "—"}
          suffix={canStock ? "équipements" : undefined}
          hint={
            canStock
              ? `${formatNumber(kpi.operationnels)} opérationnel${kpi.operationnels > 1 ? "s" : ""} · ${formatNumber(kpi.enRevision)} en révision`
              : "Activité stock non activée"
          }
          values={kpi.stockTrend}
          sparkColor="#38bdf8"
          valueColor="#f3f5f8"
        />
        <SparkKpiCard
          label="Réparations en cours"
          value={canRepair ? formatNumber(kpi.enCours) : "—"}
          suffix={canRepair ? "dossiers" : undefined}
          hint={
            canRepair
              ? `Actif${kpi.enCours > 1 ? "s" : ""} en atelier ${shortName}`
              : "Activité réparation non activée"
          }
          values={kpi.enCoursTrend}
          sparkColor="#f59e0b"
          valueColor="#fbbf24"
        />
        <SparkKpiCard
          label="En retard (+7j)"
          value={canRepair ? formatNumber(kpi.enRetard) : "—"}
          suffix={canRepair ? "en retard" : undefined}
          hint={
            canRepair
              ? kpi.enRetard > 0
                ? "Dossiers prioritaires > 7 jours"
                : "Aucun dossier en retard"
              : "Activité réparation non activée"
          }
          values={kpi.retardTrend}
          sparkColor="#E05A47"
          valueColor="#f87171"
        />
        <SparkKpiCard
          label="Terminés (Ce mois)"
          value={canRepair ? formatNumber(kpi.terminesMois) : "—"}
          suffix={canRepair ? "terminés" : undefined}
          hint={
            canRepair
              ? `Taux de réussite ${kpi.successRate}%`
              : "Activité réparation non activée"
          }
          values={kpi.terminesTrend}
          sparkColor="#22C55E"
          valueColor="#4ade80"
        />
      </div>

      <div
        role="tablist"
        className="flex min-w-0 gap-1 overflow-x-auto border-b border-ink-100 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {tabs.map((item) => {
          const Icon = item.icon;
          const active = item.id === tab;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setTab(item.id);
                setImportOpen(false);
              }}
              className={cx(
                "-mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-t-lg border-b-2 px-3 py-2.5 text-[11.5px] font-semibold transition",
                active
                  ? "border-brand-500 bg-white/[0.045] text-ink-950"
                  : "border-transparent text-ink-400 hover:bg-white/[0.025] hover:text-ink-200",
              )}
            >
              <Icon size={14} />
              {item.label}
              {typeof item.count === "number" ? (
                <span
                  className={cx(
                    "rounded-md px-1.5 py-0.5 text-[9.5px] font-bold",
                    active
                      ? "bg-brand-500/20 text-brand-300"
                      : "bg-white/[0.05] text-ink-400",
                  )}
                >
                  {formatNumber(item.count)}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="card min-w-0 rounded-xl p-3">
        <div className="flex min-w-0 flex-wrap items-end gap-2">
          <FilterField
            label="Recherche"
            className="min-w-[170px] flex-1 basis-[180px]"
          >
            <Input
              placeholder={
                tab === "stock"
                  ? "Réf., désignation, n° série…"
                  : tab === "repair"
                    ? "N° ordre, désignation…"
                    : tab === "history"
                      ? "Dossier, opération, détail…"
                      : "Référence, désignation…"
              }
              value={searchInput}
              maxLength={200}
              onChange={(event) => setSearchInput(event.target.value)}
              leadingIcon={<Search size={14} />}
              className="h-9 py-2 text-[11.5px]"
              trailing={
                searchInput ? (
                  <button
                    type="button"
                    onClick={() => setSearchInput("")}
                    className="rounded-md p-1 text-ink-400 hover:bg-white/[0.06] hover:text-ink-200"
                    aria-label="Effacer la recherche"
                  >
                    <X size={12} />
                  </button>
                ) : undefined
              }
            />
          </FilterField>

          {tab === "stock" ? (
            <>
              <FilterField label="Catégorie" className="w-[150px] shrink-0">
                <Select
                  value={category}
                  onChange={(event) => setCategory(event.target.value)}
                  className="h-9 py-2 text-[11.5px]"
                >
                  <option value="">Toutes catégories</option>
                  {categories.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </Select>
              </FilterField>
              <FilterField label="État" className="w-[130px] shrink-0">
                <Select
                  value={etat}
                  onChange={(event) => setEtat(event.target.value)}
                  className="h-9 py-2 text-[11.5px]"
                >
                  <option value="">Tous les états</option>
                  {ETATS.map((option) => (
                    <option key={option} value={option}>
                      {equipementEtatLabel(option)}
                    </option>
                  ))}
                </Select>
              </FilterField>
            </>
          ) : null}

          {tab === "repair" ? (
            <>
              <FilterField label="Situation" className="w-[155px] shrink-0">
                <Select
                  value={situation}
                  onChange={(event) => setSituation(event.target.value)}
                  className="h-9 py-2 text-[11.5px]"
                >
                  <option value="">Toutes situations</option>
                  {REPARATION_SITUATIONS.map((option) => (
                    <option key={option} value={option}>
                      {REPARATION_SITUATION_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </FilterField>
              <FilterField label="Nature" className="w-[160px] shrink-0">
                <Select
                  value={nature}
                  onChange={(event) => setNature(event.target.value)}
                  className="h-9 py-2 text-[11.5px]"
                >
                  <option value="">Toutes les natures</option>
                  {REPARATION_NATURES.map((option) => (
                    <option key={option} value={option}>
                      {REPARATION_NATURE_LABELS[option]}
                    </option>
                  ))}
                </Select>
              </FilterField>
            </>
          ) : null}

          {tab === "history" ? (
            <FilterField label="Type d'opération" className="w-[170px] shrink-0">
              <Select
                value={historyType}
                onChange={(event) => setHistoryType(event.target.value)}
                className="h-9 py-2 text-[11.5px]"
              >
                <option value="">Toutes les opérations</option>
                {(Object.keys(HISTORY_TYPE_LABELS) as HistoryType[]).map((option) => (
                  <option key={option} value={option}>
                    {HISTORY_TYPE_LABELS[option]}
                  </option>
                ))}
              </Select>
            </FilterField>
          ) : null}

          {tab === "pieces" ? (
            <FilterField label="Type" className="w-[160px] shrink-0">
              <Select
                value={pieceType}
                onChange={(event) => setPieceType(event.target.value)}
                className="h-9 py-2 text-[11.5px]"
              >
                <option value="">Tous les éléments</option>
                <option value="PIECE">Pièces changées</option>
                <option value="CONSOMMABLE">Consommables en stock</option>
              </Select>
            </FilterField>
          ) : null}

          <FilterField
            label={tab === "stock" ? "Entrée du" : "Date du"}
            className="w-[128px] shrink-0"
          >
            <Input
              type="date"
              value={dateFrom}
              max={dateTo || undefined}
              onChange={(event) => setDateFrom(event.target.value)}
              className="h-9 py-2 text-[11px]"
            />
          </FilterField>
          <FilterField
            label={tab === "stock" ? "Entrée au" : "Date au"}
            className="w-[128px] shrink-0"
          >
            <Input
              type="date"
              value={dateTo}
              min={dateFrom || undefined}
              onChange={(event) => setDateTo(event.target.value)}
              className="h-9 py-2 text-[11px]"
            />
          </FilterField>

          <Button
            variant="secondary"
            size="sm"
            leftIcon={<FilterX size={14} />}
            onClick={resetFilters}
            disabled={!hasFilters}
            className="shrink-0 whitespace-nowrap text-[11px]"
          >
            Réinitialiser
          </Button>

          <span className="hidden h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border border-ink-100 bg-surface-2 px-2.5 text-[9.5px] font-medium text-ink-400 min-[1380px]:inline-flex">
            <FileSpreadsheet size={12} className="shrink-0 text-emerald-400" />
            Modèle officiel · Atelier {shortName}
          </span>
        </div>
      </div>

      {lastExport ? (
        <div className="flex flex-col gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-800 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2.5">
            <FileCheck2 size={16} className="mt-0.5 shrink-0" />
            <div>
              <p className="font-semibold">
                Export {lastExport.format} terminé ({formatNumber(lastExport.count)} ligne(s))
              </p>
              <p className="mt-0.5 break-all text-[11px] text-emerald-700/80">
                {lastExport.path}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLastExport(null)}
            className="self-start rounded-lg p-1 text-emerald-500 hover:bg-emerald-100 sm:self-auto"
            aria-label="Masquer le chemin d'export"
          >
            <X size={14} />
          </button>
        </div>
      ) : null}

      <div className="min-w-0 space-y-2">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <h2 className="truncate text-[13px] font-bold tracking-tight text-ink-950">
            {sectionTitle}
          </h2>
          {tab === "stock" && canWrite ? (
            <Button
              variant="secondary"
              size="compact"
              leftIcon={<Plus size={14} />}
              onClick={openCreateEquipment}
              className="whitespace-nowrap text-[11px]"
            >
              Ajouter matériel
            </Button>
          ) : null}
        </div>

        <div className="card min-w-0 overflow-hidden rounded-xl">
          {loading && equipements.length === 0 && reparations.length === 0 ? (
            <LoadingState label={`Chargement de l'atelier ${shortName}…`} />
          ) : error ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-300">
                <CircleAlert size={22} />
              </div>
              <h3 className="mt-4 text-sm font-bold text-ink-950">
                Impossible de charger l'atelier
              </h3>
              <p className="mt-1 max-w-md text-sm text-ink-500">{error}</p>
              <Button className="mt-5" variant="secondary" onClick={() => refresh(false)}>
                Réessayer
              </Button>
            </div>
          ) : totalRows === 0 ? (
            tab === "stock" ? (
              <EmptyState
                icon={Boxes}
                title={hasFilters ? "Aucun matériel correspondant" : "Aucun matériel en stock"}
                description={
                  hasFilters
                    ? "Modifiez ou réinitialisez les filtres pour élargir la recherche."
                    : canWrite
                      ? "Ajoutez le premier équipement de cet atelier ou importez un fichier Excel."
                      : "Aucun matériel n'est enregistré dans cet atelier."
                }
                action={
                  hasFilters ? (
                    <Button variant="secondary" size="sm" onClick={resetFilters}>
                      Réinitialiser les filtres
                    </Button>
                  ) : canWrite ? (
                    <Button size="sm" leftIcon={<Plus size={15} />} onClick={openCreateEquipment}>
                      Ajouter un matériel
                    </Button>
                  ) : undefined
                }
              />
            ) : tab === "repair" ? (
              <EmptyState
                icon={ClipboardList}
                title={hasFilters ? "Aucun dossier correspondant" : "Aucune réparation enregistrée"}
                description={
                  hasFilters
                    ? "Modifiez ou réinitialisez les filtres pour élargir la recherche."
                    : canWrite
                      ? "Créez le premier dossier de réparation de cet atelier ou importez un fichier Excel."
                      : "Aucun dossier de réparation n'est enregistré dans cet atelier."
                }
                action={
                  hasFilters ? (
                    <Button variant="secondary" size="sm" onClick={resetFilters}>
                      Réinitialiser les filtres
                    </Button>
                  ) : canWrite ? (
                    <Button size="sm" leftIcon={<Plus size={15} />} onClick={openCreateRepair}>
                      Nouvelle réparation
                    </Button>
                  ) : undefined
                }
              />
            ) : tab === "history" ? (
              <EmptyState
                icon={History}
                title={hasFilters ? "Aucune intervention correspondante" : "Aucune intervention enregistrée"}
                description={
                  hasFilters
                    ? "Modifiez ou réinitialisez les filtres pour élargir la recherche."
                    : "Les réceptions, expéditions et retours des dossiers de l'atelier apparaîtront ici."
                }
                action={
                  hasFilters ? (
                    <Button variant="secondary" size="sm" onClick={resetFilters}>
                      Réinitialiser les filtres
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <EmptyState
                icon={PackageOpen}
                title={hasFilters ? "Aucun élément correspondant" : "Aucune pièce ou consommable"}
                description={
                  hasFilters
                    ? "Modifiez ou réinitialisez les filtres pour élargir la recherche."
                    : "Les dossiers de changement de pièce et les consommables en stock de l'atelier apparaîtront ici."
                }
                action={
                  hasFilters ? (
                    <Button variant="secondary" size="sm" onClick={resetFilters}>
                      Réinitialiser les filtres
                    </Button>
                  ) : undefined
                }
              />
            )
          ) : (
            <>
              <div className="overflow-x-auto">
                {tab === "stock" ? (
                  <table className="w-full min-w-[860px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-ink-100 bg-ink-50/60 text-[9px] uppercase tracking-[0.06em] text-ink-400">
                        <th className="px-2.5 py-2.5 font-semibold">Réf. / N° ordre</th>
                        <th className="px-2.5 py-2.5 font-semibold">Désignation</th>
                        <th className="px-2.5 py-2.5 font-semibold">Catégorie</th>
                        <th className="px-2.5 py-2.5 font-semibold">N° série</th>
                        <th className="px-2.5 py-2.5 text-center font-semibold">Qté</th>
                        <th className="px-2.5 py-2.5 font-semibold">État</th>
                        <th className="px-2.5 py-2.5 font-semibold">Technicien</th>
                        <th className="px-2.5 py-2.5 font-semibold">Emplacement</th>
                        <th className="px-2.5 py-2.5 text-right font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
                      {pagedEquipements.map((equipment) => (
                        <tr
                          key={equipment.id}
                          className="group transition hover:bg-white/[0.025]"
                        >
                          <td className="px-2.5 py-2.5 align-middle">
                            <button
                              type="button"
                              onClick={() => setEquipmentDetail(equipment)}
                              className="block max-w-[120px] text-left"
                              title={equipment.reference || equipment.numeroReparation}
                            >
                              <span className="block truncate font-mono text-[10px] font-semibold text-ink-300 group-hover:text-brand-300">
                                {equipment.reference || equipment.numeroReparation}
                              </span>
                              <span className="mt-0.5 block truncate font-mono text-[9px] text-ink-400">
                                {equipment.numeroReparation}
                              </span>
                            </button>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <button
                              type="button"
                              onClick={() => setEquipmentDetail(equipment)}
                              className="block max-w-[180px] text-left"
                              title={equipment.nomMateriel}
                            >
                              <span className="block truncate text-[10.5px] font-semibold text-ink-800 group-hover:text-brand-300">
                                {equipment.nomMateriel}
                              </span>
                              <span className="mt-0.5 block truncate text-[9px] text-ink-400">
                                {[equipment.marque, equipment.modele]
                                  .filter(Boolean)
                                  .join(" · ") || "—"}
                              </span>
                            </button>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle text-[10px] text-ink-500">
                            <span className="block max-w-[105px] truncate">
                              {equipementCategorie(equipment)}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <span
                              title={equipment.numeroSerie}
                              className="block max-w-[110px] truncate font-mono text-[9.5px] text-ink-500"
                            >
                              {equipment.numeroSerie || "—"}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 text-center align-middle">
                            <span className="text-[10.5px] font-semibold text-ink-800">
                              {formatNumber(equipment.quantite)}
                            </span>
                            <span className="ml-1 text-[9px] text-ink-400">
                              {equipment.unite}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <EtatPill etat={equipment.etatMateriel} />
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <span
                              title={equipment.technicienResponsable}
                              className="block max-w-[110px] truncate text-[10px] text-ink-500"
                            >
                              {equipment.technicienResponsable || "—"}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <span
                              title={equipementEmplacement(equipment)}
                              className="block max-w-[125px] truncate text-[10px] text-ink-500"
                            >
                              {equipementEmplacement(equipment)}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                              {canManageEquipment ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => openEditEquipment(equipment)}
                                    className="text-[10px] font-medium text-sky-300 transition hover:text-sky-200"
                                  >
                                    Modifier
                                  </button>
                                  <span className="text-ink-300">·</span>
                                </>
                              ) : null}
                              <button
                                type="button"
                                onClick={() => setEquipmentDetail(equipment)}
                                className="text-[10px] font-medium text-sky-300 transition hover:text-sky-200"
                              >
                                Voir
                              </button>
                              {!isGlobal && canWrite ? (
                                <button
                                  type="button"
                                  title="Mettre à jour l'intervention"
                                  aria-label="Mettre à jour l'intervention"
                                  onClick={() => setInterventionTarget(equipment)}
                                  className="rounded-md p-0.5 text-ink-400 transition hover:bg-amber-500/10 hover:text-amber-300"
                                >
                                  <Wrench size={12} />
                                </button>
                              ) : null}
                              {isAdmin ? (
                                <button
                                  type="button"
                                  title="Supprimer"
                                  aria-label="Supprimer"
                                  onClick={() => setEquipmentDeleteTarget(equipment)}
                                  className="rounded-md p-0.5 text-ink-400 transition hover:bg-rose-500/10 hover:text-rose-300"
                                >
                                  <Trash2 size={12} />
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : tab === "repair" ? (
                  <table className="w-full min-w-[900px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-ink-100 bg-ink-50/60 text-[9px] uppercase tracking-[0.06em] text-ink-400">
                        <th className="px-2.5 py-2.5 font-semibold">N° ordre</th>
                        <th className="px-2.5 py-2.5 font-semibold">Date perception</th>
                        <th className="px-2.5 py-2.5 font-semibold">Désignation</th>
                        <th className="px-2.5 py-2.5 font-semibold">Panne signalée</th>
                        <th className="px-2.5 py-2.5 font-semibold">Diagnostic</th>
                        <th className="px-2.5 py-2.5 font-semibold">Nature</th>
                        <th className="px-2.5 py-2.5 font-semibold">Situation</th>
                        <th className="px-2.5 py-2.5 text-right font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
                      {pagedReparations.map((reparation) => (
                        <tr
                          key={reparation.id}
                          className="group transition hover:bg-white/[0.025]"
                        >
                          <td className="px-2.5 py-2.5 align-middle">
                            <button
                              type="button"
                              onClick={() => setRepairDetail(reparation)}
                              className="font-mono text-[10.5px] font-bold text-brand-300 hover:underline"
                              title={`Dossier n° ${reparation.numeroOrdre}`}
                            >
                              #{reparation.numeroOrdre}
                            </button>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 align-middle text-[10px] text-ink-500">
                            {formatDate(reparation.datePerception)}
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <button
                              type="button"
                              onClick={() => setRepairDetail(reparation)}
                              className="block max-w-[170px] text-left"
                              title={reparation.designationMateriel}
                            >
                              <span className="block truncate text-[10.5px] font-semibold text-ink-800 group-hover:text-brand-300">
                                {reparation.designationMateriel}
                              </span>
                              <span className="mt-0.5 block truncate font-mono text-[9px] text-ink-400">
                                {reparation.reference || reparation.numeroSerie || "—"}
                              </span>
                            </button>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle text-[10px] text-ink-500">
                            <span
                              title={reparation.panneSignalee}
                              className="block max-w-[130px] truncate"
                            >
                              {reparation.panneSignalee || "—"}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle text-[10px] text-ink-500">
                            <span
                              title={reparation.diagnosticInterne}
                              className="block max-w-[130px] truncate"
                            >
                              {reparation.diagnosticInterne || "—"}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            {reparation.natureIntervention ? (
                              <Badge
                                tone={REPARATION_NATURE_TONES[reparation.natureIntervention]}
                                dot={false}
                                className="px-2 py-0.5 text-[9px]"
                              >
                                {natureLabel(reparation.natureIntervention)}
                              </Badge>
                            ) : (
                              <span className="text-ink-300">—</span>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            {reparation.situationActuelle ? (
                              <Badge
                                tone={REPARATION_SITUATION_TONES[reparation.situationActuelle]}
                                className="px-2 py-0.5 text-[9px]"
                              >
                                {situationLabel(reparation.situationActuelle)}
                              </Badge>
                            ) : (
                              <Badge tone="slate" dot={false} className="px-2 py-0.5 text-[9px]">
                                En cours
                              </Badge>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                              {canWrite ? (
                                <button
                                  type="button"
                                  title="Modifier"
                                  onClick={() => openEditRepair(reparation)}
                                  className="rounded-md p-1 text-ink-400 transition hover:bg-white/[0.06] hover:text-ink-200"
                                >
                                  <Pencil size={13} />
                                </button>
                              ) : null}
                              <button
                                type="button"
                                title="Voir la fiche"
                                onClick={() => setRepairDetail(reparation)}
                                className="rounded-md p-1 text-ink-400 transition hover:bg-white/[0.06] hover:text-ink-200"
                              >
                                <Eye size={13} />
                              </button>
                              {isAdmin ? (
                                <button
                                  type="button"
                                  title="Supprimer"
                                  onClick={() => setRepairDeleteTarget(reparation)}
                                  className="rounded-md p-1 text-rose-300/80 transition hover:bg-rose-500/10 hover:text-rose-300"
                                >
                                  <Trash2 size={13} />
                                </button>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : tab === "history" ? (
                  <table className="w-full min-w-[800px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-ink-100 bg-ink-50/60 text-[9px] uppercase tracking-[0.06em] text-ink-400">
                        <th className="px-2.5 py-2.5 font-semibold">Date</th>
                        <th className="px-2.5 py-2.5 font-semibold">Dossier</th>
                        <th className="px-2.5 py-2.5 font-semibold">Opération</th>
                        <th className="px-2.5 py-2.5 font-semibold">Désignation</th>
                        <th className="px-2.5 py-2.5 font-semibold">Détail</th>
                        <th className="px-2.5 py-2.5 font-semibold">Auteur</th>
                        <th className="px-2.5 py-2.5 text-right font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
                      {pagedHistory.map((entry) => (
                        <tr key={entry.id} className="group transition hover:bg-white/[0.025]">
                          <td className="whitespace-nowrap px-2.5 py-2.5 align-middle text-[10px] text-ink-500">
                            {formatDate(entry.date)}
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <button
                              type="button"
                              onClick={() => setRepairDetail(entry.reparation)}
                              className="font-mono text-[10.5px] font-bold text-brand-300 hover:underline"
                            >
                              #{entry.reparation.numeroOrdre}
                            </button>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <Badge
                              tone={HISTORY_TYPE_TONES[entry.type]}
                              dot={false}
                              className="px-2 py-0.5 text-[9px]"
                            >
                              {entry.label}
                            </Badge>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <span
                              title={entry.reparation.designationMateriel}
                              className="block max-w-[160px] truncate text-[10.5px] font-semibold text-ink-800"
                            >
                              {entry.reparation.designationMateriel}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle text-[10px] text-ink-500">
                            <span title={entry.detail} className="block max-w-[230px] truncate">
                              {entry.detail}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle text-[10px] text-ink-500">
                            <span className="block max-w-[100px] truncate">{entry.actor}</span>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => setRepairDetail(entry.reparation)}
                                className="inline-flex items-center gap-1 whitespace-nowrap text-[10px] font-medium text-sky-300 transition hover:text-sky-200"
                              >
                                <Eye size={12} /> Dossier
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-ink-100 bg-ink-50/60 text-[9px] uppercase tracking-[0.06em] text-ink-400">
                        <th className="px-2.5 py-2.5 font-semibold">Type</th>
                        <th className="px-2.5 py-2.5 font-semibold">Réf. / Dossier</th>
                        <th className="px-2.5 py-2.5 font-semibold">Désignation</th>
                        <th className="px-2.5 py-2.5 font-semibold">Détail</th>
                        <th className="px-2.5 py-2.5 font-semibold">Date</th>
                        <th className="px-2.5 py-2.5 font-semibold">État / Quantité</th>
                        <th className="px-2.5 py-2.5 text-right font-semibold">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.04]">
                      {pagedPieces.map((item) => (
                        <tr key={item.id} className="group transition hover:bg-white/[0.025]">
                          <td className="px-2.5 py-2.5 align-middle">
                            <Badge
                              tone={item.kind === "PIECE" ? "violet" : "emerald"}
                              dot={false}
                              className="px-2 py-0.5 text-[9px]"
                            >
                              {item.kind === "PIECE" ? "Pièce changée" : "Consommable"}
                            </Badge>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <span className="block max-w-[105px] truncate font-mono text-[10px] font-semibold text-ink-300">
                              {item.reference}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <span
                              title={item.designation}
                              className="block max-w-[170px] truncate text-[10.5px] font-semibold text-ink-800"
                            >
                              {item.designation}
                            </span>
                          </td>
                          <td className="px-2.5 py-2.5 align-middle text-[10px] text-ink-500">
                            <span title={item.detail} className="block max-w-[200px] truncate">
                              {item.detail}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-2.5 py-2.5 align-middle text-[10px] text-ink-500">
                            {formatDate(item.date)}
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            {item.kind === "PIECE" ? (
                              <Badge tone="slate" dot={false} className="px-2 py-0.5 text-[9px]">
                                {item.status}
                              </Badge>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1.5">
                                <EtatPill etat={item.status} />
                                <span className="whitespace-nowrap text-[9.5px] text-ink-400">
                                  {item.quantity}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="px-2.5 py-2.5 align-middle">
                            <div className="flex justify-end">
                              <button
                                type="button"
                                onClick={() => {
                                  if (item.reparation) setRepairDetail(item.reparation);
                                  if (item.equipement) setEquipmentDetail(item.equipement);
                                }}
                                className="inline-flex items-center gap-1 whitespace-nowrap text-[10px] font-medium text-sky-300 transition hover:text-sky-200"
                              >
                                <Eye size={12} /> Voir
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <DataPagination
                page={safePage}
                total={totalRows}
                pageSize={pageSize}
                onPageChange={setPage}
                itemLabel={itemLabel}
                footerNote={`Base de données synchronisée · ${title} actif`}
                compact
              />
            </>
          )}
        </div>
      </div>

      {tab === "stock" ? (
        <EquipementImportModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={() => refresh()}
          services={stockServices}
          existing={equipements}
          isGlobal={isGlobal}
          userServiceId={user.serviceId}
          userServiceNom={user.serviceNom}
          defaultServiceId={service.id}
        />
      ) : (
        <ReparationImportModal
          open={importOpen}
          onClose={() => setImportOpen(false)}
          onImported={() => refresh()}
          services={repairServices}
          isGlobal={isGlobal}
          userServiceId={user.serviceId}
          userServiceNom={user.serviceNom}
          defaultServiceId={service.id}
        />
      )}

      <EquipementFormModal
        open={equipmentFormOpen}
        onClose={() => setEquipmentFormOpen(false)}
        onSaved={handleEquipmentSaved}
        equipment={equipmentTarget}
        services={stockServices}
        defaultServiceId={isGlobal ? service.id : user.serviceId}
        canChooseService={isGlobal}
      />

      <InterventionModal
        open={Boolean(interventionTarget)}
        onClose={() => setInterventionTarget(null)}
        onSaved={() => refresh()}
        equipment={interventionTarget}
      />

      <EquipementDetailModal
        open={Boolean(equipmentDetail)}
        onClose={() => setEquipmentDetail(null)}
        equipment={equipmentDetail}
        canEdit={canManageEquipment}
        canDelete={isAdmin}
        readOnly={!canWrite}
        onEdit={openEditEquipment}
        onRequestDelete={(equipment) => {
          setEquipmentDetail(null);
          setEquipmentDeleteTarget(equipment);
        }}
      />

      <ReparationFormModal
        open={repairFormOpen}
        onClose={() => setRepairFormOpen(false)}
        onSaved={handleRepairSaved}
        reparation={repairTarget}
        services={repairServices}
        defaultServiceId={isGlobal ? service.id : user.serviceId}
        canChooseService={isGlobal}
      />

      <ReparationDetailModal
        open={Boolean(repairDetail)}
        onClose={() => setRepairDetail(null)}
        reparation={repairDetail}
        canEdit={canWrite}
        canDelete={isAdmin}
        onEdit={openEditRepair}
        onRequestDelete={(reparation) => {
          setRepairDetail(null);
          setRepairDeleteTarget(reparation);
        }}
      />

      <ConfirmDialog
        open={Boolean(equipmentDeleteTarget)}
        onClose={() => setEquipmentDeleteTarget(null)}
        onConfirm={handleDeleteEquipment}
        loading={deleting}
        title="Supprimer ce matériel ?"
        message={
          <>
            Vous êtes sur le point de supprimer définitivement{" "}
            <strong className="font-semibold text-ink-800">
              « {equipmentDeleteTarget?.nomMateriel} »
            </strong>{" "}
            (n° {equipmentDeleteTarget?.numeroReparation}). Cette action est irréversible et
            sera enregistrée dans le journal d'audit.
          </>
        }
        confirmLabel="Supprimer définitivement"
      />

      <ConfirmDialog
        open={Boolean(repairDeleteTarget)}
        onClose={() => setRepairDeleteTarget(null)}
        onConfirm={handleDeleteRepair}
        loading={deleting}
        title="Supprimer le dossier ?"
        message={
          <>
            Le dossier n° ordre{" "}
            <strong className="text-ink-800">{repairDeleteTarget?.numeroOrdre}</strong> (
            {repairDeleteTarget?.designationMateriel}) et tout son historique seront
            définitivement supprimés. Cette action est journalisée.
          </>
        }
        confirmLabel="Supprimer"
      />
    </div>
  );
}

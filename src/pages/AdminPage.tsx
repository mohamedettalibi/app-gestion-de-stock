import { useState } from "react";
import { Database, Download, Plus, RefreshCw, ScrollText, Store, Users } from "lucide-react";
import { PageHeader, Tabs, Button } from "../components/ui";
import { useToast } from "../components/ToastProvider";
import { useAuth } from "../context/AuthContext";
import { api, ApiError } from "../lib/api";
import { formatDateTime } from "../lib/format";
import type { AuditLog } from "../types";
import { UsersTab } from "./UsersTab";
import { AuditTab } from "./AuditTab";
import { BackupTab } from "./BackupTab";
import { ServicesTab } from "./ServicesTab";

type AdminTab = "users" | "services" | "audit" | "backup";

function csvCell(value: string | number | null | undefined): string {
  const text = value === null || value === undefined ? "" : String(value);
  return `"${text.replace(/"/g, '""')}"`;
}

export function AdminPage() {
  const { refreshServices } = useAuth();
  const toast = useToast();
  const [tab, setTab] = useState<AdminTab>("users");
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [openCreateSignal, setOpenCreateSignal] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [exportingAudit, setExportingAudit] = useState(false);

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      if (tab === "services") {
        await refreshServices();
      } else {
        setRefreshNonce((value) => value + 1);
      }
    } finally {
      window.setTimeout(() => setRefreshing(false), 400);
    }
  };

  const handleNewAccount = () => {
    setTab("users");
    setOpenCreateSignal(Date.now());
  };

  const handleExportAudit = async () => {
    setExportingAudit(true);
    try {
      const all: AuditLog[] = [];
      let offset = 0;
      let total = 0;
      for (let guard = 0; guard < 200; guard += 1) {
        const page = await api.listAuditLogs({ limit: 200, offset });
        total = page.total;
        all.push(...page.logs);
        offset += page.logs.length;
        if (page.logs.length === 0 || all.length >= total) break;
      }

      const header = [
        "ID",
        "Date",
        "Utilisateur",
        "Action",
        "Équipement",
        "Réparation",
        "Détails",
      ];
      const lines = [
        header.join(";"),
        ...all.map((log) =>
          [
            log.id,
            formatDateTime(log.timestamp),
            log.username ?? "Système",
            log.action,
            log.equipementId ?? "",
            log.reparationId ?? "",
            log.details ?? "",
          ]
            .map(csvCell)
            .join(";"),
        ),
      ];
      const csv = `\uFEFF${lines.join("\r\n")}`;
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `journal-audit-atelierpro-${new Date()
        .toISOString()
        .slice(0, 10)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      toast.success(
        `${all.length} événement(s) exporté(s) en CSV depuis le journal d'audit.`,
        "Export audit prêt",
      );
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Export du journal d'audit impossible.",
      );
    } finally {
      setExportingAudit(false);
    }
  };

  return (
    <div className="min-w-0 space-y-4">
      <PageHeader
        title="Administration"
        subtitle="Gestion des utilisateurs, des accès, de l'activité et des sauvegardes système"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={
                <RefreshCw
                  size={14}
                  className={refreshing ? "animate-spin" : undefined}
                />
              }
              onClick={handleRefresh}
              disabled={refreshing}
              className="whitespace-nowrap"
            >
              Actualiser
            </Button>
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<Download size={14} />}
              onClick={handleExportAudit}
              loading={exportingAudit}
              className="whitespace-nowrap"
            >
              Exporter Audit
            </Button>
            <Button
              size="sm"
              leftIcon={<Plus size={15} />}
              onClick={handleNewAccount}
              className="whitespace-nowrap"
            >
              Nouveau compte
            </Button>
          </>
        }
      />

      <Tabs
        tabs={[
          { id: "users", label: "Utilisateurs & rôles", icon: Users },
          { id: "services", label: "Ateliers & activités", icon: Store },
          { id: "audit", label: "Journal d'audit", icon: ScrollText },
          { id: "backup", label: "Sauvegardes & Système", icon: Database },
        ]}
        active={tab}
        onChange={(id) => setTab(id as AdminTab)}
      />

      {tab === "users" ? (
        <UsersTab
          refreshSignal={refreshNonce}
          openCreateSignal={openCreateSignal}
          onCreateOpened={() => setOpenCreateSignal(0)}
        />
      ) : null}
      {tab === "services" ? <ServicesTab refreshSignal={refreshNonce} /> : null}
      {tab === "audit" ? <AuditTab refreshSignal={refreshNonce} /> : null}
      {tab === "backup" ? <BackupTab refreshSignal={refreshNonce} /> : null}
    </div>
  );
}

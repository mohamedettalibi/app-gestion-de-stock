import { useState } from "react";
import { Database, ScrollText, ShieldCheck, Store, Users } from "lucide-react";
import { PageHeader, Tabs } from "../components/ui";
import { UsersTab } from "./UsersTab";
import { AuditTab } from "./AuditTab";
import { BackupTab } from "./BackupTab";
import { ServicesTab } from "./ServicesTab";

type AdminTab = "users" | "services" | "audit" | "backup";

export function AdminPage() {
  const [tab, setTab] = useState<AdminTab>("users");

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 text-[11px] font-semibold text-brand-700">
            <ShieldCheck size={12} />
            Espace réservé aux administrateurs
          </span>
        }
        title="Administration"
        subtitle="Gérez les comptes, les rôles et les ateliers (stock, réparation ou les deux), consultez l'historique complet des opérations et sauvegardez la base de données."
      />

      <Tabs
        tabs={[
          { id: "users", label: "Utilisateurs & rôles", icon: Users },
          { id: "services", label: "Ateliers & activités", icon: Store },
          { id: "audit", label: "Journal d'audit", icon: ScrollText },
          { id: "backup", label: "Sauvegardes", icon: Database },
        ]}
        active={tab}
        onChange={(id) => setTab(id as AdminTab)}
      />

      {tab === "users" ? <UsersTab /> : null}
      {tab === "services" ? <ServicesTab /> : null}
      {tab === "audit" ? <AuditTab /> : null}
      {tab === "backup" ? <BackupTab /> : null}
    </div>
  );
}

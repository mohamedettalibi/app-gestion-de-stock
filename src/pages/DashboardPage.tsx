import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  Boxes,
  CheckCircle2,
  CircleAlert,
  ClipboardList,
  Clock3,
  PackageCheck,
  PackageOpen,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useAuth } from "../context/AuthContext";
import { ROLE_LABELS, roleCanWrite, roleHasGlobalScope } from "../types";
import { api, ApiError } from "../lib/api";
import {
  cx,
  formatDate,
  formatLongDate,
  formatNumber,
  shortServiceName,
} from "../lib/format";
import { ETAT_COLORS, serviceMeta } from "../lib/theme";
import type {
  DashboardStats,
  EquipmentPreset,
  ReparationPreset,
  ReparationStats,
  ServiceStats,
} from "../types";
import {
  Badge,
  Button,
  EmptyState,
  EtatBadge,
  LoadingState,
  PageHeader,
  StatCard,
  type StatTone,
} from "../components/ui";

interface DashboardPageProps {
  onOpenEquipment: (preset?: EquipmentPreset) => void;
  onOpenReparations: (preset?: ReparationPreset) => void;
}

function ChartTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-ink-100 bg-white px-3 py-2 text-xs shadow-float">
      {label ? <p className="mb-1 font-semibold text-ink-800">{label}</p> : null}
      {payload.map((entry: any, index: number) => (
        <div key={index} className="flex items-center gap-2 py-0.5 text-ink-600">
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: entry.color ?? entry.payload?.fill }}
          />
          <span className="capitalize">{entry.name}</span>
          <span className="ml-auto font-semibold text-ink-900">{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

function ChartEmpty({ label }: { label: string }) {
  return (
    <div className="flex h-[240px] flex-col items-center justify-center gap-2 text-center">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-ink-50 text-ink-300">
        <PackageOpen size={20} />
      </div>
      <p className="text-xs text-ink-400">{label}</p>
    </div>
  );
}

function EtatDonut({ stats }: { stats: DashboardStats }) {
  const data = stats.global.parEtat
    .filter((item) => item.count > 0)
    .map((item) => ({
      name: item.etat,
      value: item.count,
      fill: ETAT_COLORS[item.etat] ?? "#94a3b8",
    }));

  return (
    <div className="card p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-ink-900">Répartition par état</h3>
          <p className="mt-0.5 text-xs text-ink-400">
            {stats.global.total === 0
              ? "Aucun matériel enregistré"
              : `${formatNumber(stats.global.total)} équipement(s) suivi(s)`}
          </p>
        </div>
        <span className="rounded-lg bg-ink-50 p-2 text-ink-400">
          <Sparkles size={15} />
        </span>
      </div>

      {stats.global.total === 0 ? (
        <ChartEmpty label="Les statistiques apparaîtront dès le premier équipement." />
      ) : (
        <div className="mt-2 flex flex-col items-center gap-2 sm:flex-row">
          <div className="relative h-[220px] w-full min-w-0 flex-1">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={data}
                  dataKey="value"
                  nameKey="name"
                  cx="50%"
                  cy="50%"
                  innerRadius={62}
                  outerRadius={88}
                  paddingAngle={3}
                  strokeWidth={0}
                >
                  {data.map((entry) => (
                    <Cell key={entry.name} fill={entry.fill} />
                  ))}
                </Pie>
                <Tooltip content={<ChartTooltip />} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-2xl font-bold tracking-tight text-ink-950">
                {formatNumber(stats.global.total)}
              </span>
              <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-400">
                Équipements
              </span>
            </div>
          </div>
          <div className="w-full shrink-0 space-y-2 sm:w-[190px]">
            {stats.global.parEtat.map((item) => (
              <div key={item.etat} className="flex items-center gap-2 text-xs">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: ETAT_COLORS[item.etat] ?? "#94a3b8" }}
                />
                <span className="min-w-0 flex-1 truncate text-ink-500">{item.etat}</span>
                <span className="font-semibold text-ink-800">{formatNumber(item.count)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function ComparativeChart({ stats }: { stats: DashboardStats }) {
  const data = stats.services.map((service) => ({
    name: shortServiceName(service.nom),
    Total: service.total,
    Fonctionnels: service.fonctionnels,
    "En réparation": service.enReparation,
  }));

  return (
    <div className="card p-5 xl:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-ink-900">Comparatif des ateliers</h3>
          <p className="mt-0.5 text-xs text-ink-400">
            Volume, disponibilité et interventions par atelier
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[10px] font-medium text-ink-500">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm bg-brand-500" /> Total
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm bg-emerald-500" /> Fonctionnels
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-sm bg-amber-500" /> En réparation
          </span>
        </div>
      </div>

      {stats.global.total === 0 ? (
        <ChartEmpty label="Ajoutez du matériel pour comparer les ateliers." />
      ) : (
        <div className="mt-5 h-[260px] w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#eef0f3" />
              <XAxis
                dataKey="name"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: "#68778d" }}
              />
              <YAxis
                allowDecimals={false}
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 11, fill: "#8794a8" }}
              />
              <Tooltip content={<ChartTooltip />} cursor={{ fill: "rgba(13,17,25,0.03)" }} />
              <Bar dataKey="Total" fill="#f97316" radius={[5, 5, 0, 0]} maxBarSize={38} />
              <Bar dataKey="Fonctionnels" fill="#10b981" radius={[5, 5, 0, 0]} maxBarSize={38} />
              <Bar dataKey="En réparation" fill="#f59e0b" radius={[5, 5, 0, 0]} maxBarSize={38} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}

function ServiceCard({
  service,
  onOpen,
}: {
  service: ServiceStats;
  onOpen: () => void;
}) {
  const meta = serviceMeta(service.nom);
  const Icon = meta.icon;

  return (
    <button
      type="button"
      onClick={onOpen}
      className="group card overflow-hidden text-left transition hover:-translate-y-0.5 hover:shadow-float"
    >
      <div className={cx("h-1.5 w-full bg-gradient-to-r", meta.gradient)} />
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className={cx("flex h-10 w-10 items-center justify-center rounded-xl", meta.soft)}>
            <Icon size={19} className={meta.text} />
          </div>
        </div>
        <h3 className="mt-3 text-sm font-bold text-ink-900">{service.nom}</h3>
        <p className="mt-1 line-clamp-2 min-h-[32px] text-[11px] leading-relaxed text-ink-400">
          {service.description}
        </p>

        <div className="mt-4 grid grid-cols-2 divide-x divide-ink-100 rounded-xl border border-ink-100 bg-ink-50/40 py-2.5">
          <div className="px-2 text-center">
            <p className="text-lg font-bold text-ink-900">{formatNumber(service.total)}</p>
            <p className="text-[9px] font-semibold uppercase tracking-wide text-ink-400">Total</p>
          </div>
          <div className="px-2 text-center">
            <p className="text-lg font-bold text-amber-600">{formatNumber(service.enReparation)}</p>
            <p className="text-[9px] font-semibold uppercase tracking-wide text-ink-400">
              Réparation
            </p>
          </div>
        </div>

        <div className="mt-3 flex items-center justify-between text-[11px] font-semibold text-ink-500 group-hover:text-brand-600">
          Ouvrir l'atelier
          <ArrowRight size={14} className="transition group-hover:translate-x-0.5" />
        </div>
      </div>
    </button>
  );
}

function ReparationSummary({
  stats,
  isGlobal,
  onOpenReparations,
}: {
  stats: ReparationStats;
  isGlobal: boolean;
  onOpenReparations: (preset?: ReparationPreset) => void;
}) {
  const aTraiter = stats.instance + stats.enCours;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900">
            <ClipboardList size={16} className="text-brand-500" />
            Flux réparations
          </h2>
          <p className="mt-0.5 text-xs text-ink-400">
            Modèle officiel SUIVI REPARATIONS ATELIER · {isGlobal ? "tous les ateliers" : "votre atelier"}
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          rightIcon={<ArrowRight size={14} />}
          onClick={() => onOpenReparations()}
        >
          Ouvrir le suivi
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <StatCard
          label="Dossiers suivis"
          value={formatNumber(stats.total)}
          hint="Toutes situations confondues"
          icon={ClipboardList}
          tone="brand"
          onClick={() => onOpenReparations()}
        />
        <StatCard
          label="Réparés"
          value={formatNumber(stats.repare)}
          hint="Situation : Réparer"
          icon={CheckCircle2}
          tone="emerald"
          onClick={() => onOpenReparations({ situation: "REPARE" })}
        />
        <StatCard
          label="Non réparés"
          value={formatNumber(stats.nonRepare)}
          hint="Situation : Non réparer"
          icon={CircleAlert}
          tone="rose"
          onClick={() => onOpenReparations({ situation: "NON_REPARE" })}
        />
        <StatCard
          label="Instance / en cours"
          value={formatNumber(aTraiter)}
          hint={`${formatNumber(stats.instance)} en instance · ${formatNumber(stats.enCours)} sans situation`}
          icon={Clock3}
          tone="amber"
          onClick={() => onOpenReparations({ situation: "INSTANCE" })}
        />
        <StatCard
          label="Taux de réparation"
          value={`${formatNumber(stats.tauxReparation)} %`}
          hint={`${formatNumber(stats.reforme)} réformé(s)`}
          icon={CheckCircle2}
          tone="sky"
          onClick={() => onOpenReparations()}
        />
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {stats.services.map((service) => {
          const meta = serviceMeta(service.nom);
          const Icon = meta.icon;
          return (
            <button
              key={service.serviceId}
              type="button"
              onClick={() => onOpenReparations({ serviceId: service.serviceId })}
              className="group card p-4 text-left transition hover:-translate-y-0.5 hover:shadow-float"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className={cx("flex h-9 w-9 items-center justify-center rounded-lg", meta.soft)}>
                    <Icon size={17} className={meta.text} />
                  </span>
                  <div>
                    <p className="text-xs font-bold text-ink-900">
                      {shortServiceName(service.nom)}
                    </p>
                    <p className="text-[10px] text-ink-400">
                      {formatNumber(service.total)} dossier(s)
                    </p>
                  </div>
                </div>
                <div className="flex flex-col items-end gap-1">
                  {service.instance > 0 ? (
                    <Badge tone="amber" dot={false}>
                      {formatNumber(service.instance)} en instance
                    </Badge>
                  ) : null}
                  {service.enCours > 0 ? (
                    <Badge tone="sky" dot={false}>
                      {formatNumber(service.enCours)} en cours
                    </Badge>
                  ) : null}
                </div>
              </div>
              <div className="mt-3 grid grid-cols-3 divide-x divide-ink-100 rounded-lg border border-ink-100 bg-ink-50/40 py-2">
                <div className="px-2 text-center">
                  <p className="text-sm font-bold text-ink-900">
                    {formatNumber(service.tauxReparation)} %
                  </p>
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-ink-400">
                    Réparés
                  </p>
                </div>
                <div className="px-2 text-center">
                  <p className="text-sm font-bold text-rose-600">
                    {formatNumber(service.nonRepare)}
                  </p>
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-ink-400">
                    Non réparés
                  </p>
                </div>
                <div className="px-2 text-center">
                  <p className="text-sm font-bold text-ink-500">
                    {formatNumber(service.reforme)}
                  </p>
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-ink-400">
                    Réformés
                  </p>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {!isGlobal && stats.services.length === 0 ? (
        <div className="card px-4 py-3 text-xs text-ink-500">
          Aucun dossier de réparation n'est rattaché à votre atelier.
        </div>
      ) : null}
    </div>
  );
}

export function DashboardPage({ onOpenEquipment, onOpenReparations }: DashboardPageProps) {
  const { user } = useAuth();
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .getDashboardStats()
      .then((data) => {
        if (active) setStats(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : "Chargement impossible.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  const isGlobal = roleHasGlobalScope(user?.role);
  const canWrite = roleCanWrite(user?.role);
  const roleLabel = user ? ROLE_LABELS[user.role] : "";
  const firstName = user?.nomComplet.split(/\s+/)[0] ?? "";
  const greeting = new Date().getHours() >= 18 ? "Bonsoir" : "Bonjour";

  const kpis = useMemo(() => {
    if (!stats) return [];
    const g = stats.global;
    const items: Array<{
      label: string;
      value: number;
      hint: string;
      icon: typeof Boxes;
      tone: StatTone;
      preset?: EquipmentPreset;
    }> = [
      {
        label: "Total matériel",
        value: g.total,
        hint: `${formatNumber(g.quantiteTotale)} unité(s) cumulée(s)`,
        icon: Boxes,
        tone: "brand",
        preset: {},
      },
      {
        label: "Fonctionnels",
        value: g.fonctionnels,
        hint: "Prêts à l'emploi",
        icon: CheckCircle2,
        tone: "emerald",
        preset: { etat: "Fonctionnel" },
      },
      {
        label: "En réparation",
        value: g.enReparation,
        hint: "Interventions en cours",
        icon: Wrench,
        tone: "amber",
        preset: { etat: "En réparation" },
      },
    ];
    return items;
  }, [stats]);

  if (loading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <LoadingState label="Préparation de votre tableau de bord…" />
      </div>
    );
  }

  if (error || !stats) {
    return (
      <div className="card flex flex-col items-center justify-center px-6 py-16 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
          <CircleAlert size={22} />
        </div>
        <h2 className="mt-4 text-sm font-bold text-ink-900">Tableau de bord indisponible</h2>
        <p className="mt-1 max-w-md text-sm text-ink-500">{error ?? "Erreur inconnue."}</p>
        <Button className="mt-5" variant="secondary" onClick={() => setReloadKey((value) => value + 1)}>
          Réessayer
        </Button>
      </div>
    );
  }

  const currentService = stats.services[0];
  const meta = currentService ? serviceMeta(currentService.nom) : null;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow={
          isGlobal ? (
            <Badge
              tone={
                user?.role === "ADMIN"
                  ? "brand"
                  : user?.role === "MANAGER"
                    ? "violet"
                    : "sky"
              }
              dot={false}
            >
              <ShieldCheck size={12} /> {roleLabel} · vue globale
            </Badge>
          ) : meta ? (
            <Badge tone="sky" dot={false}>
              <meta.icon size={12} /> {currentService?.nom}
            </Badge>
          ) : undefined
        }
        title={isGlobal ? "Vue globale des ateliers" : "Tableau de bord de mon atelier"}
        subtitle={
          isGlobal
            ? canWrite
              ? `${greeting}, ${firstName}. Pilotez le matériel et les interventions de tous les ateliers.`
              : `${greeting}, ${firstName}. Consultation en lecture seule des statistiques et des ateliers.`
            : `${greeting}, ${firstName}. Voici l'état du matériel de ${currentService?.nom} au ${formatLongDate()}.`
        }
        actions={
          <Button
            variant="secondary"
            leftIcon={<Boxes size={16} />}
            onClick={() => onOpenEquipment()}
          >
            {canWrite ? "Gérer le matériel" : "Consulter le matériel"}
          </Button>
        }
      />

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-ink-900">
            <Boxes size={16} className="text-brand-500" />
            Flux stock
          </h2>
          <p className="mt-0.5 text-xs text-ink-400">
            Parc matériel et disponibilité
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          rightIcon={<ArrowRight size={14} />}
          onClick={() => onOpenEquipment()}
        >
          {canWrite ? "Gérer le matériel" : "Consulter le matériel"}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {kpis.map((item) => (
          <StatCard
            key={item.label}
            label={item.label}
            value={formatNumber(item.value)}
            hint={item.hint}
            icon={item.icon}
            tone={item.tone}
            onClick={() => onOpenEquipment(item.preset)}
          />
        ))}
      </div>

      <ReparationSummary
        stats={stats.reparations}
        isGlobal={isGlobal}
        onOpenReparations={onOpenReparations}
      />

      {isGlobal ? (
        <>
          <div className="grid gap-4 xl:grid-cols-3">
            <ComparativeChart stats={stats} />
            <EtatDonut stats={stats} />
          </div>

          <div>
            <div className="mb-3 flex items-end justify-between">
              <div>
                <h2 className="text-sm font-bold text-ink-900">Synthèse par atelier</h2>
                <p className="mt-0.5 text-xs text-ink-400">
                  Un accès direct au périmètre de chaque service
                </p>
              </div>
            </div>
            <div className="grid gap-4 md:grid-cols-3">
              {stats.services.map((service) => (
                <ServiceCard
                  key={service.serviceId}
                  service={service}
                  onOpen={() => onOpenEquipment({ serviceId: service.serviceId })}
                />
              ))}
            </div>
          </div>
        </>
      ) : (
        <EtatDonut stats={stats} />
      )}

      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 px-5 py-4">
          <div>
            <h3 className="text-sm font-bold text-ink-900">Derniers équipements enregistrés</h3>
            <p className="mt-0.5 text-xs text-ink-400">
              {isGlobal
                ? "Les 6 dernières entrées, tous ateliers confondus"
                : "Les 6 dernières entrées de votre atelier"}
            </p>
          </div>
          <Button
            variant="ghost"
            size="sm"
            rightIcon={<ArrowRight size={14} />}
            onClick={() => onOpenEquipment()}
          >
            Voir tout
          </Button>
        </div>

        {stats.derniers.length === 0 ? (
          <EmptyState
            icon={PackageOpen}
            title="Aucun équipement enregistré"
            description={
              isGlobal
                ? canWrite
                  ? "Commencez par ajouter le premier matériel dans l'un des ateliers."
                  : "Aucun matériel n'est enregistré dans les ateliers."
                : "Votre atelier ne contient encore aucun matériel. Un superviseur peut en ajouter."
            }
            action={
              canWrite ? (
                <Button
                  size="sm"
                  leftIcon={<Boxes size={15} />}
                  onClick={() => onOpenEquipment()}
                >
                  Ajouter du matériel
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-ink-100 bg-ink-50/50 text-[10px] uppercase tracking-[0.1em] text-ink-400">
                  <th className="px-5 py-2.5 font-semibold">Matériel</th>
                  {isGlobal ? <th className="px-4 py-2.5 font-semibold">Atelier</th> : null}
                  <th className="px-4 py-2.5 font-semibold">État</th>
                  <th className="px-4 py-2.5 font-semibold">Entrée</th>
                  <th className="px-5 py-2.5 text-right font-semibold">N° réparation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-50">
                {stats.derniers.map((equipement) => (
                  <tr
                    key={equipement.id}
                    className="cursor-pointer transition hover:bg-ink-50/60"
                    onClick={() => onOpenEquipment({ search: equipement.numeroReparation })}
                  >
                    <td className="px-5 py-3">
                      <p className="font-semibold text-ink-800">{equipement.nomMateriel}</p>
                      <p className="mt-0.5 text-[10px] text-ink-400">
                        {equipement.marque} · {equipement.modele}
                      </p>
                    </td>
                    {isGlobal ? (
                      <td className="px-4 py-3">
                        <span className="text-[11px] font-medium text-ink-600">
                          {shortServiceName(equipement.serviceNom)}
                        </span>
                      </td>
                    ) : null}
                    <td className="px-4 py-3">
                      <EtatBadge etat={equipement.etatMateriel} />
                    </td>
                    <td className="px-4 py-3 text-ink-500">{formatDate(equipement.dateEntree)}</td>
                    <td className="px-5 py-3 text-right font-mono text-[11px] font-medium text-ink-600">
                      {equipement.numeroReparation}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from "react";
import {
  CircleAlert,
  Clock3,
  Database,
  Download,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api, ApiError } from "../lib/api";
import { formatDateTime, formatNumber } from "../lib/format";
import type { BackupInfo } from "../types";
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  LoadingState,
} from "../components/ui";
import { useToast } from "../components/ToastProvider";

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 o";
  const units = ["o", "Ko", "Mo", "Go"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** index;
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

export function BackupTab() {
  const { refreshSession } = useAuth();
  const toast = useToast();
  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [creating, setCreating] = useState(false);
  const [busyFile, setBusyFile] = useState<string | null>(null);
  const [restoreTarget, setRestoreTarget] = useState<BackupInfo | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BackupInfo | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    api
      .listBackups()
      .then((data) => {
        if (active) setBackups(data);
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

  const totalSize = useMemo(
    () => backups.reduce((sum, item) => sum + item.sizeBytes, 0),
    [backups],
  );

  const refresh = () => setReloadKey((value) => value + 1);

  const handleCreate = async () => {
    setCreating(true);
    try {
      const info = await api.createBackup();
      toast.success(
        `Sauvegarde « ${info.filename} » créée (${formatBytes(info.sizeBytes)}).`,
        "Sauvegarde terminée",
      );
      refresh();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Sauvegarde impossible.");
    } finally {
      setCreating(false);
    }
  };

  const handleDownload = async (backup: BackupInfo) => {
    setBusyFile(backup.filename);
    try {
      const result = await api.downloadBackup(backup.filename);
      toast.success(`Sauvegarde enregistrée : ${result.path}`, "Téléchargement terminé");
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Téléchargement impossible.");
    } finally {
      setBusyFile(null);
    }
  };

  const handleRestore = async () => {
    if (!restoreTarget) return;
    setBusyFile(restoreTarget.filename);
    try {
      await api.restoreBackup(restoreTarget.filename);
      toast.success(
        "La base a été restaurée. Toutes les sessions ont été fermées : reconnectez-vous.",
        "Restauration terminée",
      );
      setRestoreTarget(null);
      await refreshSession();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Restauration impossible.");
    } finally {
      setBusyFile(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusyFile(deleteTarget.filename);
    try {
      await api.deleteBackup(deleteTarget.filename);
      setBackups((current) =>
        current.filter((item) => item.filename !== deleteTarget.filename),
      );
      toast.success(`La sauvegarde « ${deleteTarget.filename} » a été supprimée.`);
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Suppression impossible.");
    } finally {
      setBusyFile(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-ink-100 bg-gradient-to-r from-ink-950 to-ink-900 px-5 py-4 text-white sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/10 text-brand-300">
            <ShieldCheck size={17} />
          </div>
          <div>
            <p className="text-sm font-semibold">Sauvegardes SQLite</p>
            <p className="mt-0.5 text-[11px] leading-relaxed text-white/45">
              Créez des copies cohérentes de la base, téléchargez-les ou restaurez un
              état antérieur. Une copie de sécurité est automatiquement créée avant
              chaque restauration.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="text-[11px] text-white/50">
            {formatNumber(backups.length)} copie(s) · {formatBytes(totalSize)}
          </span>
          <Button
            variant="secondary"
            leftIcon={<RefreshCw size={15} />}
            onClick={refresh}
            loading={loading}
          >
            Actualiser
          </Button>
          <Button leftIcon={<Plus size={16} />} onClick={handleCreate} loading={creating}>
            Créer une sauvegarde
          </Button>
        </div>
      </div>

      <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-[11px] leading-relaxed text-sky-800">
        La restauration remplace l'intégralité des comptes, du matériel et du journal
        d'audit par le contenu de la sauvegarde choisie. Toutes les sessions en cours
        sont immédiatement invalidées.
      </div>

      <div className="card overflow-hidden">
        {loading && backups.length === 0 ? (
          <LoadingState label="Chargement des sauvegardes…" />
        ) : error ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-500">
              <CircleAlert size={22} />
            </div>
            <h3 className="mt-4 text-sm font-bold text-ink-900">Sauvegardes indisponibles</h3>
            <p className="mt-1 max-w-md text-sm text-ink-500">{error}</p>
            <Button className="mt-5" variant="secondary" onClick={refresh}>
              Réessayer
            </Button>
          </div>
        ) : backups.length === 0 ? (
          <EmptyState
            icon={Database}
            title="Aucune sauvegarde"
            description="Créez votre première copie de sécurité de la base SQLite. Elle sera conservée dans le dossier backups/ du serveur."
            action={
              <Button size="sm" leftIcon={<Plus size={15} />} onClick={handleCreate} loading={creating}>
                Créer une sauvegarde
              </Button>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead>
                <tr className="border-b border-ink-100 bg-ink-50/60 text-[10px] uppercase tracking-[0.09em] text-ink-400">
                  <th className="px-5 py-3 font-semibold">Fichier</th>
                  <th className="px-4 py-3 font-semibold">Créée le</th>
                  <th className="px-4 py-3 font-semibold">Taille</th>
                  <th className="px-5 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-50">
                {backups.map((backup) => {
                  const busy = busyFile === backup.filename;
                  return (
                    <tr key={backup.filename} className="transition hover:bg-ink-50/50">
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-ink-950 text-white">
                            <Database size={15} />
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-mono text-[11px] font-semibold text-ink-800">
                              {backup.filename}
                            </p>
                            <p className="mt-0.5 text-[10px] text-ink-400">
                              Base SQLite complète
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-600">
                          <Clock3 size={12} className="text-ink-400" />
                          {formatDateTime(backup.createdAt)}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone="sky">{formatBytes(backup.sizeBytes)}</Badge>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            title="Télécharger la sauvegarde"
                            disabled={busy}
                            onClick={() => handleDownload(backup)}
                            className="rounded-lg p-1.5 text-ink-400 transition hover:bg-sky-50 hover:text-sky-600 disabled:opacity-40"
                          >
                            <Download size={15} />
                          </button>
                          <button
                            type="button"
                            title="Restaurer cette sauvegarde"
                            disabled={busy}
                            onClick={() => setRestoreTarget(backup)}
                            className="rounded-lg p-1.5 text-amber-500 transition hover:bg-amber-50 hover:text-amber-700 disabled:opacity-40"
                          >
                            <RotateCcw size={15} />
                          </button>
                          <button
                            type="button"
                            title="Supprimer la sauvegarde"
                            disabled={busy}
                            onClick={() => setDeleteTarget(backup)}
                            className="rounded-lg p-1.5 text-ink-300 transition hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(restoreTarget)}
        onClose={() => setRestoreTarget(null)}
        onConfirm={handleRestore}
        loading={busyFile !== null}
        title="Restaurer cette sauvegarde ?"
        message={
          <>
            Toutes les données actuelles seront remplacées par le contenu de{" "}
            <strong className="font-semibold text-ink-800">
              {restoreTarget?.filename}
            </strong>
            . Une copie de sécurité de l'état actuel sera créée avant l'opération, puis
            toutes les sessions seront fermées.
          </>
        }
        confirmLabel="Restaurer la base"
        variant="danger"
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
        loading={busyFile !== null}
        title="Supprimer cette sauvegarde ?"
        message={
          <>
            Le fichier{" "}
            <strong className="font-semibold text-ink-800">
              {deleteTarget?.filename}
            </strong>{" "}
            sera définitivement supprimé du serveur. Les autres sauvegardes restent
            intactes.
          </>
        }
        confirmLabel="Supprimer le fichier"
        variant="danger"
      />
    </div>
  );
}

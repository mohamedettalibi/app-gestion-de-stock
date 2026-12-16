import { useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  KeyRound,
  LogOut,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "./ToastProvider";
import { Avatar, RoleBadge } from "./ui";
import { formatLongDate } from "../lib/format";

export function Topbar({
  pageTitle,
  onOpenPassword,
}: {
  pageTitle: string;
  onOpenPassword: () => void;
}) {
  const { user, logout } = useAuth();
  const toast = useToast();
  const [menuOpen, setMenuOpen] = useState(false);

  if (!user) return null;

  const handleLogout = async () => {
    setMenuOpen(false);
    await logout().catch(() => undefined);
    toast.success("Vous êtes déconnecté.", "À bientôt");
  };

  return (
    <header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b border-ink-100 bg-white/85 px-6 backdrop-blur-xl xl:px-8">
      <div className="flex min-w-0 items-center gap-3">
        <div className="hidden items-center gap-2 text-xs text-ink-400 sm:flex">
          <span className="font-medium">Espace de travail</span>
          <span className="text-ink-200">/</span>
        </div>
        <h2 className="truncate text-sm font-semibold text-ink-900">{pageTitle}</h2>
      </div>

      <div className="flex items-center gap-2.5 sm:gap-3">
        <div className="hidden items-center gap-1.5 rounded-lg border border-ink-100 bg-white px-2.5 py-1.5 text-[11px] font-medium text-ink-500 xl:flex">
          <CalendarDays size={13} className="text-ink-400" />
          <span className="capitalize">{formatLongDate()}</span>
        </div>

        <div className="hidden items-center gap-2 sm:flex">
          <RoleBadge role={user.role} />
          <span className="max-w-[170px] truncate rounded-full border border-ink-200 bg-ink-50 px-2.5 py-0.5 text-[11px] font-semibold text-ink-600">
            {user.role === "ADMIN" ? "Vue globale · tous les ateliers" : user.serviceNom ?? "Sans atelier"}
          </span>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((value) => !value)}
            className="flex items-center gap-2 rounded-xl border border-transparent p-1 pr-2 transition hover:border-ink-200 hover:bg-ink-50"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
          >
            <Avatar name={user.nomComplet} size="md" tone="dark" />
            <div className="hidden text-left lg:block">
              <p className="max-w-[140px] truncate text-xs font-semibold text-ink-800">
                {user.nomComplet}
              </p>
              <p className="max-w-[140px] truncate text-[10px] text-ink-400">
                @{user.username}
              </p>
            </div>
            <ChevronDown
              size={14}
              className={`text-ink-400 transition ${menuOpen ? "rotate-180" : ""}`}
            />
          </button>

          {menuOpen ? (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setMenuOpen(false)}
                aria-hidden="true"
              />
              <div
                role="menu"
                className="absolute right-0 top-full z-40 mt-2 w-72 animate-fade-in overflow-hidden rounded-2xl border border-ink-100 bg-white shadow-float"
              >
                <div className="border-b border-ink-100 bg-ink-50/60 px-4 py-4">
                  <div className="flex items-center gap-3">
                    <Avatar name={user.nomComplet} size="lg" tone="brand" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-ink-900">
                        {user.nomComplet}
                      </p>
                      <p className="truncate text-xs text-ink-400">@{user.username}</p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    <RoleBadge role={user.role} />
                    <span className="truncate rounded-full border border-ink-200 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-ink-500">
                      {user.role === "ADMIN" ? "Tous les ateliers" : user.serviceNom ?? "—"}
                    </span>
                  </div>
                </div>

                <div className="p-1.5">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenPassword();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-medium text-ink-600 transition hover:bg-ink-50 hover:text-ink-900"
                  >
                    <KeyRound size={15} className="text-ink-400" />
                    Modifier mon mot de passe
                  </button>

                  <div className="my-1 flex items-center gap-2 px-3 py-1 text-[10px] text-ink-400">
                    <ShieldCheck size={12} className="text-emerald-500" />
                    Session en mémoire · expiration 12 h
                  </div>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={handleLogout}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-left text-xs font-medium text-rose-600 transition hover:bg-rose-50"
                  >
                    <LogOut size={15} />
                    Se déconnecter
                  </button>
                </div>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </header>
  );
}

import { useState } from "react";
import { ArrowRight, BellRing, X } from "lucide-react";
import type { Reparation } from "../types";
import { formatNumber } from "../lib/format";

export const LOGIN_REMINDER_DURATION_MS = 7000;

interface LoginReminderToastProps {
  repairs: Reparation[];
  onClose: () => void;
  onView: () => void;
}

export function LoginReminderToast({
  repairs,
  onClose,
  onView,
}: LoginReminderToastProps) {
  const [paused, setPaused] = useState(false);
  const first = repairs[0];
  if (!first) return null;

  const count = repairs.length;
  const statusLabel =
    first.situationActuelle === "INSTANCE" ? "En instance" : "En cours";
  const others = count - 1;
  const title = `Rappel : ${formatNumber(count)} dossier${count > 1 ? "s" : ""} à suivre`;
  const summary = `${first.serviceNom} · ${statusLabel} · N°${first.numeroOrdre}${
    others > 0 ? ` · +${formatNumber(others)} autre${others > 1 ? "s" : ""}` : ""
  }`;

  return (
    <div
      role="status"
      aria-live="polite"
      data-reminder-toast="true"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      className="fixed bottom-5 right-5 z-40 w-[380px] max-w-[calc(100vw-2.5rem)] overflow-hidden rounded-xl border border-white/10 bg-surface shadow-float animate-fade-in"
    >
      <div className="flex items-start gap-2.5 p-3.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-brand-400/25 bg-surface-2 text-brand-300">
          <BellRing size={16} />
        </span>

        <div className="min-w-0 flex-1">
          <p className="truncate text-[12.5px] font-semibold leading-5 text-ink-900">
            {title}
          </p>
          <p
            title={summary}
            className="mt-0.5 truncate text-[11px] leading-4 text-ink-400"
          >
            {first.serviceNom} <span className="text-ink-300">·</span> {statusLabel}{" "}
            <span className="text-ink-300">·</span>{" "}
            <span className="font-mono text-[10.5px] text-ink-500">
              N°{first.numeroOrdre}
            </span>
            {others > 0 ? (
              <span className="text-ink-400">
                {" "}
                · +{formatNumber(others)} autre{others > 1 ? "s" : ""}
              </span>
            ) : null}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-0.5 self-center">
          <button
            type="button"
            onClick={onView}
            className="inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-semibold text-brand-300 transition hover:bg-brand-500/10 hover:text-ink-900"
          >
            Voir
            <ArrowRight size={12} />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le rappel"
            className="rounded-md p-1.5 text-ink-400 transition hover:bg-white/[0.06] hover:text-ink-200"
          >
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="absolute inset-x-0 bottom-0 h-[2px] bg-white/[0.06]">
        <div
          className="h-full w-full origin-left bg-gradient-to-r from-brand-500 to-emerald-400"
          style={{
            animationName: "reminder-progress",
            animationDuration: `${LOGIN_REMINDER_DURATION_MS}ms`,
            animationTimingFunction: "linear",
            animationFillMode: "forwards",
            animationPlayState: paused ? "paused" : "running",
          }}
          onAnimationEnd={(event) => {
            if (event.animationName === "reminder-progress") onClose();
          }}
        />
      </div>
    </div>
  );
}

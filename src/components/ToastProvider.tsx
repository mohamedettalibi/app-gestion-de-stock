import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { CircleAlert, CircleCheck, Info, X } from "lucide-react";
import { cx } from "../lib/format";

type ToastKind = "success" | "error" | "info";

interface Toast {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
}

interface ToastApi {
  success: (message: string, title?: string) => void;
  error: (message: string, title?: string) => void;
  info: (message: string, title?: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const KIND_STYLES: Record<ToastKind, string> = {
  success: "border-emerald-200 bg-emerald-50 text-emerald-900",
  error: "border-rose-200 bg-rose-50 text-rose-900",
  info: "border-sky-200 bg-sky-50 text-sky-900",
};

const KIND_ICON_STYLES: Record<ToastKind, string> = {
  success: "bg-emerald-100 text-emerald-700",
  error: "bg-rose-100 text-rose-700",
  info: "bg-sky-100 text-sky-700",
};

function ToastIcon({ kind }: { kind: ToastKind }) {
  const Icon = kind === "success" ? CircleCheck : kind === "error" ? CircleAlert : Info;
  return <Icon size={18} strokeWidth={2.2} />;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const counter = useRef(0);

  const remove = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (kind: ToastKind, message: string, title?: string) => {
      counter.current += 1;
      const id = counter.current;
      const toast: Toast = {
        id,
        kind,
        title: title ?? (kind === "success" ? "Opération réussie" : kind === "error" ? "Erreur" : "Information"),
        message,
      };
      setToasts((current) => [...current.slice(-3), toast]);
      window.setTimeout(() => remove(id), 5200);
    },
    [remove],
  );

  const api = useMemo<ToastApi>(
    () => ({
      success: (message, title) => push("success", message, title),
      error: (message, title) => push("error", message, title),
      info: (message, title) => push("info", message, title),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed bottom-5 right-5 z-[80] flex w-full max-w-sm flex-col gap-2">
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={cx(
              "pointer-events-auto flex animate-fade-in items-start gap-3 rounded-2xl border p-4 shadow-float",
              KIND_STYLES[toast.kind],
            )}
            role="status"
          >
            <div
              className={cx(
                "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full",
                KIND_ICON_STYLES[toast.kind],
              )}
            >
              <ToastIcon kind={toast.kind} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{toast.title}</p>
              {toast.message ? (
                <p className="mt-0.5 break-words text-sm opacity-80">{toast.message}</p>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => remove(toast.id)}
              className="rounded-lg p-1 opacity-50 transition hover:bg-white/10 hover:opacity-100"
              aria-label="Fermer la notification"
            >
              <X size={15} />
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast doit être utilisé à l'intérieur de ToastProvider.");
  }
  return context;
}

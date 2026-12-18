import {
  forwardRef,
  useEffect,
  useId,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  X,
  type LucideIcon,
} from "lucide-react";
import { cx, initials } from "../lib/format";
import { ROLE_LABELS, type Role } from "../types";

/* -------------------------------------------------------------------------- */
/*                                   Buttons                                  */
/* -------------------------------------------------------------------------- */

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "success" | "outline";
type ButtonSize = "sm" | "compact" | "md" | "lg" | "icon";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
}

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    "bg-brand-600 text-white shadow-sm hover:bg-brand-700 focus-visible:ring-brand-500/25",
  secondary:
    "border border-ink-200 bg-surface text-ink-700 shadow-sm hover:border-ink-300 hover:bg-surface-3 focus-visible:ring-ink-400/20",
  ghost:
    "text-ink-600 hover:bg-ink-100 hover:text-ink-900 focus-visible:ring-ink-400/20",
  danger:
    "bg-rose-600 text-white shadow-sm hover:bg-rose-700 focus-visible:ring-rose-500/25",
  success:
    "bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 focus-visible:ring-emerald-500/25",
  outline:
    "border border-ink-200 bg-transparent text-ink-700 hover:bg-surface focus-visible:ring-ink-400/20",
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: "h-9 gap-1.5 px-3 text-xs",
  compact: "h-9 gap-1.5 px-2.5 text-xs",
  md: "h-10 gap-2 px-4 text-sm",
  lg: "h-11 gap-2 px-5 text-sm",
  icon: "h-9 w-9 p-0",
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = "primary",
    size = "md",
    loading = false,
    leftIcon,
    rightIcon,
    className,
    children,
    disabled,
    type = "button",
    ...props
  },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-xl font-semibold transition focus-visible:outline-none focus-visible:ring-4 disabled:cursor-not-allowed disabled:opacity-60",
        BUTTON_VARIANTS[variant],
        BUTTON_SIZES[size],
        className,
      )}
      {...props}
    >
      {loading ? <Loader2 size={16} className="animate-spin" /> : leftIcon}
      {children}
      {rightIcon}
    </button>
  );
});

/* -------------------------------------------------------------------------- */
/*                                  Form fields                               */
/* -------------------------------------------------------------------------- */

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  leadingIcon?: ReactNode;
  trailing?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, error, hint, leadingIcon, trailing, className, id, required, ...props },
  ref,
) {
  const generatedId = useId();
  const inputId = id ?? generatedId;

  return (
    <div className="w-full min-w-0">
      {label ? (
        <label htmlFor={inputId} className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-ink-700">
          {label}
          {required ? <span className="text-rose-500">*</span> : null}
        </label>
      ) : null}
      <div className="relative">
        {leadingIcon ? (
          <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-ink-400">
            {leadingIcon}
          </span>
        ) : null}
        <input
          ref={ref}
          id={inputId}
          required={required}
          aria-invalid={Boolean(error)}
          className={cx(
            "input-base min-w-0",
            leadingIcon && "pl-10",
            trailing && "pr-11",
            error && "border-rose-300 focus:border-rose-400 focus:ring-rose-500/10",
            className,
          )}
          {...props}
        />
        {trailing ? (
          <span className="absolute inset-y-0 right-2 flex items-center">{trailing}</span>
        ) : null}
      </div>
      {error ? (
        <p className="mt-1.5 text-xs font-medium text-rose-600">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-ink-400">{hint}</p>
      ) : null}
    </div>
  );
});

export interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select(
  { label, error, hint, className, id, required, children, ...props },
  ref,
) {
  const generatedId = useId();
  const selectId = id ?? generatedId;

  return (
    <div className="w-full min-w-0">
      {label ? (
        <label htmlFor={selectId} className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-ink-700">
          {label}
          {required ? <span className="text-rose-500">*</span> : null}
        </label>
      ) : null}
      <select
        ref={ref}
        id={selectId}
        required={required}
        aria-invalid={Boolean(error)}
        className={cx(
          "select-base min-w-0",
          error && "border-rose-300 focus:border-rose-400 focus:ring-rose-500/10",
          className,
        )}
        {...props}
      >
        {children}
      </select>
      {error ? (
        <p className="mt-1.5 text-xs font-medium text-rose-600">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-ink-400">{hint}</p>
      ) : null}
    </div>
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  error?: string;
  hint?: string;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { label, error, hint, className, id, required, ...props },
  ref,
) {
  const generatedId = useId();
  const textareaId = id ?? generatedId;

  return (
    <div className="w-full">
      {label ? (
        <label htmlFor={textareaId} className="mb-1.5 flex items-center gap-1 text-xs font-semibold text-ink-700">
          {label}
          {required ? <span className="text-rose-500">*</span> : null}
        </label>
      ) : null}
      <textarea
        ref={ref}
        id={textareaId}
        required={required}
        aria-invalid={Boolean(error)}
        className={cx("textarea-base", error && "border-rose-300", className)}
        {...props}
      />
      {error ? (
        <p className="mt-1.5 text-xs font-medium text-rose-600">{error}</p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-ink-400">{hint}</p>
      ) : null}
    </div>
  );
});

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        {label ? <p className="text-sm font-semibold text-ink-800">{label}</p> : null}
        {description ? <p className="mt-0.5 text-xs text-ink-500">{description}</p> : null}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          "relative mt-0.5 inline-flex h-6 w-11 shrink-0 items-center rounded-full transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-500/20 disabled:cursor-not-allowed disabled:opacity-50",
          checked ? "bg-emerald-500" : "bg-ink-300",
        )}
      >
        <span
          className={cx(
            "inline-block h-4 w-4 transform rounded-full bg-white shadow-sm transition",
            checked ? "translate-x-6" : "translate-x-1",
          )}
        />
      </button>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                                   Badges                                   */
/* -------------------------------------------------------------------------- */

export type BadgeTone =
  | "slate"
  | "brand"
  | "emerald"
  | "amber"
  | "rose"
  | "sky"
  | "violet"
  | "zinc";

const BADGE_TONES: Record<BadgeTone, string> = {
  slate: "border-ink-200 bg-ink-50 text-ink-700",
  brand: "border-brand-200 bg-brand-50 text-brand-700",
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-700",
  amber: "border-amber-200 bg-amber-50 text-amber-700",
  rose: "border-rose-200 bg-rose-50 text-rose-700",
  sky: "border-sky-200 bg-sky-50 text-sky-700",
  violet: "border-violet-200 bg-violet-50 text-violet-700",
  zinc: "border-zinc-200 bg-zinc-100 text-zinc-600",
};

const DOT_TONES: Record<BadgeTone, string> = {
  slate: "bg-ink-400",
  brand: "bg-brand-500",
  emerald: "bg-emerald-500",
  amber: "bg-amber-500",
  rose: "bg-rose-500",
  sky: "bg-sky-500",
  violet: "bg-violet-500",
  zinc: "bg-zinc-400",
};

export function Badge({
  tone = "slate",
  dot = true,
  children,
  className,
}: {
  tone?: BadgeTone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
        BADGE_TONES[tone],
        className,
      )}
    >
      {dot ? <span className={cx("h-1.5 w-1.5 rounded-full", DOT_TONES[tone])} /> : null}
      {children}
    </span>
  );
}

const ETAT_TONES: Record<string, BadgeTone> = {
  Fonctionnel: "emerald",
  "En panne": "rose",
  "En réparation": "amber",
  "En attente": "sky",
  Réformé: "zinc",
};

export function EtatBadge({ etat }: { etat: string }) {
  return <Badge tone={ETAT_TONES[etat] ?? "slate"}>{etat}</Badge>;
}

const ROLE_TONES: Record<Role, BadgeTone> = {
  ADMIN: "brand",
  MANAGER: "violet",
  USER: "slate",
  DASHBOARD: "sky",
};

export function RoleBadge({ role }: { role: string }) {
  const known = (role in ROLE_LABELS ? role : "USER") as Role;
  return (
    <Badge tone={ROLE_TONES[known]} dot={false}>
      {ROLE_LABELS[known]}
    </Badge>
  );
}

/* -------------------------------------------------------------------------- */
/*                                   Avatar                                   */
/* -------------------------------------------------------------------------- */

export function Avatar({
  name,
  size = "md",
  tone = "dark",
}: {
  name: string;
  size?: "sm" | "md" | "lg";
  tone?: "dark" | "brand" | "light";
}) {
  const sizes = {
    sm: "h-7 w-7 text-[10px]",
    md: "h-9 w-9 text-xs",
    lg: "h-12 w-12 text-sm",
  };
  const tones = {
    dark: "bg-night text-white",
    brand: "bg-brand-100 text-brand-700",
    light: "bg-white/10 text-white ring-1 ring-white/15",
  };
  return (
    <span
      className={cx(
        "inline-flex shrink-0 items-center justify-center rounded-full font-bold tracking-wide",
        sizes[size],
        tones[tone],
      )}
    >
      {initials(name) || "?"}
    </span>
  );
}

/* -------------------------------------------------------------------------- */
/*                                    Cards                                   */
/* -------------------------------------------------------------------------- */

export function PageHeader({
  title,
  subtitle,
  actions,
  eyebrow,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  eyebrow?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-wrap items-end justify-between gap-4">
      <div className="min-w-0 flex-1 basis-[260px]">
        {eyebrow ? <div className="mb-2 flex items-center gap-2">{eyebrow}</div> : null}
        <h1 className="text-2xl font-bold tracking-tight text-ink-950">{title}</h1>
        {subtitle ? <p className="mt-1 max-w-3xl text-sm text-ink-500">{subtitle}</p> : null}
      </div>
      {actions ? (
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-2 sm:justify-end">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

export type StatTone = "brand" | "emerald" | "amber" | "rose" | "sky" | "violet" | "slate";

const STAT_TONES: Record<StatTone, string> = {
  brand: "bg-brand-50 text-brand-600",
  emerald: "bg-emerald-50 text-emerald-600",
  amber: "bg-amber-50 text-amber-600",
  rose: "bg-rose-50 text-rose-600",
  sky: "bg-sky-50 text-sky-600",
  violet: "bg-violet-50 text-violet-600",
  slate: "bg-ink-100 text-ink-600",
};

export function StatCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = "slate",
  onClick,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon: LucideIcon;
  tone?: StatTone;
  onClick?: () => void;
}) {
  const content = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-400">
            {label}
          </p>
          <p className="mt-2 text-3xl font-bold tracking-tight text-ink-950">{value}</p>
        </div>
        <span
          className={cx(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
            STAT_TONES[tone],
          )}
        >
          <Icon size={19} strokeWidth={2} />
        </span>
      </div>
      {hint ? <p className="mt-2 truncate text-xs text-ink-400">{hint}</p> : null}
    </>
  );

  const classes = cx(
    "card p-5 text-left transition",
    onClick && "hover:-translate-y-0.5 hover:border-ink-200 hover:shadow-float",
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={classes}>
        {content}
      </button>
    );
  }
  return <div className={classes}>{content}</div>;
}

/* -------------------------------------------------------------------------- */
/*                                 Loading/empty                              */
/* -------------------------------------------------------------------------- */

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx("animate-spin text-brand-600", className)} size={20} />;
}

export function LoadingState({ label = "Chargement des données…" }: { label?: string }) {
  return (
    <div className="flex min-h-[280px] flex-col items-center justify-center gap-3">
      <Spinner className="h-7 w-7" />
      <p className="text-sm text-ink-500">{label}</p>
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
  className,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cx("flex flex-col items-center justify-center px-6 py-14 text-center", className)}>
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-ink-50 text-ink-400">
        <Icon size={24} />
      </div>
      <h3 className="mt-4 text-sm font-semibold text-ink-800">{title}</h3>
      {description ? <p className="mt-1 max-w-sm text-sm text-ink-500">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                                 Pagination                                 */
/* -------------------------------------------------------------------------- */

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [10, 25, 50],
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange?: (size: number) => void;
  pageSizeOptions?: number[];
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-col gap-3 border-t border-ink-100 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-center gap-3 text-xs text-ink-500">
        <span>
          <strong className="font-semibold text-ink-700">{from}</strong>–
          <strong className="font-semibold text-ink-700">{to}</strong> sur{" "}
          <strong className="font-semibold text-ink-700">{total}</strong>
        </span>
        {onPageSizeChange ? (
          <label className="flex items-center gap-1.5">
            <span className="text-ink-400">Lignes</span>
            <select
              value={pageSize}
              onChange={(event) => onPageSizeChange(Number(event.target.value))}
              className="rounded-lg border border-ink-200 bg-surface px-2 py-1 text-xs font-medium text-ink-700 outline-none focus:border-brand-400"
            >
              {pageSizeOptions.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>
      <div className="flex items-center gap-1">
        <Button
          variant="secondary"
          size="icon"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Page précédente"
        >
          <ChevronLeft size={16} />
        </Button>
        <span className="px-3 text-xs font-medium text-ink-600">
          Page {page} / {pages}
        </span>
        <Button
          variant="secondary"
          size="icon"
          disabled={page >= pages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Page suivante"
        >
          <ChevronRight size={16} />
        </Button>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                                    Modal                                   */
/* -------------------------------------------------------------------------- */

type ModalSize = "sm" | "md" | "lg" | "xl" | "2xl" | "3xl" | "4xl" | "5xl";

const MODAL_SIZES: Record<ModalSize, string> = {
  sm: "max-w-md",
  md: "max-w-xl",
  lg: "max-w-2xl",
  xl: "max-w-3xl",
  "2xl": "max-w-4xl",
  "3xl": "max-w-5xl",
  "4xl": "max-w-6xl",
  "5xl": "max-w-7xl",
};

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon,
  size = "lg",
  footer,
  children,
  bodyClassName,
  hideClose = false,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  size?: ModalSize;
  footer?: ReactNode;
  children: ReactNode;
  bodyClassName?: string;
  hideClose?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div
      data-modal-overlay
      className="fixed inset-0 z-50 overflow-y-auto bg-black/60 p-4 backdrop-blur-[2px] sm:p-6"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex min-h-full items-start justify-center py-2 sm:py-4">
        <div
          data-modal-panel
          role="dialog"
          aria-modal="true"
          aria-label={title}
          className={cx(
            "flex max-h-[calc(100vh-2rem)] w-full animate-scale-in flex-col overflow-hidden rounded-2xl border border-ink-200 bg-surface shadow-float sm:max-h-[calc(100vh-4rem)]",
            MODAL_SIZES[size],
          )}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <div
            data-modal-header
            className="flex items-start gap-3 border-b border-ink-100 px-5 py-4 sm:px-6"
          >
            {icon ? (
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
                {icon}
              </div>
            ) : null}
            <div className="min-w-0 flex-1">
              <h2 className="truncate text-base font-bold text-ink-950">{title}</h2>
              {subtitle ? <p className="mt-0.5 text-xs text-ink-500">{subtitle}</p> : null}
            </div>
            {hideClose ? null : (
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
                aria-label="Fermer"
              >
                <X size={18} />
              </button>
            )}
          </div>
          <div
            data-modal-body
            className={cx("min-h-0 flex-1 overflow-y-auto px-5 py-5 sm:px-6", bodyClassName)}
          >
            {children}
          </div>
          {footer ? (
            <div
              data-modal-footer
              className="flex flex-wrap items-center justify-end gap-2 border-t border-ink-100 bg-ink-50/50 px-5 py-3.5 sm:px-6"
            >
              {footer}
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = "Confirmer",
  cancelLabel = "Annuler",
  variant = "danger",
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ButtonVariant;
  loading?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={variant} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm leading-relaxed text-ink-600">{message}</p>
    </Modal>
  );
}

/* -------------------------------------------------------------------------- */
/*                                    Tabs                                    */
/* -------------------------------------------------------------------------- */

export interface TabItem {
  id: string;
  label: string;
  icon?: LucideIcon;
  count?: number;
}

export function Tabs({
  tabs,
  active,
  onChange,
}: {
  tabs: TabItem[];
  active: string;
  onChange: (id: string) => void;
}) {
  return (
    <div
      role="tablist"
      className="flex min-w-0 gap-1 overflow-x-auto border-b border-ink-100 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const isActive = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={cx(
              "-mb-px inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-t-lg border-b-2 px-3 py-2.5 text-[11.5px] font-semibold transition",
              isActive
                ? "border-brand-500 bg-white/[0.045] text-ink-950"
                : "border-transparent text-ink-400 hover:bg-white/[0.025] hover:text-ink-200",
            )}
          >
            {Icon ? <Icon size={14} /> : null}
            {tab.label}
            {typeof tab.count === "number" ? (
              <span
                className={cx(
                  "rounded-md px-1.5 py-0.5 text-[9.5px] font-bold",
                  isActive
                    ? "bg-brand-500/20 text-brand-300"
                    : "bg-white/[0.05] text-ink-400",
                )}
              >
                {tab.count}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                               Detail helpers                               */
/* -------------------------------------------------------------------------- */

export function DetailItem({
  label,
  value,
  icon: Icon,
}: {
  label: string;
  value: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div className="print-break-avoid min-w-0">
      <dt className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.11em] text-ink-400">
        {Icon ? <Icon size={12} /> : null}
        {label}
      </dt>
      <dd className="mt-1 break-words text-sm font-medium text-ink-800">{value || "—"}</dd>
    </div>
  );
}

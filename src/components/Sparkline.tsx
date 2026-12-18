import { useId } from "react";
import { cx } from "../lib/format";

export function Sparkline({
  values,
  color,
  width = 78,
  height = 32,
}: {
  values: number[];
  color: string;
  width?: number;
  height?: number;
}) {
  const gradientId = `spark-${useId().replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const padX = 4;
  const padY = 4;
  const safe =
    values.length >= 2
      ? values
      : values.length === 1
        ? [values[0], values[0]]
        : [0, 0];
  const min = Math.min(...safe);
  const max = Math.max(...safe);
  const span = max - min;
  const points = safe.map((value, index) => ({
    x: padX + (index / (safe.length - 1)) * (width - padX * 2),
    y:
      span === 0
        ? height / 2
        : height - padY - ((value - min) / span) * (height - padY * 2),
  }));

  let linePath = `M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[index - 1] ?? points[index];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[index + 2] ?? p2;
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    linePath += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  const first = points[0];
  const last = points[points.length - 1];
  const areaPath = `${linePath} L ${last.x.toFixed(2)} ${height} L ${first.x.toFixed(2)} ${height} Z`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className="shrink-0 overflow-visible"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.32" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradientId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function SparkKpiCard({
  label,
  value,
  suffix,
  hint,
  values,
  sparkColor,
  cardClassName,
  valueClassName,
  valueColor,
  labelClassName,
  onClick,
}: {
  label: string;
  value: string;
  suffix?: string;
  hint: string;
  values: number[];
  sparkColor: string;
  cardClassName?: string;
  valueClassName?: string;
  valueColor?: string;
  labelClassName?: string;
  onClick?: () => void;
}) {
  const content = (
    <>
      <p
        title={label}
        className={cx("truncate text-[10.5px] font-medium text-ink-400", labelClassName)}
      >
        {label}
      </p>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p
            title={suffix ? `${value} ${suffix}` : value}
            className={cx(
              "truncate text-[18px] font-bold leading-tight tracking-tight text-ink-950 sm:text-[19px]",
              valueClassName,
            )}
            style={valueColor ? { color: valueColor } : undefined}
          >
            {value}
            {suffix ? (
              <span className="ml-1 text-[10.5px] font-semibold">{suffix}</span>
            ) : null}
          </p>
          <p title={hint} className="mt-1.5 truncate text-[9.5px] text-ink-400">
            {hint}
          </p>
        </div>
        <Sparkline values={values} color={sparkColor} width={64} height={30} />
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={cx(
          "min-w-0 rounded-xl border p-3.5 text-left shadow-card transition hover:-translate-y-0.5 hover:border-ink-200 hover:shadow-float",
          cardClassName ?? "border-ink-100 bg-surface",
        )}
      >
        {content}
      </button>
    );
  }

  return (
    <div
      className={cx(
        "min-w-0 rounded-xl border p-3.5 shadow-card",
        cardClassName ?? "border-ink-100 bg-surface",
      )}
    >
      {content}
    </div>
  );
}

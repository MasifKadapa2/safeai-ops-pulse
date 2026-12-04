"use client";

import { useMemo, useState } from "react";
import {
  formatCompactNumber,
  formatCurrency,
  formatInteger,
  formatLatency,
  formatPercent,
  formatShortDate,
} from "@/lib/format";
import type { DailyPoint } from "@/lib/types";

type MetricKey = "errorRate" | "avgP95Ms" | "costUsd" | "requests";

interface MetricConfig {
  key: MetricKey;
  label: string;
  stroke: string;
  fillStart: string;
  format: (value: number | null) => string;
  axisFormat: (value: number) => string;
}

const METRICS: MetricConfig[] = [
  {
    key: "errorRate",
    label: "Error Rate",
    stroke: "#DC2626",
    fillStart: "rgba(220, 38, 38, 0.14)",
    format: (v) => formatPercent(v),
    axisFormat: (v) => `${v.toFixed(1)}%`,
  },
  {
    key: "avgP95Ms",
    label: "P95 Latency",
    stroke: "#2563EB",
    fillStart: "rgba(37, 99, 235, 0.14)",
    format: (v) => formatLatency(v),
    axisFormat: (v) => `${Math.round(v)}ms`,
  },
  {
    key: "costUsd",
    label: "Daily Spend",
    stroke: "#059669",
    fillStart: "rgba(5, 150, 105, 0.14)",
    format: (v) => formatCurrency(v),
    axisFormat: (v) => `$${Math.round(v)}`,
  },
  {
    key: "requests",
    label: "Requests",
    stroke: "#0F172A",
    fillStart: "rgba(15, 23, 42, 0.10)",
    format: (v) => (v === null ? "—" : formatCompactNumber(v)),
    axisFormat: (v) => formatCompactNumber(v),
  },
];

function isWeekendUtc(isoDate: string): boolean {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  const day = d.getUTCDay();
  return day === 0 || day === 6;
}

interface UsageTrendChartProps {
  dailySeries: DailyPoint[];
  activeService: string;
}

export function UsageTrendChart({ dailySeries, activeService }: UsageTrendChartProps) {
  const [selectedMetric, setSelectedMetric] = useState<MetricKey>("errorRate");
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);

  const metric = METRICS.find((m) => m.key === selectedMetric) ?? METRICS[0]!;

  const chartStats = useMemo(() => {
    const values = dailySeries.map((d) => {
      if (selectedMetric === "errorRate") return d.serviceCount > 0 ? d.errorRate : null;
      if (selectedMetric === "avgP95Ms") return d.avgP95Ms;
      if (selectedMetric === "costUsd") return d.costUsd;
      return d.serviceCount > 0 ? d.requests : null;
    });

    const numericValues = values.filter((v): v is number => v !== null);
    const maxVal = numericValues.length > 0 ? Math.max(...numericValues) : 1;
    const minVal = 0;
    const paddedMax = maxVal === 0 ? 1 : maxVal * 1.12;
    const avgVal =
      numericValues.length > 0
        ? numericValues.reduce((s, v) => s + v, 0) / numericValues.length
        : null;

    return { values, minVal, maxVal: paddedMax, avgVal };
  }, [dailySeries, selectedMetric]);

  // SVG coordinate space
  const width = 880;
  const height = 270;
  const padLeft = 58;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xForIndex = (idx: number): number => {
    if (dailySeries.length <= 1) return padLeft + plotW / 2;
    return padLeft + (idx / (dailySeries.length - 1)) * plotW;
  };

  const yForValue = (val: number): number => {
    const ratio = (val - chartStats.minVal) / (chartStats.maxVal - chartStats.minVal || 1);
    return padTop + plotH - ratio * plotH;
  };

  // Build segmented paths so missing/null values break cleanly instead of dropping to 0
  const segments = useMemo(() => {
    const segs: Array<Array<{ x: number; y: number; index: number }>> = [];
    let current: Array<{ x: number; y: number; index: number }> = [];
    const span = chartStats.maxVal - chartStats.minVal || 1;

    chartStats.values.forEach((val, idx) => {
      if (val === null) {
        if (current.length > 0) {
          segs.push(current);
          current = [];
        }
        return;
      }
      const x =
        dailySeries.length <= 1
          ? padLeft + plotW / 2
          : padLeft + (idx / (dailySeries.length - 1)) * plotW;
      const y = padTop + plotH - ((val - chartStats.minVal) / span) * plotH;
      current.push({ x, y, index: idx });
    });

    if (current.length > 0) segs.push(current);
    return segs;
  }, [chartStats, dailySeries.length, padLeft, padTop, plotH, plotW]);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => chartStats.maxVal * t);
  const xTickStep = dailySeries.length > 16 ? 5 : dailySeries.length > 8 ? 2 : 1;

  const hoveredPoint = hoverIndex !== null ? dailySeries[hoverIndex] : null;
  const hoveredValue = hoverIndex !== null ? chartStats.values[hoverIndex] ?? null : null;

  return (
    <section
      aria-label="Daily service telemetry trend"
      className="rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-[#101828]">
            Daily Trajectory ·{" "}
            <span className="font-mono text-[#344054]">
              {activeService === "all" ? "All 8 Services" : activeService}
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-[#667085]">
            Dashed line shows period mean · shaded bands mark weekends · amber pins mark sanitized gaps.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Chart metric"
          className="inline-flex rounded-lg border border-[#E4E7EC] bg-[#F7F8FA] p-0.5"
        >
          {METRICS.map((m) => {
            const active = m.key === selectedMetric;
            return (
              <button
                key={m.key}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setSelectedMetric(m.key)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                  active
                    ? "bg-white text-[#101828] shadow-xs"
                    : "text-[#475467] hover:text-[#101828]"
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>
      </div>

      {dailySeries.length === 0 ? (
        <div className="flex h-64 items-center justify-center text-sm text-[#667085]">
          No telemetry matches the active filters.
        </div>
      ) : (
        <div className="relative mt-4">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-64 w-full overflow-visible select-none"
            onMouseLeave={() => setHoverIndex(null)}
          >
            <defs>
              <linearGradient id={`grad-${selectedMetric}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={metric.fillStart} />
                <stop offset="100%" stopColor="rgba(255,255,255,0)" />
              </linearGradient>
            </defs>

            {/* Weekend shading bands (Sat/Sun) */}
            {dailySeries.map((point, idx) => {
              if (!isWeekendUtc(point.date) || dailySeries.length <= 1) return null;
              const step = plotW / (dailySeries.length - 1);
              const x = Math.max(padLeft, xForIndex(idx) - step / 2);
              const bandW = Math.min(step, padLeft + plotW - x);
              return (
                <rect
                  key={`wknd-${point.date}`}
                  x={x}
                  y={padTop}
                  width={Math.max(0, bandW)}
                  height={plotH}
                  fill="#F2F4F7"
                  opacity={0.7}
                />
              );
            })}

            {/* Horizontal grid lines */}
            {yTicks.map((tick, idx) => {
              const y = yForValue(tick);
              return (
                <g key={idx}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="#F2F4F7"
                    strokeWidth="1"
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    className="fill-[#667085] font-mono text-[10px] tabular-nums"
                  >
                    {metric.axisFormat(tick)}
                  </text>
                </g>
              );
            })}

            {/* Period average reference line */}
            {chartStats.avgVal !== null && (
              <g>
                <line
                  x1={padLeft}
                  y1={yForValue(chartStats.avgVal)}
                  x2={width - padRight}
                  y2={yForValue(chartStats.avgVal)}
                  stroke="#98A2B3"
                  strokeWidth="1"
                  strokeDasharray="4 4"
                />
                <text
                  x={width - padRight}
                  y={yForValue(chartStats.avgVal) - 5}
                  textAnchor="end"
                  className="fill-[#667085] font-mono text-[10px]"
                >
                  avg {metric.format(chartStats.avgVal)}
                </text>
              </g>
            )}

            {/* Area + Line segments */}
            {segments.map((seg, segIdx) => {
              if (seg.length === 0) return null;
              const linePath = seg
                .map((p, i) => `${i === 0 ? "M" : "L"} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
                .join(" ");
              const baselineY = padTop + plotH;
              const areaPath =
                seg.length > 1
                  ? `${linePath} L ${seg[seg.length - 1]!.x.toFixed(1)} ${baselineY} L ${seg[0]!.x.toFixed(1)} ${baselineY} Z`
                  : "";

              return (
                <g key={segIdx}>
                  {areaPath && (
                    <path d={areaPath} fill={`url(#grad-${selectedMetric})`} />
                  )}
                  <path
                    d={linePath}
                    fill="none"
                    stroke={metric.stroke}
                    strokeWidth="2.2"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                  {seg.length === 1 && (
                    <circle
                      cx={seg[0]!.x}
                      cy={seg[0]!.y}
                      r={3.5}
                      fill={metric.stroke}
                    />
                  )}
                </g>
              );
            })}

            {/* Data quality / gap pins */}
            {dailySeries.map((point, idx) => {
              if (!point.hasGap) return null;
              const x = xForIndex(idx);
              const val = chartStats.values[idx];
              const y = val !== null && val !== undefined ? yForValue(val) : padTop + plotH;
              return (
                <g key={`gap-${point.date}`}>
                  <line
                    x1={x}
                    y1={padTop}
                    x2={x}
                    y2={padTop + plotH}
                    stroke="#F59E0B"
                    strokeWidth="1"
                    strokeDasharray="2 3"
                    opacity={0.55}
                  />
                  <circle
                    cx={x}
                    cy={y}
                    r={4}
                    fill="#FEF3C7"
                    stroke="#D97706"
                    strokeWidth="1.5"
                  />
                </g>
              );
            })}

            {/* X-axis date ticks */}
            {dailySeries.map((point, idx) => {
              const isFirst = idx === 0;
              const isLast = idx === dailySeries.length - 1;
              if (!isFirst && !isLast && idx % xTickStep !== 0) return null;
              return (
                <text
                  key={point.date}
                  x={xForIndex(idx)}
                  y={height - 10}
                  textAnchor={isFirst ? "start" : isLast ? "end" : "middle"}
                  className="fill-[#667085] font-mono text-[10px]"
                >
                  {formatShortDate(point.date)}
                </text>
              );
            })}

            {/* Hover vertical guide & active dot */}
            {hoverIndex !== null && hoveredPoint && (
              <g>
                <line
                  x1={xForIndex(hoverIndex)}
                  y1={padTop}
                  x2={xForIndex(hoverIndex)}
                  y2={padTop + plotH}
                  stroke="#101828"
                  strokeWidth="1"
                  opacity={0.25}
                />
                {hoveredValue !== null && (
                  <circle
                    cx={xForIndex(hoverIndex)}
                    cy={yForValue(hoveredValue)}
                    r={4.5}
                    fill="#FFFFFF"
                    stroke={metric.stroke}
                    strokeWidth="2.5"
                  />
                )}
              </g>
            )}

            {/* Invisible interactive hit columns */}
            {dailySeries.map((point, idx) => {
              const colW = dailySeries.length > 1 ? plotW / (dailySeries.length - 1) : plotW;
              const x = xForIndex(idx) - colW / 2;
              return (
                <rect
                  key={`hit-${point.date}`}
                  x={Math.max(padLeft, x)}
                  y={padTop}
                  width={colW}
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoverIndex(idx)}
                />
              );
            })}
          </svg>

          {/* Floating tooltip (flips sides so it never covers the hovered data point) */}
          {hoverIndex !== null && hoveredPoint && (
            <div
              className={`pointer-events-none absolute top-2 z-10 w-64 rounded-lg border border-slate-700 bg-[#101828] p-3 text-xs text-white shadow-lg ${
                hoverIndex >= dailySeries.length / 2 ? "left-16" : "right-3"
              }`}
            >
              <div className="flex items-center justify-between border-b border-slate-700 pb-1.5">
                <span className="font-mono font-semibold">
                  {hoveredPoint.date}
                </span>
                <span className="font-mono text-slate-300 tabular-nums">
                  {hoveredPoint.serviceCount} svc
                </span>
              </div>
              <dl className="mt-2 space-y-1 tabular-nums">
                <div className="flex justify-between">
                  <dt className="text-slate-400">Error rate</dt>
                  <dd className="font-mono font-medium">
                    {formatPercent(hoveredPoint.errorRate)} ({formatInteger(hoveredPoint.errors)})
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Avg P95</dt>
                  <dd className="font-mono font-medium">
                    {formatLatency(hoveredPoint.avgP95Ms)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Spend</dt>
                  <dd className="font-mono font-medium">
                    {formatCurrency(hoveredPoint.costUsd)}
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-slate-400">Requests</dt>
                  <dd className="font-mono font-medium">
                    {formatInteger(hoveredPoint.requests)}
                  </dd>
                </div>
              </dl>
              {hoveredPoint.gapNotes.length > 0 && (
                <div className="mt-2 border-t border-slate-700 pt-1.5 text-[11px] text-amber-300">
                  {hoveredPoint.gapNotes.map((note, i) => (
                    <div key={i}>{note}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

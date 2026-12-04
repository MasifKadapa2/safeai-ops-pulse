"use client";

import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import {
  formatCompactNumber,
  formatCurrency,
  formatDelta,
  formatLatency,
  formatPercent,
} from "@/lib/format";
import type { HealthStatus, ServiceSummary } from "@/lib/types";

type SortColumn =
  | "status"
  | "service"
  | "requests"
  | "errorRate"
  | "avgP95Ms"
  | "totalCostUsd"
  | "costPer1kReq";

interface ServiceHealthTableProps {
  services: ServiceSummary[];
  activeService: string;
  onSelectService: (service: string) => void;
}

const STATUS_BADGES: Record<HealthStatus, { label: string; classes: string; rank: number }> = {
  degrading: {
    label: "Degrading",
    classes: "bg-red-50 text-red-700 ring-1 ring-red-200",
    rank: 0,
  },
  elevated: {
    label: "Elevated",
    classes: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
    rank: 1,
  },
  healthy: {
    label: "Healthy",
    classes: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
    rank: 2,
  },
};

function MiniSparkline({
  points,
  stroke,
}: {
  points: Array<{ date: string; value: number }>;
  stroke: string;
}) {
  if (points.length < 2) {
    return <span className="text-xs text-slate-400">—</span>;
  }
  const w = 72;
  const h = 22;
  const vals = points.map((p) => p.value);
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const span = max - min || 1;

  const d = points
    .map((p, idx) => {
      const x = (idx / (points.length - 1)) * w;
      const y = h - 2 - ((p.value - min) / span) * (h - 4);
      return `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true" className="overflow-visible">
      <path d={d} fill="none" stroke={stroke} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function SortHeader({
  col,
  label,
  align = "right",
  sortBy,
  sortDir,
  onToggle,
}: {
  col: SortColumn;
  label: string;
  align?: "left" | "right";
  sortBy: SortColumn;
  sortDir: "asc" | "desc";
  onToggle: (col: SortColumn) => void;
}) {
  const active = sortBy === col;
  return (
    <th
      className={`px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-[#667085] ${
        align === "left" ? "text-left" : "text-right"
      }`}
    >
      <button
        type="button"
        onClick={() => onToggle(col)}
        className={`inline-flex items-center gap-1 hover:text-[#101828] cursor-pointer ${
          align === "right" ? "flex-row-reverse" : ""
        }`}
      >
        <span>{label}</span>
        {active &&
          (sortDir === "asc" ? (
            <ArrowUp className="h-3 w-3" aria-hidden="true" />
          ) : (
            <ArrowDown className="h-3 w-3" aria-hidden="true" />
          ))}
      </button>
    </th>
  );
}

export function ServiceHealthTable({
  services,
  activeService,
  onSelectService,
}: ServiceHealthTableProps) {
  const [sortBy, setSortBy] = useState<SortColumn>("status");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");

  const toggleSort = (col: SortColumn) => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortBy(col);
      setSortDir(col === "status" || col === "service" ? "asc" : "desc");
    }
  };

  const sorted = useMemo(() => {
    const dir = sortDir === "asc" ? 1 : -1;
    return [...services].sort((a, b) => {
      switch (sortBy) {
        case "status": {
          const rankDiff = STATUS_BADGES[a.status].rank - STATUS_BADGES[b.status].rank;
          return rankDiff !== 0 ? rankDiff * dir : (b.errorRate - a.errorRate);
        }
        case "service":
          return a.service.localeCompare(b.service) * dir;
        case "requests":
          return (a.requests - b.requests) * dir;
        case "errorRate":
          return (a.errorRate - b.errorRate) * dir;
        case "avgP95Ms":
          return ((a.avgP95Ms ?? -1) - (b.avgP95Ms ?? -1)) * dir;
        case "totalCostUsd":
          return (a.totalCostUsd - b.totalCostUsd) * dir;
        case "costPer1kReq":
          return (a.costPer1kReq - b.costPer1kReq) * dir;
      }
    });
  }, [services, sortBy, sortDir]);

  return (
    <section
      aria-label="Service health matrix"
      className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E7EC] px-5 py-3.5">
        <div>
          <h2 className="text-sm font-semibold text-[#101828]">
            Service Health Matrix
          </h2>
          <p className="text-xs text-[#667085]">
            Click any row to filter the dashboard to that service.
          </p>
        </div>
        <span className="font-mono text-xs text-[#667085] tabular-nums">
          {services.length} {services.length === 1 ? "service" : "services"} shown
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-[#F2F4F7] text-sm">
          <thead className="bg-[#F9FAFB]">
            <tr>
              <SortHeader col="service" label="Service" align="left" sortBy={sortBy} sortDir={sortDir} onToggle={toggleSort} />
              <SortHeader col="status" label="Status" align="left" sortBy={sortBy} sortDir={sortDir} onToggle={toggleSort} />
              <SortHeader col="requests" label="Requests" sortBy={sortBy} sortDir={sortDir} onToggle={toggleSort} />
              <SortHeader col="errorRate" label="Error Rate" sortBy={sortBy} sortDir={sortDir} onToggle={toggleSort} />
              <th className="px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
                Err Trend
              </th>
              <SortHeader col="avgP95Ms" label="Avg P95" sortBy={sortBy} sortDir={sortDir} onToggle={toggleSort} />
              <SortHeader col="totalCostUsd" label="Spend" sortBy={sortBy} sortDir={sortDir} onToggle={toggleSort} />
              <SortHeader col="costPer1kReq" label="$/1k Req" sortBy={sortBy} sortDir={sortDir} onToggle={toggleSort} />
              <th className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
                Coverage
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[#F2F4F7]">
            {sorted.map((svc) => {
              const badge = STATUS_BADGES[svc.status];
              const isSelected = activeService === svc.service;
              const hasGap =
                svc.daysReported < svc.expectedDays ||
                svc.p95ValidDays < svc.daysReported ||
                svc.costValidDays < svc.daysReported;

              return (
                <tr
                  key={svc.service}
                  onClick={() => onSelectService(isSelected ? "all" : svc.service)}
                  className={`cursor-pointer transition-colors ${
                    isSelected
                      ? "bg-slate-900/[0.04]"
                      : "hover:bg-[#F9FAFB]"
                  }`}
                >
                  <td className="whitespace-nowrap px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          svc.status === "degrading"
                            ? "bg-red-500"
                            : svc.status === "elevated"
                              ? "bg-amber-500"
                              : "bg-emerald-500"
                        }`}
                        aria-hidden="true"
                      />
                      <div>
                        <div className="font-mono text-xs font-semibold text-[#101828]">
                          {svc.service}
                        </div>
                        <div className="font-mono text-[11px] text-[#667085]">
                          {svc.region}
                        </div>
                      </div>
                    </div>
                  </td>

                  <td className="whitespace-nowrap px-4 py-3">
                    <span
                      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge.classes}`}
                    >
                      {badge.label}
                    </span>
                  </td>

                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-[#101828] tabular-nums">
                    {formatCompactNumber(svc.requests)}
                  </td>

                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums">
                    <div className="font-semibold text-[#101828]">
                      {formatPercent(svc.errorRate)}
                    </div>
                    {svc.errorRateDeltaPct !== null && Math.abs(svc.errorRateDeltaPct) >= 15 && (
                      <div
                        className={`text-[11px] ${
                          svc.errorRateDeltaPct > 0 ? "text-red-600" : "text-emerald-600"
                        }`}
                      >
                        {formatDelta(svc.errorRateDeltaPct)} 7d
                      </div>
                    )}
                  </td>

                  <td className="whitespace-nowrap px-4 py-3">
                    <MiniSparkline
                      points={svc.sparklineErrorRates}
                      stroke={
                        svc.status === "degrading"
                          ? "#DC2626"
                          : svc.status === "elevated"
                            ? "#D97706"
                            : "#059669"
                      }
                    />
                  </td>

                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums">
                    <div className="font-semibold text-[#101828]">
                      {formatLatency(svc.avgP95Ms)}
                    </div>
                    {svc.p95DeltaPct !== null && Math.abs(svc.p95DeltaPct) >= 15 && (
                      <div
                        className={`text-[11px] ${
                          svc.p95DeltaPct > 0 ? "text-red-600" : "text-emerald-600"
                        }`}
                      >
                        {formatDelta(svc.p95DeltaPct)} 7d
                      </div>
                    )}
                  </td>

                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs font-medium text-[#101828] tabular-nums">
                    {formatCurrency(svc.totalCostUsd)}
                  </td>

                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs text-[#475467] tabular-nums">
                    {formatCurrency(svc.costPer1kReq)}
                  </td>

                  <td className="whitespace-nowrap px-4 py-3 text-right font-mono text-xs tabular-nums">
                    <span
                      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] ${
                        hasGap
                          ? "bg-amber-50 text-amber-800 ring-1 ring-amber-200"
                          : "bg-slate-50 text-[#475467]"
                      }`}
                      title={`Days: ${svc.daysReported}/${svc.expectedDays}, P95: ${svc.p95ValidDays}/${svc.daysReported}, Billing: ${svc.costValidDays}/${svc.daysReported}`}
                    >
                      {svc.daysReported}/{svc.expectedDays}d
                      {hasGap ? " · gap" : ""}
                    </span>
                  </td>
                </tr>
              );
            })}

            {sorted.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-sm text-[#667085]">
                  No services match your current filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

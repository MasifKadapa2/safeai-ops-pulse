"use client";

import { AlertTriangle, Clock, DollarSign, TrendingDown, TrendingUp } from "lucide-react";
import {
  formatCompactNumber,
  formatCurrency,
  formatDelta,
  formatInteger,
  formatLatency,
  formatPercent,
} from "@/lib/format";
import type { KpiSummary, ServiceSummary } from "@/lib/types";

interface KpiStripProps {
  kpis: KpiSummary;
  servicesSummary: ServiceSummary[];
  activeService: string;
}

function DeltaPill({
  deltaPct,
  higherIsWorse = true,
  label,
}: {
  deltaPct: number | null;
  higherIsWorse?: boolean;
  label: string;
}) {
  if (deltaPct === null) {
    return (
      <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
        {label}
      </span>
    );
  }

  const isUp = deltaPct > 2;
  const isDown = deltaPct < -2;
  const isBad = higherIsWorse ? isUp : isDown;
  const isGood = higherIsWorse ? isDown : isUp;

  const tone = isBad
    ? "bg-red-50 text-red-700 ring-1 ring-red-200/80"
    : isGood
      ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/80"
      : "bg-slate-100 text-slate-700";

  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums ${tone}`}>
      {isUp ? (
        <TrendingUp className="h-3 w-3" aria-hidden="true" />
      ) : isDown ? (
        <TrendingDown className="h-3 w-3" aria-hidden="true" />
      ) : null}
      {formatDelta(deltaPct)} {label}
    </span>
  );
}

export function KpiStrip({ kpis, servicesSummary, activeService }: KpiStripProps) {
  const worstErrService = [...servicesSummary].sort((a, b) => b.errorRate - a.errorRate)[0];
  const slowestService = [...servicesSummary]
    .filter((s) => s.avgP95Ms !== null)
    .sort((a, b) => (b.avgP95Ms ?? 0) - (a.avgP95Ms ?? 0))[0];
  const topSpendService = [...servicesSummary].sort((a, b) => b.totalCostUsd - a.totalCostUsd)[0];

  const excludedSpendCount = Math.max(0, kpis.expectedSlotCount - kpis.costValidCount);
  const missingP95Count = Math.max(0, kpis.expectedSlotCount - kpis.p95SampleCount);

  return (
    <section aria-label="Key decision metrics" className="grid grid-cols-1 gap-4 md:grid-cols-3">
      {/* 1. Reliability / Error Rate */}
      <article className="rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium uppercase tracking-wider text-[#667085]">
            Reliability · Error Rate
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-50 text-slate-600 ring-1 ring-slate-200/70">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </div>

        <div className="mt-3 flex items-baseline gap-2.5">
          <span className="font-mono text-3xl font-semibold tracking-tight text-[#101828] tabular-nums">
            {formatPercent(kpis.errorRate)}
          </span>
          <DeltaPill
            deltaPct={kpis.errorRateDeltaPct}
            higherIsWorse
            label="recent vs base"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#F2F4F7] pt-3 text-xs text-[#475467]">
          <span className="tabular-nums">
            <strong className="font-medium text-[#101828]">
              {formatInteger(kpis.totalErrors)}
            </strong>{" "}
            errors across{" "}
            <strong className="font-medium text-[#101828]">
              {formatCompactNumber(kpis.totalRequests)}
            </strong>{" "}
            req
          </span>
          {activeService === "all" && worstErrService ? (
            <span className="text-[#667085] tabular-nums">
              Highest:{" "}
              <strong className="font-medium text-[#101828]">
                {worstErrService.service}
              </strong>{" "}
              ({formatPercent(worstErrService.errorRate)})
            </span>
          ) : (
            <span className="text-[#667085] tabular-nums">
              Recent: {formatPercent(kpis.recentErrorRate)}
            </span>
          )}
        </div>
      </article>

      {/* 2. Latency / Avg P95 */}
      <article className="rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium uppercase tracking-wider text-[#667085]">
            Latency · Avg P95
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-50 text-slate-600 ring-1 ring-slate-200/70">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </div>

        <div className="mt-3 flex items-baseline gap-2.5">
          <span className="font-mono text-3xl font-semibold tracking-tight text-[#101828] tabular-nums">
            {formatLatency(kpis.avgP95Ms)}
          </span>
          <DeltaPill
            deltaPct={kpis.p95DeltaPct}
            higherIsWorse
            label="recent vs base"
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#F2F4F7] pt-3 text-xs text-[#475467]">
          <span className="tabular-nums">
            <strong className="font-medium text-[#101828]">
              {kpis.p95SampleCount}
            </strong>
            /{kpis.expectedSlotCount} valid readings
            {missingP95Count > 0 ? ` (${missingP95Count} gaps)` : ""}
          </span>
          {activeService === "all" && slowestService ? (
            <span className="text-[#667085] tabular-nums">
              Slowest:{" "}
              <strong className="font-medium text-[#101828]">
                {slowestService.service}
              </strong>{" "}
              ({formatLatency(slowestService.avgP95Ms)})
            </span>
          ) : (
            <span className="text-[#667085] tabular-nums">
              Recent: {formatLatency(kpis.recentP95Ms)}
            </span>
          )}
        </div>
      </article>

      {/* 3. Spend & Unit Cost */}
      <article className="rounded-xl border border-[#E4E7EC] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium uppercase tracking-wider text-[#667085]">
            Spend · Cost Efficiency
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-50 text-slate-600 ring-1 ring-slate-200/70">
            <DollarSign className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
        </div>

        <div className="mt-3 flex items-baseline gap-2.5">
          <span className="font-mono text-3xl font-semibold tracking-tight text-[#101828] tabular-nums">
            {formatCurrency(kpis.totalCostUsd)}
          </span>
          <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 tabular-nums">
            {formatCurrency(kpis.costPer1kReq)} / 1k req
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#F2F4F7] pt-3 text-xs text-[#475467]">
          <span className="tabular-nums">
            <strong className="font-medium text-[#101828]">
              {kpis.costValidCount}
            </strong>
            /{kpis.expectedSlotCount} valid billing days
            {excludedSpendCount > 0 ? " (anomalies excluded)" : ""}
          </span>
          {activeService === "all" && topSpendService ? (
            <span className="text-[#667085] tabular-nums">
              Top:{" "}
              <strong className="font-medium text-[#101828]">
                {topSpendService.service}
              </strong>{" "}
              ({formatCurrency(topSpendService.totalCostUsd)})
            </span>
          ) : (
            <span className="text-[#667085] tabular-nums">
              {kpis.healthyServicesCount}/{servicesSummary.length || 1} healthy
            </span>
          )}
        </div>
      </article>
    </section>
  );
}

"use client";

import { AlertCircle, ArrowRight, Eye, ShieldCheck } from "lucide-react";
import type { OperationalInsight } from "@/lib/types";

interface InsightTriageStripProps {
  insights: OperationalInsight[];
  activeService: string;
  onSelectService: (service: string) => void;
  onOpenHygiene: () => void;
}

const SEVERITY_STYLES = {
  critical: {
    container: "border-red-200 bg-red-50/70",
    badge: "bg-red-100 text-red-800 border-red-200",
    iconColor: "text-red-600",
    label: "Action Needed",
  },
  watch: {
    container: "border-amber-200 bg-amber-50/60",
    badge: "bg-amber-100 text-amber-800 border-amber-200",
    iconColor: "text-amber-600",
    label: "Watch",
  },
  info: {
    container: "border-[#E4E7EC] bg-white",
    badge: "bg-slate-100 text-slate-700 border-slate-200",
    iconColor: "text-slate-600",
    label: "Note",
  },
} as const;

export function InsightTriageStrip({
  insights,
  activeService,
  onSelectService,
  onOpenHygiene,
}: InsightTriageStripProps) {
  if (insights.length === 0) return null;

  return (
    <section aria-label="Automated morning triage insights" className="space-y-2.5">
      <div className="flex items-center justify-between">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#475467]">
          Morning Triage · Automated Signals
        </h2>
        <span className="text-xs text-[#667085]">
          Compares recent 7 days vs prior baseline
        </span>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        {insights.map((insight) => {
          const style = SEVERITY_STYLES[insight.severity];
          const isHygiene = insight.id === "data-hygiene-summary";

          return (
            <article
              key={insight.id}
              className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${style.container}`}
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {insight.severity === "critical" ? (
                      <AlertCircle className={`h-4 w-4 shrink-0 ${style.iconColor}`} aria-hidden="true" />
                    ) : insight.severity === "watch" ? (
                      <Eye className={`h-4 w-4 shrink-0 ${style.iconColor}`} aria-hidden="true" />
                    ) : (
                      <ShieldCheck className={`h-4 w-4 shrink-0 ${style.iconColor}`} aria-hidden="true" />
                    )}
                    <span
                      className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${style.badge}`}
                    >
                      {style.label}
                    </span>
                    <h3 className="text-sm font-semibold text-[#101828]">
                      {insight.title}
                    </h3>
                  </div>

                  <span className="font-mono text-[11px] font-medium text-[#344054] tabular-nums">
                    {insight.metricBadge}
                  </span>
                </div>

                <p className="mt-2 text-xs leading-relaxed text-[#475467]">
                  {insight.summary}{" "}
                  <span className="font-medium text-[#344054]">
                    Next: {insight.recommendation}
                  </span>
                </p>
              </div>

              {(insight.service || isHygiene) && (
                <div className="mt-3 flex items-center justify-end">
                  {insight.service && activeService !== insight.service ? (
                    <button
                      type="button"
                      onClick={() => onSelectService(insight.service!)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#101828] px-2.5 py-1 text-xs font-medium text-white transition hover:bg-[#1D2939] cursor-pointer"
                    >
                      Focus {insight.service}
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  ) : insight.service && activeService === insight.service ? (
                    <button
                      type="button"
                      onClick={() => onSelectService("all")}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D0D5DD] bg-white px-2.5 py-1 text-xs font-medium text-[#344054] transition hover:bg-slate-50 cursor-pointer"
                    >
                      Back to all services
                    </button>
                  ) : isHygiene ? (
                    <button
                      type="button"
                      onClick={onOpenHygiene}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#D0D5DD] bg-white px-2.5 py-1 text-xs font-medium text-[#344054] transition hover:bg-slate-50 cursor-pointer"
                    >
                      Inspect audit log
                      <ArrowRight className="h-3 w-3" aria-hidden="true" />
                    </button>
                  ) : null}
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

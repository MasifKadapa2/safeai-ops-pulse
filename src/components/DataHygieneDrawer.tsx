"use client";

import { useEffect } from "react";
import { ShieldAlert, X } from "lucide-react";
import type { DataQualityEvent } from "@/lib/types";

interface DataHygieneDrawerProps {
  open: boolean;
  onClose: () => void;
  events: DataQualityEvent[];
}

const ISSUE_LABELS: Record<DataQualityEvent["issue_type"], string> = {
  exact_duplicate: "Exact Duplicate",
  service_collision: "Service Collision",
  negative_cost: "Negative Cost",
  missing_p95: "Null P95 Latency",
  missing_day: "Missing Service-Day",
  invalid_record: "Malformed Record",
};

const SEVERITY_BADGE: Record<DataQualityEvent["severity"], string> = {
  critical: "bg-red-50 text-red-700 ring-1 ring-red-200",
  warning: "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
  info: "bg-slate-100 text-slate-700 ring-1 ring-slate-200",
};

export function DataHygieneDrawer({ open, onClose, events }: DataHygieneDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="hygiene-drawer-title"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-xl flex-col border-l border-[#E4E7EC] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-[#E4E7EC] px-6 py-4">
          <div>
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-amber-600" aria-hidden="true" />
              <h2 id="hygiene-drawer-title" className="text-base font-semibold text-[#101828]">
                Data Hygiene & Ingestion Audit Log
              </h2>
            </div>
            <p className="mt-1 text-xs text-[#667085]">
              Every rough edge discovered in <code className="font-mono">service-usage.json</code> is logged explicitly rather than hidden.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close audit drawer"
            className="rounded-lg p-1.5 text-[#667085] transition hover:bg-slate-100 hover:text-[#101828] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-6">
          {events.map((evt, idx) => (
            <article
              key={`${evt.date}-${evt.issue_type}-${idx}`}
              className="rounded-xl border border-[#E4E7EC] bg-[#F9FAFB] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${SEVERITY_BADGE[evt.severity]}`}
                  >
                    {ISSUE_LABELS[evt.issue_type]}
                  </span>
                  <span className="font-mono text-xs font-semibold text-[#101828]">
                    {evt.raw_service}
                  </span>
                </div>
                <span className="font-mono text-xs text-[#667085] tabular-nums">
                  {evt.date}
                </span>
              </div>

              <div className="mt-2 text-xs font-medium text-[#101828]">
                Action: {evt.action_taken}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#475467]">
                {evt.details}
              </p>

              <pre className="mt-2.5 overflow-x-auto rounded-lg border border-[#E4E7EC] bg-white p-2.5 font-mono text-[11px] text-[#344054]">
                {evt.raw_payload}
              </pre>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
}

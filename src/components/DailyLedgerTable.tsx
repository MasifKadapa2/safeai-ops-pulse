"use client";

import { useState } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
import {
  formatCurrency,
  formatInteger,
  formatLatency,
  formatPercent,
} from "@/lib/format";
import type { UsageRecordRow } from "@/lib/types";

interface DailyLedgerTableProps {
  records: UsageRecordRow[];
}

export function DailyLedgerTable({ records }: DailyLedgerTableProps) {
  const [expanded, setExpanded] = useState(false);

  // Show newest dates first for morning triage
  const ordered = [...records].reverse();
  const visibleRows = expanded ? ordered : ordered.slice(0, 16);

  return (
    <section
      aria-label="Daily telemetry records"
      className="overflow-hidden rounded-xl border border-[#E4E7EC] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E4E7EC] px-5 py-3.5">
        <div>
          <h2 className="text-sm font-semibold text-[#101828]">
            Daily Telemetry Ledger
          </h2>
          <p className="text-xs text-[#667085]">
            Normalized SQLite records (latest first) with preserved anomaly flags.
          </p>
        </div>

        <span className="font-mono text-xs text-[#667085] tabular-nums">
          Showing {visibleRows.length} of {ordered.length} rows
        </span>
      </div>

      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-[#F2F4F7] text-xs">
          <thead className="bg-[#F9FAFB]">
            <tr>
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
                Date
              </th>
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
                Service
              </th>
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
                Region
              </th>
              <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
                Requests
              </th>
              <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
                Errors
              </th>
              <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
                Err %
              </th>
              <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
                P95
              </th>
              <th className="px-4 py-2.5 text-right text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
                Cost
              </th>
              <th className="px-4 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
                Notes
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-[#F2F4F7]">
            {visibleRows.map((row) => (
              <tr key={`${row.date}-${row.service}`} className="hover:bg-[#F9FAFB]">
                <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[#344054] tabular-nums">
                  {row.date}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 font-mono font-medium text-[#101828]">
                  {row.service}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[#667085]">
                  {row.region}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-[#101828] tabular-nums">
                  {formatInteger(row.requests)}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-[#101828] tabular-nums">
                  {formatInteger(row.errors)}
                </td>
                <td
                  className={`whitespace-nowrap px-4 py-2.5 text-right font-mono font-medium tabular-nums ${
                    row.errorRate >= 2
                      ? "text-red-600"
                      : row.errorRate >= 0.9
                        ? "text-amber-700"
                        : "text-[#344054]"
                  }`}
                >
                  {formatPercent(row.errorRate)}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-[#101828] tabular-nums">
                  {row.p95_ms === null ? (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                      null
                    </span>
                  ) : (
                    formatLatency(row.p95_ms)
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5 text-right font-mono text-[#101828] tabular-nums">
                  {row.cost_usd === null ? (
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] text-amber-800 ring-1 ring-amber-200">
                      excluded
                    </span>
                  ) : (
                    formatCurrency(row.cost_usd)
                  )}
                </td>
                <td className="whitespace-nowrap px-4 py-2.5">
                  {row.p95_ms === null && (
                    <span className="mr-1 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-700">
                      missing p95
                    </span>
                  )}
                  {row.cost_usd === null && row.raw_cost_usd !== null && (
                    <span className="rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[11px] text-amber-800">
                      raw {row.raw_cost_usd.toFixed(2)}
                    </span>
                  )}
                  {row.p95_ms !== null && row.cost_usd !== null && (
                    <span className="text-[#98A2B3]">—</span>
                  )}
                </td>
              </tr>
            ))}

            {visibleRows.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-sm text-[#667085]">
                  No rows match your filter criteria.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {ordered.length > 16 && (
        <div className="flex justify-center border-t border-[#F2F4F7] bg-[#F9FAFB] py-2.5">
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] transition hover:bg-slate-50 cursor-pointer"
          >
            {expanded ? (
              <>
                Show fewer rows
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              </>
            ) : (
              <>
                Show all {ordered.length} rows
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </>
            )}
          </button>
        </div>
      )}
    </section>
  );
}

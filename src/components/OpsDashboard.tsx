"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Download,
  RotateCcw,
  Search,
  ShieldAlert,
} from "lucide-react";
import { DailyLedgerTable } from "@/components/DailyLedgerTable";
import { DataHygieneDrawer } from "@/components/DataHygieneDrawer";
import { InsightTriageStrip } from "@/components/InsightTriageStrip";
import { KpiStrip } from "@/components/KpiStrip";
import { ServiceHealthTable } from "@/components/ServiceHealthTable";
import { UsageTrendChart } from "@/components/UsageTrendChart";
import { formatShortDate } from "@/lib/format";
import type { OverviewResponse } from "@/lib/types";

interface OpsDashboardProps {
  initialData: OverviewResponse;
}

function shiftIsoDate(isoDate: string, deltaDays: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function escapeCsvCell(value: string | number | null): string {
  if (value === null) return "";
  const str = String(value);
  if (/[",\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function OpsDashboard({ initialData }: OpsDashboardProps) {
  const { minDate, maxDate, allServices } = initialData.meta;

  const [data, setData] = useState<OverviewResponse>(initialData);
  const [service, setService] = useState<string>(initialData.meta.filters.service);
  const [startDate, setStartDate] = useState<string>(initialData.meta.filters.startDate);
  const [endDate, setEndDate] = useState<string>(initialData.meta.filters.endDate);
  const [search, setSearch] = useState<string>(initialData.meta.filters.search);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState<boolean>(false);

  const isFirstRender = useRef(true);

  const statusByService = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of initialData.servicesSummary) {
      map.set(s.service, s.status);
    }
    return map;
  }, [initialData.servicesSummary]);

  const fetchOverview = useCallback(
    async (
      nextService: string,
      nextStart: string,
      nextEnd: string,
      nextSearch: string,
      signal?: AbortSignal
    ) => {
      setIsLoading(true);
      setErrorMsg(null);
      try {
        const params = new URLSearchParams();
        if (nextService !== "all") params.set("service", nextService);
        params.set("startDate", nextStart);
        params.set("endDate", nextEnd);
        if (nextSearch.trim()) params.set("search", nextSearch.trim());

        const res = await fetch(`/api/overview?${params.toString()}`, { signal });
        if (!res.ok) {
          throw new Error(`API returned ${res.status}`);
        }
        const json = (await res.json()) as OverviewResponse;
        setData(json);
      } catch (err) {
        if ((err as Error).name === "AbortError") return;
        setErrorMsg("Unable to refresh telemetry right now.");
      } finally {
        setIsLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      const urlParams = new URLSearchParams();
      if (service !== "all") urlParams.set("service", service);
      if (startDate !== minDate) urlParams.set("startDate", startDate);
      if (endDate !== maxDate) urlParams.set("endDate", endDate);
      if (search.trim()) urlParams.set("search", search.trim());
      const nextUrl = urlParams.toString() ? `?${urlParams.toString()}` : window.location.pathname;
      window.history.replaceState(null, "", nextUrl);

      void fetchOverview(service, startDate, endDate, search, controller.signal);
    }, 120);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [service, startDate, endDate, search, minDate, maxDate, fetchOverview]);

  const hasActiveFilters =
    service !== "all" ||
    startDate !== minDate ||
    endDate !== maxDate ||
    search.trim().length > 0;

  const resetFilters = () => {
    setService("all");
    setStartDate(minDate);
    setEndDate(maxDate);
    setSearch("");
  };

  const applyPreset = (days: number | "all") => {
    if (days === "all") {
      setStartDate(minDate);
      setEndDate(maxDate);
      return;
    }
    const candidateStart = shiftIsoDate(maxDate, -(days - 1));
    setStartDate(candidateStart < minDate ? minDate : candidateStart);
    setEndDate(maxDate);
  };

  const exportCsv = () => {
    const header = [
      "date",
      "service",
      "region",
      "requests",
      "errors",
      "error_rate_pct",
      "p95_ms",
      "cost_usd",
    ];
    const lines = [
      header.join(","),
      ...data.records.map((r) =>
        [
          r.date,
          r.service,
          r.region,
          r.requests,
          r.errors,
          r.errorRate.toFixed(4),
          r.p95_ms,
          r.cost_usd,
        ]
          .map(escapeCsvCell)
          .join(",")
      ),
    ];

    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `service-usage-${service}-${startDate}-to-${endDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const last7Start = shiftIsoDate(maxDate, -6);
  const last14Start = shiftIsoDate(maxDate, -13);

  return (
    <div className="min-h-screen bg-[#F7F8FA] pb-16">
      {/* Top Bar */}
      <header className="border-b border-[#E4E7EC] bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#101828] text-white shadow-xs">
              <Activity className="h-4.5 w-4.5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold tracking-tight text-[#101828]">
                  Ops Pulse
                </h1>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-medium text-[#475467]">
                  {formatShortDate(minDate)} – {formatShortDate(maxDate)}
                </span>
              </div>
              <p className="text-xs text-[#667085]">
                Morning operations triage · {allServices.length} services · SQLite-backed
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isLoading && (
              <span className="font-mono text-xs text-[#667085]">Updating…</span>
            )}

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 transition hover:bg-amber-100 cursor-pointer"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
              Data Hygiene
              <span className="rounded-full bg-amber-200/70 px-1.5 py-0.2 font-mono text-[11px] font-semibold tabular-nums">
                {data.dataQuality.totalEvents}
              </span>
            </button>

            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D0D5DD] bg-white px-3 py-1.5 text-xs font-medium text-[#344054] transition hover:bg-slate-50 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Export CSV
            </button>
          </div>
        </div>
      </header>

      {/* Filter Bar */}
      <div className="sticky top-0 z-30 border-b border-[#E4E7EC] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto max-w-7xl space-y-3 px-4 py-3 sm:px-6 lg:px-8">
          {/* Service Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-[#667085]">
              Service:
            </span>
            <button
              type="button"
              onClick={() => setService("all")}
              className={`rounded-lg px-2.5 py-1 text-xs font-medium transition cursor-pointer ${
                service === "all"
                  ? "bg-[#101828] text-white"
                  : "bg-[#F2F4F7] text-[#344054] hover:bg-slate-200"
              }`}
            >
              All ({allServices.length})
            </button>

            {allServices.map((svc) => {
              const active = service === svc.name;
              const status = statusByService.get(svc.name);
              return (
                <button
                  key={svc.name}
                  type="button"
                  onClick={() => setService(active ? "all" : svc.name)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-mono text-xs transition cursor-pointer ${
                    active
                      ? "bg-[#101828] text-white"
                      : "bg-[#F2F4F7] text-[#344054] hover:bg-slate-200"
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      status === "degrading"
                        ? "bg-red-500"
                        : status === "elevated"
                          ? "bg-amber-500"
                          : "bg-emerald-500"
                    }`}
                    aria-hidden="true"
                  />
                  {svc.name}
                </button>
              );
            })}
          </div>

          {/* Date Range + Search */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-[#E4E7EC] bg-[#F7F8FA] p-0.5">
                <button
                  type="button"
                  onClick={() => applyPreset("all")}
                  className={`rounded-md px-2 py-1 text-xs font-medium transition cursor-pointer ${
                    startDate === minDate && endDate === maxDate
                      ? "bg-white text-[#101828] shadow-xs"
                      : "text-[#475467] hover:text-[#101828]"
                  }`}
                >
                  30d
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset(14)}
                  className={`rounded-md px-2 py-1 text-xs font-medium transition cursor-pointer ${
                    startDate === last14Start && endDate === maxDate
                      ? "bg-white text-[#101828] shadow-xs"
                      : "text-[#475467] hover:text-[#101828]"
                  }`}
                >
                  14d
                </button>
                <button
                  type="button"
                  onClick={() => applyPreset(7)}
                  className={`rounded-md px-2 py-1 text-xs font-medium transition cursor-pointer ${
                    startDate === last7Start && endDate === maxDate
                      ? "bg-white text-[#101828] shadow-xs"
                      : "text-[#475467] hover:text-[#101828]"
                  }`}
                >
                  7d
                </button>
              </div>

              <div className="flex items-center gap-1.5 text-xs text-[#475467]">
                <label htmlFor="filter-start-date" className="sr-only">
                  Start date
                </label>
                <input
                  id="filter-start-date"
                  type="date"
                  min={minDate}
                  max={endDate}
                  value={startDate}
                  onChange={(e) => {
                    if (e.target.value) setStartDate(e.target.value);
                  }}
                  className="rounded-lg border border-[#D0D5DD] bg-white px-2.5 py-1 font-mono text-xs text-[#101828]"
                />
                <span className="text-[#98A2B3]">to</span>
                <label htmlFor="filter-end-date" className="sr-only">
                  End date
                </label>
                <input
                  id="filter-end-date"
                  type="date"
                  min={startDate}
                  max={maxDate}
                  value={endDate}
                  onChange={(e) => {
                    if (e.target.value) setEndDate(e.target.value);
                  }}
                  className="rounded-lg border border-[#D0D5DD] bg-white px-2.5 py-1 font-mono text-xs text-[#101828]"
                />
              </div>
            </div>

            <div className="flex flex-1 items-center justify-end gap-2 sm:max-w-sm">
              <div className="relative w-full">
                <Search
                  className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#667085]"
                  aria-hidden="true"
                />
                <label htmlFor="filter-search" className="sr-only">
                  Search service, region, date, or status
                </label>
                <input
                  id="filter-search"
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search service, region, status (e.g. degrading)..."
                  className="w-full rounded-lg border border-[#D0D5DD] bg-white py-1.5 pr-3 pl-8 text-xs text-[#101828] placeholder:text-[#98A2B3] focus:border-[#101828] focus:outline-none"
                />
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#D0D5DD] bg-white px-2.5 py-1.5 text-xs font-medium text-[#344054] transition hover:bg-slate-50 cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                  Reset
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="mx-auto max-w-7xl space-y-6 px-4 pt-6 sm:px-6 lg:px-8">
        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800"
          >
            {errorMsg}
          </div>
        )}

        <InsightTriageStrip
          insights={data.insights}
          activeService={service}
          onSelectService={setService}
          onOpenHygiene={() => setDrawerOpen(true)}
        />

        <KpiStrip
          kpis={data.kpis}
          servicesSummary={data.servicesSummary}
          activeService={service}
        />

        <UsageTrendChart
          dailySeries={data.dailySeries}
          activeService={service}
        />

        <ServiceHealthTable
          services={data.servicesSummary}
          activeService={service}
          onSelectService={setService}
        />

        <DailyLedgerTable records={data.records} />
      </main>

      <DataHygieneDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        events={data.dataQuality.allEvents}
      />
    </div>
  );
}

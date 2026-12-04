import type { DatabaseSync } from "node:sqlite";
import {
  classifyServiceHealth,
  computeWindowComparison,
  detectOperationalInsights,
} from "@/lib/analytics/insights";
import type {
  DailyPoint,
  DataQualityEvent,
  KpiSummary,
  OverviewFilters,
  OverviewResponse,
  ServiceSummary,
  UsageRecordRow,
} from "@/lib/types";

interface DbBoundsRow {
  min_date: string | null;
  max_date: string | null;
}

interface DbServiceRow {
  name: string;
  region: string;
}

interface DbIngestionRow {
  dataset_hash: string;
  ingested_at: string;
}

interface DbUsageRow {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number | null;
  raw_cost_usd: number | null;
  has_anomaly: number;
}

function enumerateDates(startDate: string, endDate: string): string[] {
  const dates: string[] = [];
  const cursor = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(cursor.getTime()) || Number.isNaN(end.getTime()) || cursor > end) {
    return dates;
  }
  while (cursor <= end) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function clampDate(value: string | undefined, fallback: string, minDate: string, maxDate: string): string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return fallback;
  if (value < minDate) return minDate;
  if (value > maxDate) return maxDate;
  return value;
}

export function queryOverview(
  db: DatabaseSync,
  rawFilters: Partial<OverviewFilters> = {}
): OverviewResponse {
  const bounds = db
    .prepare("SELECT MIN(date) AS min_date, MAX(date) AS max_date FROM service_daily_usage")
    .get() as unknown as DbBoundsRow | undefined;

  const minDate = bounds?.min_date ?? "2026-10-01";
  const maxDate = bounds?.max_date ?? "2026-10-30";

  const allServices = (
    db
      .prepare("SELECT name, region FROM services ORDER BY name ASC")
      .all() as unknown as DbServiceRow[]
  ).map((s) => ({ name: s.name, region: s.region }));

  const latestRun = db
    .prepare("SELECT dataset_hash, ingested_at FROM ingestion_runs ORDER BY id DESC LIMIT 1")
    .get() as unknown as DbIngestionRow | undefined;

  const requestedService = (rawFilters.service ?? "all").trim().toLowerCase();
  const validServiceNames = new Set(allServices.map((s) => s.name));
  const serviceFilter =
    requestedService !== "all" && validServiceNames.has(requestedService)
      ? requestedService
      : "all";

  let startDate = clampDate(rawFilters.startDate, minDate, minDate, maxDate);
  let endDate = clampDate(rawFilters.endDate, maxDate, minDate, maxDate);
  if (startDate > endDate) {
    [startDate, endDate] = [endDate, startDate];
  }

  const search = (rawFilters.search ?? "").trim();
  const searchLower = search.toLowerCase();

  // Pull usage rows within date range & optional service filter via parameterized SQL
  const whereClauses: string[] = ["date >= ? AND date <= ?"];
  const params: Array<string> = [startDate, endDate];

  if (serviceFilter !== "all") {
    whereClauses.push("service = ?");
    params.push(serviceFilter);
  }

  const rawRows = db
    .prepare(
      `SELECT date, service, region, requests, errors, p95_ms, cost_usd, raw_cost_usd, has_anomaly
       FROM service_daily_usage
       WHERE ${whereClauses.join(" AND ")}
       ORDER BY date ASC, service ASC`
    )
    .all(...params) as unknown as DbUsageRow[];

  const allQualityEvents = (
    db
      .prepare(
        `SELECT id, date, raw_service, normalized_service, issue_type, severity, action_taken, details, raw_payload
         FROM data_quality_events
         ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END, date ASC`
      )
      .all() as unknown as DataQualityEvent[]
  ).map((evt) => ({ ...evt }));

  const allWindowRecords: UsageRecordRow[] = rawRows.map((r) => ({
    date: r.date,
    service: r.service,
    region: r.region,
    requests: r.requests,
    errors: r.errors,
    errorRate: r.requests > 0 ? (r.errors / r.requests) * 100 : 0,
    p95_ms: r.p95_ms,
    cost_usd: r.cost_usd,
    raw_cost_usd: r.raw_cost_usd,
    has_anomaly: r.has_anomaly === 1,
  }));

  const dateSpine = enumerateDates(startDate, endDate);
  const expectedDays = Math.max(1, dateSpine.length);

  // Build service summaries first (before search filter on status) so status search works
  const targetServices =
    serviceFilter === "all"
      ? allServices
      : allServices.filter((s) => s.name === serviceFilter);

  const fullServiceSummaries: ServiceSummary[] = targetServices.map((svc) => {
    const svcRows = allWindowRecords.filter((r) => r.service === svc.name);
    const comp = computeWindowComparison(svcRows);

    const requests = svcRows.reduce((s, r) => s + r.requests, 0);
    const errors = svcRows.reduce((s, r) => s + r.errors, 0);
    const errorRate = requests > 0 ? (errors / requests) * 100 : 0;

    const p95Values = svcRows.map((r) => r.p95_ms).filter((v): v is number => v !== null);
    const avgP95Ms =
      p95Values.length > 0
        ? p95Values.reduce((s, v) => s + v, 0) / p95Values.length
        : null;
    const maxP95Ms = p95Values.length > 0 ? Math.max(...p95Values) : null;

    const validCosts = svcRows.map((r) => r.cost_usd).filter((v): v is number => v !== null);
    const totalCostUsd = validCosts.reduce((s, v) => s + v, 0);
    const costPer1kReq = requests > 0 ? (totalCostUsd / requests) * 1000 : 0;

    const status = classifyServiceHealth(comp, avgP95Ms, errorRate);

    return {
      service: svc.name,
      region: svc.region,
      daysReported: svcRows.length,
      expectedDays,
      p95ValidDays: p95Values.length,
      costValidDays: validCosts.length,
      requests,
      errors,
      errorRate,
      avgP95Ms,
      maxP95Ms,
      totalCostUsd,
      costPer1kReq,
      recentErrorRate: comp.recentErrorRate,
      baselineErrorRate: comp.baselineErrorRate,
      errorRateDeltaPct: comp.errorRateDeltaPct,
      recentP95Ms: comp.recentP95Ms,
      baselineP95Ms: comp.baselineP95Ms,
      p95DeltaPct: comp.p95DeltaPct,
      status,
      sparklineErrorRates: svcRows.map((r) => ({ date: r.date, value: r.errorRate })),
      sparklineP95: svcRows.map((r) => ({ date: r.date, value: r.p95_ms })),
    };
  });

  // Apply search filter across services & records (supports service, region, date, status, or "anomaly"/"gap")
  const matchedServiceSet = new Set<string>();
  if (!searchLower) {
    for (const s of fullServiceSummaries) matchedServiceSet.add(s.service);
  } else {
    for (const s of fullServiceSummaries) {
      const matchesMeta =
        s.service.includes(searchLower) ||
        s.region.includes(searchLower) ||
        s.status.includes(searchLower) ||
        (searchLower === "gap" && (s.daysReported < s.expectedDays || s.p95ValidDays < s.daysReported || s.costValidDays < s.daysReported));
      if (matchesMeta) {
        matchedServiceSet.add(s.service);
      }
    }
  }

  const records = !searchLower
    ? allWindowRecords
    : allWindowRecords.filter(
        (r) =>
          matchedServiceSet.has(r.service) ||
          r.date.includes(searchLower) ||
          (searchLower === "anomaly" && r.has_anomaly)
      );

  const visibleServices = new Set(records.map((r) => r.service));
  const servicesSummary = fullServiceSummaries.filter(
    (s) => matchedServiceSet.has(s.service) || visibleServices.has(s.service)
  );

  // Filter quality events to active date range + service/search context
  const activeServiceNames = new Set(
    servicesSummary.length > 0 ? servicesSummary.map((s) => s.service) : targetServices.map((s) => s.name)
  );
  const filteredQualityEvents = allQualityEvents.filter((evt) => {
    const inDate = evt.date === "unknown" || (evt.date >= startDate && evt.date <= endDate);
    if (!inDate) return false;
    if (serviceFilter !== "all" && evt.normalized_service !== serviceFilter) return false;
    if (searchLower) {
      const haystack = `${evt.normalized_service} ${evt.raw_service} ${evt.issue_type} ${evt.date} ${evt.details}`.toLowerCase();
      if (!haystack.includes(searchLower) && !activeServiceNames.has(evt.normalized_service)) {
        return false;
      }
    }
    return true;
  });

  // Build daily time series over the date spine
  const activeSvcCount = Math.max(1, servicesSummary.length || targetServices.length);
  const rowsByDate = new Map<string, UsageRecordRow[]>();
  for (const r of records) {
    const list = rowsByDate.get(r.date) ?? [];
    list.push(r);
    rowsByDate.set(r.date, list);
  }

  const qualityByDate = new Map<string, DataQualityEvent[]>();
  for (const evt of filteredQualityEvents) {
    const list = qualityByDate.get(evt.date) ?? [];
    list.push(evt);
    qualityByDate.set(evt.date, list);
  }

  const dailySeries: DailyPoint[] = dateSpine.map((date) => {
    const dayRows = rowsByDate.get(date) ?? [];
    const dayEvents = qualityByDate.get(date) ?? [];
    const requests = dayRows.reduce((s, r) => s + r.requests, 0);
    const errors = dayRows.reduce((s, r) => s + r.errors, 0);
    const errorRate = requests > 0 ? (errors / requests) * 100 : 0;

    const validP95 = dayRows.map((r) => r.p95_ms).filter((v): v is number => v !== null);
    const avgP95Ms =
      validP95.length > 0
        ? validP95.reduce((s, v) => s + v, 0) / validP95.length
        : null;

    const validCost = dayRows.map((r) => r.cost_usd).filter((v): v is number => v !== null);
    const costUsd =
      validCost.length > 0 ? validCost.reduce((s, v) => s + v, 0) : null;

    const missingServiceCount = dayRows.length < activeSvcCount;
    const hasGap = missingServiceCount || dayEvents.length > 0;
    const gapNotes = dayEvents.map((e) => `${e.normalized_service}: ${e.action_taken}`);

    return {
      date,
      requests,
      errors,
      errorRate,
      avgP95Ms,
      p95SampleCount: validP95.length,
      costUsd,
      costValidCount: validCost.length,
      serviceCount: dayRows.length,
      hasGap,
      gapNotes,
    };
  });

  // Compute KPI summary with recent vs baseline window comparison
  const fleetComp = computeWindowComparison(records);
  const totalRequests = records.reduce((s, r) => s + r.requests, 0);
  const totalErrors = records.reduce((s, r) => s + r.errors, 0);
  const errorRate = totalRequests > 0 ? (totalErrors / totalRequests) * 100 : 0;

  const p95Samples = records.map((r) => r.p95_ms).filter((v): v is number => v !== null);
  const avgP95Ms =
    p95Samples.length > 0
      ? p95Samples.reduce((s, v) => s + v, 0) / p95Samples.length
      : null;

  const validCosts = records.map((r) => r.cost_usd).filter((v): v is number => v !== null);
  const totalCostUsd = validCosts.reduce((s, v) => s + v, 0);
  const costPer1kReq = totalRequests > 0 ? (totalCostUsd / totalRequests) * 1000 : 0;

  const kpis: KpiSummary = {
    totalRequests,
    totalErrors,
    errorRate,
    recentErrorRate: fleetComp.recentErrorRate,
    baselineErrorRate: fleetComp.baselineErrorRate,
    errorRateDeltaPct: fleetComp.errorRateDeltaPct,
    avgP95Ms,
    recentP95Ms: fleetComp.recentP95Ms,
    baselineP95Ms: fleetComp.baselineP95Ms,
    p95DeltaPct: fleetComp.p95DeltaPct,
    p95SampleCount: p95Samples.length,
    totalCostUsd,
    costPer1kReq,
    costValidCount: validCosts.length,
    expectedSlotCount: expectedDays * activeSvcCount,
    degradingServicesCount: servicesSummary.filter((s) => s.status === "degrading").length,
    elevatedServicesCount: servicesSummary.filter((s) => s.status === "elevated").length,
    healthyServicesCount: servicesSummary.filter((s) => s.status === "healthy").length,
  };

  const insights = detectOperationalInsights({
    servicesSummary,
    records,
    qualityEvents: filteredQualityEvents,
  });

  return {
    meta: {
      minDate,
      maxDate,
      allServices,
      filters: {
        service: serviceFilter,
        startDate,
        endDate,
        search,
      },
      datasetHash: latestRun?.dataset_hash ?? "unknown",
      ingestedAt: latestRun?.ingested_at ?? new Date().toISOString(),
    },
    kpis,
    insights,
    servicesSummary,
    dailySeries,
    records,
    dataQuality: {
      totalEvents: allQualityEvents.length,
      filteredEvents: filteredQualityEvents,
      allEvents: allQualityEvents,
    },
  };
}

import type {
  DataQualityEvent,
  HealthStatus,
  OperationalInsight,
  ServiceSummary,
  UsageRecordRow,
} from "@/lib/types";
import { formatCurrency, formatLatency, formatPercent, formatShortDate } from "@/lib/format";

export interface WindowComparison {
  recentErrorRate: number;
  baselineErrorRate: number;
  errorRateDeltaPct: number | null;
  recentP95Ms: number | null;
  baselineP95Ms: number | null;
  p95DeltaPct: number | null;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

function pctChange(recent: number | null, baseline: number | null): number | null {
  if (recent === null || baseline === null || baseline === 0) return null;
  return ((recent - baseline) / baseline) * 100;
}

/**
 * Splits chronologically ordered rows into baseline vs recent windows.
 * Uses last 7 days vs earlier days when >= 14 days are present; otherwise splits in half.
 */
export function computeWindowComparison(
  rows: Array<{ date: string; requests: number; errors: number; p95_ms: number | null }>
): WindowComparison {
  if (rows.length === 0) {
    return {
      recentErrorRate: 0,
      baselineErrorRate: 0,
      errorRateDeltaPct: null,
      recentP95Ms: null,
      baselineP95Ms: null,
      p95DeltaPct: null,
    };
  }

  const distinctDates = [...new Set(rows.map((r) => r.date))].sort();
  if (distinctDates.length < 2) {
    const req = rows.reduce((s, r) => s + r.requests, 0);
    const err = rows.reduce((s, r) => s + r.errors, 0);
    const p95 = mean(rows.map((r) => r.p95_ms).filter((v): v is number => v !== null));
    const rate = req > 0 ? (err / req) * 100 : 0;
    return {
      recentErrorRate: rate,
      baselineErrorRate: rate,
      errorRateDeltaPct: null,
      recentP95Ms: p95,
      baselineP95Ms: p95,
      p95DeltaPct: null,
    };
  }

  const recentWindowSize =
    distinctDates.length >= 14 ? 7 : Math.max(1, Math.floor(distinctDates.length / 2));
  const splitDate = distinctDates[distinctDates.length - recentWindowSize]!;

  const baselineRows = rows.filter((r) => r.date < splitDate);
  const recentRows = rows.filter((r) => r.date >= splitDate);

  const baseReq = baselineRows.reduce((s, r) => s + r.requests, 0);
  const baseErr = baselineRows.reduce((s, r) => s + r.errors, 0);
  const recReq = recentRows.reduce((s, r) => s + r.requests, 0);
  const recErr = recentRows.reduce((s, r) => s + r.errors, 0);

  const baselineErrorRate = baseReq > 0 ? (baseErr / baseReq) * 100 : 0;
  const recentErrorRate = recReq > 0 ? (recErr / recReq) * 100 : 0;

  const baselineP95Ms = mean(
    baselineRows.map((r) => r.p95_ms).filter((v): v is number => v !== null)
  );
  const recentP95Ms = mean(
    recentRows.map((r) => r.p95_ms).filter((v): v is number => v !== null)
  );

  return {
    recentErrorRate,
    baselineErrorRate,
    errorRateDeltaPct: pctChange(recentErrorRate, baselineErrorRate),
    recentP95Ms,
    baselineP95Ms,
    p95DeltaPct: pctChange(recentP95Ms, baselineP95Ms),
  };
}

/**
 * Classifies a service's operational health from recent trend acceleration and absolute SLA risk.
 */
export function classifyServiceHealth(comp: WindowComparison, avgP95Ms: number | null, errorRate: number): HealthStatus {
  const errJump =
    comp.errorRateDeltaPct !== null &&
    comp.errorRateDeltaPct >= 50 &&
    comp.recentErrorRate - comp.baselineErrorRate >= 0.25;
  const p95Jump =
    comp.p95DeltaPct !== null &&
    comp.p95DeltaPct >= 50 &&
    comp.recentP95Ms !== null &&
    comp.baselineP95Ms !== null &&
    comp.recentP95Ms - comp.baselineP95Ms >= 100;

  if (errJump || p95Jump || comp.recentErrorRate >= 2.0) {
    return "degrading";
  }
  if ((avgP95Ms !== null && avgP95Ms >= 400) || errorRate >= 0.75) {
    return "elevated";
  }
  return "healthy";
}

/**
 * Generates automated, ranked operational triage findings for the morning check-in.
 */
export function detectOperationalInsights(params: {
  servicesSummary: ServiceSummary[];
  records: UsageRecordRow[];
  qualityEvents: DataQualityEvent[];
}): OperationalInsight[] {
  const { servicesSummary, records, qualityEvents } = params;
  const insights: OperationalInsight[] = [];

  // 1. Detect active degradation (recent 7d vs baseline)
  const degrading = servicesSummary
    .filter((s) => s.status === "degrading")
    .sort((a, b) => (b.errorRateDeltaPct ?? 0) - (a.errorRateDeltaPct ?? 0));

  for (const svc of degrading) {
    const svcRows = records
      .filter((r) => r.service === svc.service)
      .sort((a, b) => a.date.localeCompare(b.date));
    const latest = svcRows[svcRows.length - 1];
    const onset = svcRows.find(
      (r) =>
        r.errorRate > Math.max(svc.baselineErrorRate * 1.4, 0.9) ||
        (svc.baselineP95Ms !== null && r.p95_ms !== null && r.p95_ms > svc.baselineP95Ms * 1.35)
    );

    const onsetLabel = onset ? ` starting ${formatShortDate(onset.date)}` : "";
    const latestP95Text = latest?.p95_ms !== null && latest?.p95_ms !== undefined
      ? ` (peaked at ${formatLatency(latest.p95_ms)} on ${formatShortDate(latest.date)})`
      : "";

    insights.push({
      id: `degrading-${svc.service}`,
      severity: "critical",
      service: svc.service,
      title: `${svc.service} is actively degrading${onsetLabel}`,
      metricBadge: `${formatPercent(svc.baselineErrorRate)} → ${formatPercent(svc.recentErrorRate)} err · ${formatLatency(svc.baselineP95Ms)} → ${formatLatency(svc.recentP95Ms)} p95`,
      summary: `In ${svc.region}, ${svc.service} error rate rose ${svc.errorRateDeltaPct !== null ? `+${Math.round(svc.errorRateDeltaPct)}%` : "sharply"} and p95 latency climbed ${svc.p95DeltaPct !== null ? `+${Math.round(svc.p95DeltaPct)}%` : "sharply"} in the recent window${latestP95Text}.`,
      recommendation: `Inspect ${svc.service} deployments, upstream timeouts, or index/saturation changes in ${svc.region}${onset ? ` around ${formatShortDate(onset.date)}` : ""}.`,
    });
  }

  // 2. Detect sustained high-latency or unit-cost outlier services (excluding already-flagged degrading)
  const elevated = servicesSummary
    .filter((s) => s.status === "elevated")
    .sort((a, b) => (b.avgP95Ms ?? 0) - (a.avgP95Ms ?? 0));

  if (elevated.length > 0) {
    const topSlow = elevated[0]!;
    insights.push({
      id: `elevated-${topSlow.service}`,
      severity: "watch",
      service: topSlow.service,
      title: `${topSlow.service} runs at sustained high latency & unit cost`,
      metricBadge: `${formatLatency(topSlow.avgP95Ms)} avg p95 · ${formatCurrency(topSlow.costPer1kReq)} / 1k req`,
      summary: `${topSlow.service} (${topSlow.region}) averages ${formatLatency(topSlow.avgP95Ms)} p95 with a ${formatPercent(topSlow.errorRate)} error rate. Unit spend is ${formatCurrency(topSlow.costPer1kReq)} per 1k requests.`,
      recommendation: `Review query/worker sizing or caching for ${topSlow.service}; stable trend, not an active outage, but high per-request overhead.`,
    });
  }

  // 3. Highlight top spend concentration if multi-service view
  if (servicesSummary.length > 1) {
    const totalSpend = servicesSummary.reduce((s, x) => s + x.totalCostUsd, 0);
    const bySpend = [...servicesSummary].sort((a, b) => b.totalCostUsd - a.totalCostUsd);
    const topCost = bySpend[0];
    if (topCost && totalSpend > 0) {
      const share = (topCost.totalCostUsd / totalSpend) * 100;
      if (share >= 20) {
        insights.push({
          id: `spend-${topCost.service}`,
          severity: "info",
          service: topCost.service,
          title: `${topCost.service} drives ${share.toFixed(0)}% of fleet spend`,
          metricBadge: `${formatCurrency(topCost.totalCostUsd)} (${formatCurrency(topCost.costPer1kReq)} / 1k req)`,
          summary: `${topCost.service} is the largest cost contributor at ${formatCurrency(topCost.totalCostUsd)}, while maintaining ${formatPercent(topCost.errorRate)} errors and ${formatLatency(topCost.avgP95Ms)} p95.`,
          recommendation: `Unit cost is healthy (${formatCurrency(topCost.costPer1kReq)}/1k req); spend tracks volume rather than inefficiency.`,
        });
      }
    }
  }

  // 4. Surface data hygiene issues handled in the current view
  if (qualityEvents.length > 0) {
    const collisions = qualityEvents.filter((e) => e.issue_type === "service_collision").length;
    const dupes = qualityEvents.filter((e) => e.issue_type === "exact_duplicate").length;
    const negCosts = qualityEvents.filter((e) => e.issue_type === "negative_cost").length;
    const missingP95 = qualityEvents.filter((e) => e.issue_type === "missing_p95").length;
    const missingDays = qualityEvents.filter((e) => e.issue_type === "missing_day").length;

    const parts: string[] = [];
    if (dupes > 0) parts.push(`${dupes} duplicate`);
    if (collisions > 0) parts.push(`${collisions} mislabelled collision`);
    if (negCosts > 0) parts.push(`${negCosts} negative cost`);
    if (missingP95 > 0) parts.push(`${missingP95} null p95`);
    if (missingDays > 0) parts.push(`${missingDays} missing day`);

    insights.push({
      id: "data-hygiene-summary",
      severity: "info",
      service: null,
      title: `${qualityEvents.length} telemetry rough ${qualityEvents.length === 1 ? "edge" : "edges"} sanitized in view`,
      metricBadge: parts.join(" · "),
      summary: `Corrupt/duplicate values were quarantined or excluded from denominators instead of zero-filled or double-counted.`,
      recommendation: `Open the Data Hygiene audit log to inspect raw payloads and exact handling rules.`,
    });
  }

  return insights;
}

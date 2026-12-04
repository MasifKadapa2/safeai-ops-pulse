export type Severity = "critical" | "watch" | "info";

export type QualityIssueType =
  | "exact_duplicate"
  | "service_collision"
  | "negative_cost"
  | "missing_p95"
  | "missing_day"
  | "invalid_record";

export interface RawUsageRecord {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number | null;
}

export interface NormalizedUsageRecord {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number | null;
  raw_cost_usd: number | null;
  has_anomaly: boolean;
}

export interface DataQualityEvent {
  id?: number;
  date: string;
  raw_service: string;
  normalized_service: string;
  issue_type: QualityIssueType;
  severity: "critical" | "warning" | "info";
  action_taken: string;
  details: string;
  raw_payload: string;
}

export interface NormalizationResult {
  records: NormalizedUsageRecord[];
  services: Array<{ name: string; region: string }>;
  qualityEvents: DataQualityEvent[];
  stats: {
    rawCount: number;
    acceptedCount: number;
    quarantinedCount: number;
    repairedCount: number;
    missingDaysCount: number;
  };
}

export interface OverviewFilters {
  service: string; // "all" or service name
  startDate: string;
  endDate: string;
  search: string;
}

export interface DailyPoint {
  date: string;
  requests: number;
  errors: number;
  errorRate: number; // percentage 0..100
  avgP95Ms: number | null;
  p95SampleCount: number;
  costUsd: number | null;
  costValidCount: number;
  serviceCount: number;
  hasGap: boolean;
  gapNotes: string[];
}

export type HealthStatus = "degrading" | "elevated" | "healthy";

export interface ServiceSummary {
  service: string;
  region: string;
  daysReported: number;
  expectedDays: number;
  p95ValidDays: number;
  costValidDays: number;
  requests: number;
  errors: number;
  errorRate: number;
  avgP95Ms: number | null;
  maxP95Ms: number | null;
  totalCostUsd: number;
  costPer1kReq: number;
  recentErrorRate: number;
  baselineErrorRate: number;
  errorRateDeltaPct: number | null;
  recentP95Ms: number | null;
  baselineP95Ms: number | null;
  p95DeltaPct: number | null;
  status: HealthStatus;
  sparklineErrorRates: Array<{ date: string; value: number }>;
  sparklineP95: Array<{ date: string; value: number | null }>;
}

export interface OperationalInsight {
  id: string;
  severity: Severity;
  title: string;
  summary: string;
  recommendation: string;
  service: string | null;
  metricBadge: string;
}

export interface KpiSummary {
  totalRequests: number;
  totalErrors: number;
  errorRate: number;
  recentErrorRate: number;
  baselineErrorRate: number;
  errorRateDeltaPct: number | null;
  avgP95Ms: number | null;
  recentP95Ms: number | null;
  baselineP95Ms: number | null;
  p95DeltaPct: number | null;
  p95SampleCount: number;
  totalCostUsd: number;
  costPer1kReq: number;
  costValidCount: number;
  expectedSlotCount: number;
  degradingServicesCount: number;
  elevatedServicesCount: number;
  healthyServicesCount: number;
}

export interface UsageRecordRow {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  errorRate: number;
  p95_ms: number | null;
  cost_usd: number | null;
  raw_cost_usd: number | null;
  has_anomaly: boolean;
}

export interface OverviewResponse {
  meta: {
    minDate: string;
    maxDate: string;
    allServices: Array<{ name: string; region: string }>;
    filters: OverviewFilters;
    datasetHash: string;
    ingestedAt: string;
  };
  kpis: KpiSummary;
  insights: OperationalInsight[];
  servicesSummary: ServiceSummary[];
  dailySeries: DailyPoint[];
  records: UsageRecordRow[];
  dataQuality: {
    totalEvents: number;
    filteredEvents: DataQualityEvent[];
    allEvents: DataQualityEvent[];
  };
}

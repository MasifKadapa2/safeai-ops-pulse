import type {
  DataQualityEvent,
  NormalizationResult,
  NormalizedUsageRecord,
  RawUsageRecord,
} from "@/lib/types";

interface ParsedCandidate {
  index: number;
  raw: RawUsageRecord;
  rawService: string;
  normalizedService: string;
  date: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number | null;
  raw_cost_usd: number | null;
  has_anomaly: boolean;
}

interface ServiceBaseline {
  medianRequests: number;
  medianP95: number | null;
  medianCostPer1k: number | null;
  datesPresent: Set<string>;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid] ?? null;
  }
  const left = sorted[mid - 1];
  const right = sorted[mid];
  return left !== undefined && right !== undefined ? (left + right) / 2 : null;
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  return null;
}

function enumerateIsoDates(minDate: string, maxDate: string): string[] {
  const result: string[] = [];
  const start = new Date(`${minDate}T00:00:00Z`);
  const end = new Date(`${maxDate}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) {
    return result;
  }
  const cursor = new Date(start);
  while (cursor <= end) {
    result.push(cursor.toISOString().slice(0, 10));
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return result;
}

/**
 * Computes baseline telemetry profiles from unambiguous records per service.
 * Used to identify which row belongs to a service when a (date, service) collision occurs.
 */
function buildServiceBaselines(
  candidates: ParsedCandidate[],
  collidingKeys: Set<string>
): Map<string, ServiceBaseline> {
  const grouped = new Map<string, ParsedCandidate[]>();
  for (const c of candidates) {
    const key = `${c.date}::${c.normalizedService}`;
    if (collidingKeys.has(key)) continue;
    const list = grouped.get(c.normalizedService) ?? [];
    list.push(c);
    grouped.set(c.normalizedService, list);
  }

  const baselines = new Map<string, ServiceBaseline>();
  for (const [service, rows] of grouped) {
    const requests = rows.map((r) => r.requests);
    const p95s = rows.map((r) => r.p95_ms).filter((v): v is number => v !== null);
    const unitCosts = rows
      .filter((r) => r.cost_usd !== null && r.requests > 0)
      .map((r) => (r.cost_usd as number) / (r.requests / 1000));

    baselines.set(service, {
      medianRequests: median(requests) ?? 0,
      medianP95: median(p95s),
      medianCostPer1k: median(unitCosts),
      datesPresent: new Set(rows.map((r) => r.date)),
    });
  }
  return baselines;
}

/**
 * Scores how far a candidate record deviates from a service's baseline profile.
 * Lower distance indicates a closer telemetry match.
 */
function distanceFromBaseline(candidate: ParsedCandidate, baseline: ServiceBaseline): number {
  let score = 0;
  if (baseline.medianRequests > 0) {
    score += Math.abs(candidate.requests - baseline.medianRequests) / baseline.medianRequests;
  }
  if (baseline.medianP95 !== null && candidate.p95_ms !== null && baseline.medianP95 > 0) {
    score += Math.abs(candidate.p95_ms - baseline.medianP95) / baseline.medianP95;
  }
  if (
    baseline.medianCostPer1k !== null &&
    candidate.cost_usd !== null &&
    candidate.requests > 0 &&
    baseline.medianCostPer1k > 0
  ) {
    const unitCost = candidate.cost_usd / (candidate.requests / 1000);
    score += Math.abs(unitCost - baseline.medianCostPer1k) / baseline.medianCostPer1k;
  }
  // Small penalty when raw casing didn't match canonical lowercase service naming
  if (candidate.rawService !== candidate.normalizedService) {
    score += 0.25;
  }
  return score;
}

function isExactDuplicate(a: ParsedCandidate, b: ParsedCandidate): boolean {
  return (
    a.date === b.date &&
    a.normalizedService === b.normalizedService &&
    a.region === b.region &&
    a.requests === b.requests &&
    a.errors === b.errors &&
    a.p95_ms === b.p95_ms &&
    a.raw_cost_usd === b.raw_cost_usd
  );
}

/**
 * Cleans, deduplicates, and audits raw service usage telemetry.
 *
 * Rough edges handled transparently without silent distortion:
 * 1. Exact duplicate rows on (date, service) are deduplicated.
 * 2. Non-identical (date, service) collisions (e.g. mislabelled casing variants)
 *    keep the baseline-matching row and quarantine the colliding row with attribution hints.
 * 3. Negative cost_usd entries are converted to NULL (preserving raw_cost_usd for audit).
 * 4. Missing or negative p95_ms values are kept as NULL rather than coerced to 0.
 * 5. Missing service-days across the observed date window are recorded as explicit gaps.
 */
export function normalizeUsageRecords(rawInput: unknown): NormalizationResult {
  if (!Array.isArray(rawInput)) {
    throw new Error("Expected service-usage.json root to be an array of usage records.");
  }

  const qualityEvents: DataQualityEvent[] = [];
  const parsed: ParsedCandidate[] = [];
  let repairedCount = 0;
  let quarantinedCount = 0;

  for (let index = 0; index < rawInput.length; index++) {
    const item = rawInput[index];
    if (!isPlainRecord(item)) {
      quarantinedCount++;
      qualityEvents.push({
        date: "unknown",
        raw_service: "unknown",
        normalized_service: "unknown",
        issue_type: "invalid_record",
        severity: "critical",
        action_taken: "Quarantined non-object record",
        details: `Row #${index} is not a JSON object.`,
        raw_payload: JSON.stringify(item),
      });
      continue;
    }

    const rawDate = typeof item.date === "string" ? item.date.trim() : "";
    const rawService = typeof item.service === "string" ? item.service : "";
    const normalizedService = rawService.trim().toLowerCase();
    const region = typeof item.region === "string" ? item.region.trim().toLowerCase() : "unknown";
    const requests = toFiniteNumber(item.requests);
    const errors = toFiniteNumber(item.errors);
    const rawP95 = item.p95_ms === null ? null : toFiniteNumber(item.p95_ms);
    const rawCost = item.cost_usd === null ? null : toFiniteNumber(item.cost_usd);

    if (
      !ISO_DATE_RE.test(rawDate) ||
      !normalizedService ||
      requests === null ||
      requests < 0 ||
      errors === null ||
      errors < 0
    ) {
      quarantinedCount++;
      qualityEvents.push({
        date: rawDate || "unknown",
        raw_service: rawService || "unknown",
        normalized_service: normalizedService || "unknown",
        issue_type: "invalid_record",
        severity: "critical",
        action_taken: "Quarantined malformed telemetry row",
        details: `Row #${index} failed core field validation (date, service, requests, or errors).`,
        raw_payload: JSON.stringify(item),
      });
      continue;
    }

    let p95Ms: number | null = rawP95;
    let costUsd: number | null = rawCost;
    let hasAnomaly = false;

    if (rawP95 === null || rawP95 < 0) {
      p95Ms = null;
      hasAnomaly = true;
      qualityEvents.push({
        date: rawDate,
        raw_service: rawService,
        normalized_service: normalizedService,
        issue_type: "missing_p95",
        severity: "info",
        action_taken: "Preserved NULL latency; excluded from p95 averages",
        details: `${normalizedService} on ${rawDate} reported p95_ms=${String(item.p95_ms)}. Kept as NULL instead of 0 to avoid understating latency.`,
        raw_payload: JSON.stringify(item),
      });
    }

    if (rawCost !== null && rawCost < 0) {
      costUsd = null;
      hasAnomaly = true;
      repairedCount++;
      qualityEvents.push({
        date: rawDate,
        raw_service: rawService,
        normalized_service: normalizedService,
        issue_type: "negative_cost",
        severity: "warning",
        action_taken: "Excluded negative cost from spend totals (stored as NULL)",
        details: `${normalizedService} on ${rawDate} reported negative cost_usd=${rawCost.toFixed(2)}. Excluded from spend totals while preserving raw_cost_usd.`,
        raw_payload: JSON.stringify(item),
      });
    }

    parsed.push({
      index,
      raw: item as unknown as RawUsageRecord,
      rawService,
      normalizedService,
      date: rawDate,
      region,
      requests: Math.round(requests),
      errors: Math.round(errors),
      p95_ms: p95Ms === null ? null : Math.round(p95Ms),
      cost_usd: costUsd,
      raw_cost_usd: rawCost,
      has_anomaly: hasAnomaly,
    });
  }

  // Group by (date, normalizedService) to resolve duplicates and collisions cleanly
  const groupedByKey = new Map<string, ParsedCandidate[]>();
  for (const candidate of parsed) {
    const key = `${candidate.date}::${candidate.normalizedService}`;
    const list = groupedByKey.get(key) ?? [];
    list.push(candidate);
    groupedByKey.set(key, list);
  }

  const collidingKeys = new Set<string>();
  for (const [key, group] of groupedByKey) {
    if (group.length > 1) collidingKeys.add(key);
  }

  const baselines = buildServiceBaselines(parsed, collidingKeys);
  const acceptedRecords: NormalizedUsageRecord[] = [];

  for (const [, group] of groupedByKey) {
    const first = group[0];
    if (!first) continue;

    if (group.length === 1) {
      acceptedRecords.push(toNormalizedRecord(first));
      continue;
    }

    // Separate exact duplicates from telemetry collisions
    const uniqueCandidates: ParsedCandidate[] = [first];
    for (let i = 1; i < group.length; i++) {
      const candidate = group[i];
      if (!candidate) continue;
      const matchesExisting = uniqueCandidates.some((u) => isExactDuplicate(u, candidate));
      if (matchesExisting) {
        quarantinedCount++;
        qualityEvents.push({
          date: candidate.date,
          raw_service: candidate.rawService,
          normalized_service: candidate.normalizedService,
          issue_type: "exact_duplicate",
          severity: "info",
          action_taken: "Deduplicated exact repeat entry",
          details: `Duplicate record for ${candidate.normalizedService} on ${candidate.date} (${candidate.requests.toLocaleString("en-US")} req) dropped to avoid double-counting.`,
          raw_payload: JSON.stringify(candidate.raw),
        });
      } else {
        uniqueCandidates.push(candidate);
      }
    }

    if (uniqueCandidates.length === 1) {
      acceptedRecords.push(toNormalizedRecord(uniqueCandidates[0]!));
      continue;
    }

    // Multiple distinct records claim the same (date, normalizedService).
    // Rank against the service's baseline profile; keep best match, quarantine outlier(s).
    const serviceBaseline = baselines.get(first.normalizedService);
    const ranked = [...uniqueCandidates].sort((a, b) => {
      if (!serviceBaseline) return a.index - b.index;
      return distanceFromBaseline(a, serviceBaseline) - distanceFromBaseline(b, serviceBaseline);
    });

    const winner = ranked[0]!;
    acceptedRecords.push(toNormalizedRecord(winner));

    for (let i = 1; i < ranked.length; i++) {
      const loser = ranked[i]!;
      quarantinedCount++;

      // Check if another service is missing this exact date and closely matches this outlier's profile
      let suspectedServiceNote = "";
      if (baselines.size > 0) {
        let bestMatchService: string | null = null;
        let bestMatchDistance = Infinity;
        for (const [svcName, svcBase] of baselines) {
          if (svcName === loser.normalizedService) continue;
          if (svcBase.datesPresent.has(loser.date)) continue;
          const dist = distanceFromBaseline(loser, svcBase);
          if (dist < bestMatchDistance) {
            bestMatchDistance = dist;
            bestMatchService = svcName;
          }
        }
        if (bestMatchService && bestMatchDistance < 0.5) {
          suspectedServiceNote = ` Telemetry profile closely matches missing "${bestMatchService}" entry for ${loser.date}, but left quarantined rather than silently relabelled.`;
        }
      }

      qualityEvents.push({
        date: loser.date,
        raw_service: loser.rawService,
        normalized_service: loser.normalizedService,
        issue_type: "service_collision",
        severity: "warning",
        action_taken: `Quarantined colliding "${loser.rawService}" row; kept baseline "${winner.normalizedService}"`,
        details: `Found conflicting record "${loser.rawService}" on ${loser.date} (${loser.requests.toLocaleString("en-US")} req, p95 ${loser.p95_ms ?? "null"} ms, $${loser.raw_cost_usd?.toFixed(2) ?? "null"}).${suspectedServiceNote}`,
        raw_payload: JSON.stringify(loser.raw),
      });
    }
  }

  // Sort chronologically, then alphabetically by service
  acceptedRecords.sort((a, b) =>
    a.date === b.date ? a.service.localeCompare(b.service) : a.date.localeCompare(b.date)
  );

  // Discover all services and their primary region
  const regionMap = new Map<string, string>();
  for (const r of acceptedRecords) {
    if (!regionMap.has(r.service)) {
      regionMap.set(r.service, r.region);
    }
  }
  const services = [...regionMap.entries()]
    .map(([name, region]) => ({ name, region }))
    .sort((a, b) => a.name.localeCompare(b.name));

  // Detect missing service-days across the active date spine
  let missingDaysCount = 0;
  if (acceptedRecords.length > 0) {
    const minDate = acceptedRecords[0]!.date;
    const maxDate = acceptedRecords[acceptedRecords.length - 1]!.date;
    const dateSpine = enumerateIsoDates(minDate, maxDate);
    const presentSet = new Set(acceptedRecords.map((r) => `${r.date}::${r.service}`));

    for (const svc of services) {
      for (const date of dateSpine) {
        if (!presentSet.has(`${date}::${svc.name}`)) {
          missingDaysCount++;
          qualityEvents.push({
            date,
            raw_service: svc.name,
            normalized_service: svc.name,
            issue_type: "missing_day",
            severity: "warning",
            action_taken: "Flagged telemetry gap (excluded from day-count denominator)",
            details: `No valid telemetry record present for ${svc.name} on ${date}. Shown as a gap rather than zero-filled.`,
            raw_payload: JSON.stringify({ date, service: svc.name, status: "missing" }),
          });
        }
      }
    }
  }

  // Sort audit events with highest severity first, then chronologically
  const severityRank: Record<DataQualityEvent["severity"], number> = {
    critical: 0,
    warning: 1,
    info: 2,
  };
  qualityEvents.sort((a, b) => {
    const sevDiff = severityRank[a.severity] - severityRank[b.severity];
    if (sevDiff !== 0) return sevDiff;
    return a.date.localeCompare(b.date);
  });

  return {
    records: acceptedRecords,
    services,
    qualityEvents,
    stats: {
      rawCount: rawInput.length,
      acceptedCount: acceptedRecords.length,
      quarantinedCount,
      repairedCount,
      missingDaysCount,
    },
  };
}

function toNormalizedRecord(c: ParsedCandidate): NormalizedUsageRecord {
  return {
    date: c.date,
    service: c.normalizedService,
    region: c.region,
    requests: c.requests,
    errors: c.errors,
    p95_ms: c.p95_ms,
    cost_usd: c.cost_usd,
    raw_cost_usd: c.raw_cost_usd,
    has_anomaly: c.has_anomaly,
  };
}

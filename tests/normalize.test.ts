import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeUsageRecords } from "@/lib/ingest/normalize";

describe("normalizeUsageRecords", () => {
  it("cleans the real service-usage.json dataset and audits all rough edges", () => {
    const rawPath = path.join(process.cwd(), "data", "service-usage.json");
    const rawJson = JSON.parse(fs.readFileSync(rawPath, "utf8")) as unknown;

    const result = normalizeUsageRecords(rawJson);

    expect(result.stats.rawCount).toBe(241);
    expect(result.stats.acceptedCount).toBe(239);
    expect(result.stats.quarantinedCount).toBe(2);
    expect(result.stats.repairedCount).toBe(1);
    expect(result.stats.missingDaysCount).toBe(1);
    expect(result.services.map((s) => s.name)).toHaveLength(8);

    // 2026-10-12 payments-api should appear only once
    const oct12Payments = result.records.filter(
      (r) => r.date === "2026-10-12" && r.service === "payments-api"
    );
    expect(oct12Payments).toHaveLength(1);
    expect(oct12Payments[0]?.requests).toBe(92895);

    // 2026-10-19 payments-api keeps its baseline record, not the colliding Payments-API (588k req) row
    const oct19Payments = result.records.filter(
      (r) => r.date === "2026-10-19" && r.service === "payments-api"
    );
    expect(oct19Payments).toHaveLength(1);
    expect(oct19Payments[0]?.requests).toBe(95398);
    expect(oct19Payments[0]?.p95_ms).toBe(183);

    // 2026-10-09 search negative cost is excluded (NULL) while raw_cost_usd is preserved
    const oct09Search = result.records.find(
      (r) => r.date === "2026-10-09" && r.service === "search"
    );
    expect(oct09Search?.cost_usd).toBeNull();
    expect(oct09Search?.raw_cost_usd).toBe(-130.28);

    // Null p95_ms is preserved rather than coerced to 0
    const oct05Media = result.records.find(
      (r) => r.date === "2026-10-05" && r.service === "media-resize"
    );
    const oct15Auth = result.records.find(
      (r) => r.date === "2026-10-15" && r.service === "auth-api"
    );
    expect(oct05Media?.p95_ms).toBeNull();
    expect(oct15Auth?.p95_ms).toBeNull();

    // Audit log records missing web-gateway day on 2026-10-19
    const missingGateway = result.qualityEvents.find(
      (e) => e.issue_type === "missing_day" && e.normalized_service === "web-gateway"
    );
    expect(missingGateway?.date).toBe("2026-10-19");
  });

  it("picks the baseline-matching row even when the colliding mislabelled row appears first", () => {
    const synthetic = [
      // Unambiguous payments-api baseline (~100k req, ~180ms p95, ~$100)
      { date: "2026-10-01", service: "payments-api", region: "ap-south-1", requests: 100000, errors: 400, p95_ms: 180, cost_usd: 100 },
      { date: "2026-10-02", service: "payments-api", region: "ap-south-1", requests: 98000, errors: 390, p95_ms: 175, cost_usd: 97 },
      // Colliding mislabelled row arrives BEFORE the genuine row
      { date: "2026-10-03", service: "Payments-API", region: "ap-south-1", requests: 590000, errors: 700, p95_ms: 45, cost_usd: 147 },
      { date: "2026-10-03", service: "payments-api", region: "ap-south-1", requests: 96000, errors: 410, p95_ms: 185, cost_usd: 96 },
    ];

    const result = normalizeUsageRecords(synthetic);
    expect(result.stats.acceptedCount).toBe(3);
    expect(result.stats.quarantinedCount).toBe(1);

    const oct03 = result.records.find((r) => r.date === "2026-10-03");
    expect(oct03?.requests).toBe(96000);
    expect(oct03?.p95_ms).toBe(185);
  });

  it("quarantines malformed rows without crashing", () => {
    const synthetic = [
      null,
      { date: "bad-date", service: "auth-api", region: "ap-south-1", requests: 100, errors: 1, p95_ms: 50, cost_usd: 1 },
      { date: "2026-10-01", service: "auth-api", region: "ap-south-1", requests: 1000, errors: 2, p95_ms: -5, cost_usd: -10 },
    ];

    const result = normalizeUsageRecords(synthetic);
    expect(result.stats.quarantinedCount).toBe(2);
    expect(result.stats.acceptedCount).toBe(1);
    expect(result.records[0]?.p95_ms).toBeNull();
    expect(result.records[0]?.cost_usd).toBeNull();
  });
});

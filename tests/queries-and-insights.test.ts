import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeAll, describe, expect, it } from "vitest";
import { queryOverview } from "@/lib/db/queries";
import { seedDatabaseFromRaw } from "@/lib/db/schema";

describe("SQLite queries and operational insight detection", () => {
  let db: DatabaseSync;

  beforeAll(() => {
    db = new DatabaseSync(":memory:");
    const rawPath = path.join(process.cwd(), "data", "service-usage.json");
    const rawJson = JSON.parse(fs.readFileSync(rawPath, "utf8")) as unknown;
    seedDatabaseFromRaw(db, rawJson, "test-hash");
  });

  it("flags search as degrading and surfaces it as the top critical insight", () => {
    const overview = queryOverview(db);

    expect(overview.meta.allServices).toHaveLength(8);
    expect(overview.meta.minDate).toBe("2026-10-01");
    expect(overview.meta.maxDate).toBe("2026-10-30");
    expect(overview.dailySeries).toHaveLength(30);

    const searchSummary = overview.servicesSummary.find((s) => s.service === "search");
    expect(searchSummary?.status).toBe("degrading");
    expect(searchSummary?.recentErrorRate).toBeGreaterThan(2.0);
    expect(searchSummary?.recentP95Ms).toBeGreaterThan(900);

    const topInsight = overview.insights[0];
    expect(topInsight?.severity).toBe("critical");
    expect(topInsight?.service).toBe("search");
  });

  it("excludes negative cost rather than subtracting it from search spend", () => {
    const overview = queryOverview(db, { service: "search" });
    const searchSummary = overview.servicesSummary[0]!;

    // 29 valid billing days on search sum to 3314.21 (not 3183.93 poisoned by -130.28)
    expect(searchSummary.costValidDays).toBe(29);
    expect(searchSummary.totalCostUsd).toBeCloseTo(3314.21, 2);
  });

  it("filters accurately by service, date range, and search term", () => {
    const filtered = queryOverview(db, {
      startDate: "2026-10-21",
      endDate: "2026-10-30",
      search: "eu-west-1",
    });

    expect(filtered.servicesSummary).toHaveLength(1);
    expect(filtered.servicesSummary[0]?.service).toBe("reports");
    expect(filtered.dailySeries).toHaveLength(10);
    expect(filtered.records).toHaveLength(10);

    const statusFiltered = queryOverview(db, { search: "degrading" });
    expect(statusFiltered.servicesSummary.map((s) => s.service)).toEqual(["search"]);
  });

  it("safely handles invalid or SQL-injection-like service parameters", () => {
    const overview = queryOverview(db, {
      service: "auth-api' OR '1'='1",
      startDate: "2026-10-25",
      endDate: "2026-10-20", // reversed dates should normalize safely
    });

    // Invalid service falls back to "all", reversed dates swap cleanly
    expect(overview.meta.filters.service).toBe("all");
    expect(overview.meta.filters.startDate).toBe("2026-10-20");
    expect(overview.meta.filters.endDate).toBe("2026-10-25");
    expect(overview.dailySeries).toHaveLength(6);
  });
});

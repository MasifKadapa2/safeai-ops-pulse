import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET as getHealth } from "@/app/api/health/route";
import { GET as getOverview } from "@/app/api/overview/route";

describe("HTTP API routes", () => {
  it("returns ok and seeded row count from /api/health", async () => {
    const res = await getHealth();
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string; rows: number };
    expect(body.status).toBe("ok");
    expect(body.rows).toBe(239);
  });

  it("returns filtered overview telemetry from /api/overview", async () => {
    const req = new NextRequest(
      "http://localhost:3000/api/overview?service=search&startDate=2026-10-21&endDate=2026-10-30"
    );
    const res = await getOverview(req);
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      meta: { filters: { service: string } };
      servicesSummary: Array<{ service: string; status: string }>;
      dailySeries: Array<{ date: string }>;
    };

    expect(body.meta.filters.service).toBe("search");
    expect(body.servicesSummary).toHaveLength(1);
    expect(body.servicesSummary[0]?.status).toBe("degrading");
    expect(body.dailySeries).toHaveLength(10);
  });
});

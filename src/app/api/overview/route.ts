import { NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db/schema";
import { queryOverview } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const db = getDb();
    const payload = queryOverview(db, {
      service: searchParams.get("service") ?? undefined,
      startDate: searchParams.get("startDate") ?? undefined,
      endDate: searchParams.get("endDate") ?? undefined,
      search: searchParams.get("search") ?? undefined,
    });
    return NextResponse.json(payload, { status: 200 });
  } catch (error) {
    console.error("Failed to query service usage overview:", error);
    return NextResponse.json(
      { error: "Unable to load service usage telemetry." },
      { status: 500 }
    );
  }
}

import { NextResponse } from "next/server";
import { getDb } from "@/lib/db/schema";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = getDb();
    const row = db
      .prepare("SELECT COUNT(*) AS row_count FROM service_daily_usage")
      .get() as { row_count: number };
    return NextResponse.json({ status: "ok", rows: row.row_count }, { status: 200 });
  } catch (error) {
    console.error("Healthcheck failed:", error);
    return NextResponse.json({ status: "error" }, { status: 500 });
  }
}

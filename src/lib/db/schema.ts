import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { normalizeUsageRecords } from "@/lib/ingest/normalize";
import type { NormalizationResult } from "@/lib/types";

const SCHEMA_SQL = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS services (
  name TEXT PRIMARY KEY,
  region TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS service_daily_usage (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  service TEXT NOT NULL REFERENCES services(name) ON DELETE CASCADE,
  region TEXT NOT NULL,
  requests INTEGER NOT NULL CHECK (requests >= 0),
  errors INTEGER NOT NULL CHECK (errors >= 0),
  p95_ms INTEGER NULL CHECK (p95_ms IS NULL OR p95_ms >= 0),
  cost_usd REAL NULL CHECK (cost_usd IS NULL OR cost_usd >= 0),
  raw_cost_usd REAL NULL,
  has_anomaly INTEGER NOT NULL DEFAULT 0,
  UNIQUE(date, service)
);

CREATE INDEX IF NOT EXISTS idx_usage_date_service
  ON service_daily_usage(date, service);

CREATE INDEX IF NOT EXISTS idx_usage_service_date
  ON service_daily_usage(service, date);

CREATE INDEX IF NOT EXISTS idx_usage_region
  ON service_daily_usage(region);

CREATE TABLE IF NOT EXISTS data_quality_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  raw_service TEXT NOT NULL,
  normalized_service TEXT NOT NULL,
  issue_type TEXT NOT NULL,
  severity TEXT NOT NULL,
  action_taken TEXT NOT NULL,
  details TEXT NOT NULL,
  raw_payload TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_dq_date_service
  ON data_quality_events(date, normalized_service);

CREATE TABLE IF NOT EXISTS ingestion_runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dataset_hash TEXT NOT NULL,
  ingested_at TEXT NOT NULL,
  raw_count INTEGER NOT NULL,
  accepted_count INTEGER NOT NULL,
  quarantined_count INTEGER NOT NULL,
  repaired_count INTEGER NOT NULL,
  missing_days_count INTEGER NOT NULL
);
`;

export function initializeSchema(db: DatabaseSync): void {
  db.exec(SCHEMA_SQL);
}

function runInTransaction(db: DatabaseSync, work: () => void): void {
  db.exec("BEGIN IMMEDIATE");
  try {
    work();
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/**
 * Normalizes raw JSON telemetry and atomically populates the SQLite database.
 */
export function seedDatabaseFromRaw(
  db: DatabaseSync,
  rawInput: unknown,
  datasetHash: string
): NormalizationResult {
  initializeSchema(db);
  const result = normalizeUsageRecords(rawInput);

  const insertService = db.prepare(
    "INSERT INTO services (name, region) VALUES (?, ?)"
  );
  const insertUsage = db.prepare(`
    INSERT INTO service_daily_usage (
      date, service, region, requests, errors, p95_ms, cost_usd, raw_cost_usd, has_anomaly
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertQuality = db.prepare(`
    INSERT INTO data_quality_events (
      date, raw_service, normalized_service, issue_type, severity, action_taken, details, raw_payload
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertRun = db.prepare(`
    INSERT INTO ingestion_runs (
      dataset_hash, ingested_at, raw_count, accepted_count, quarantined_count, repaired_count, missing_days_count
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  runInTransaction(db, () => {
    db.exec(`
      DELETE FROM data_quality_events;
      DELETE FROM service_daily_usage;
      DELETE FROM services;
      DELETE FROM ingestion_runs;
    `);

    for (const svc of result.services) {
      insertService.run(svc.name, svc.region);
    }
    for (const row of result.records) {
      insertUsage.run(
        row.date,
        row.service,
        row.region,
        row.requests,
        row.errors,
        row.p95_ms,
        row.cost_usd,
        row.raw_cost_usd,
        row.has_anomaly ? 1 : 0
      );
    }
    for (const evt of result.qualityEvents) {
      insertQuality.run(
        evt.date,
        evt.raw_service,
        evt.normalized_service,
        evt.issue_type,
        evt.severity,
        evt.action_taken,
        evt.details,
        evt.raw_payload
      );
    }
    insertRun.run(
      datasetHash,
      new Date().toISOString(),
      result.stats.rawCount,
      result.stats.acceptedCount,
      result.stats.quarantinedCount,
      result.stats.repairedCount,
      result.stats.missingDaysCount
    );
  });

  return result;
}

let cachedDb: DatabaseSync | null = null;
let cachedHash: string | null = null;

function resolveDataFilePath(): string {
  const dataFile = path.join(process.cwd(), "data", "service-usage.json");
  if (fs.existsSync(dataFile)) {
    return dataFile;
  }
  const rootFile = path.join(process.cwd(), "service-usage.json");
  if (fs.existsSync(/*turbopackIgnore: true*/ rootFile)) {
    return rootFile;
  }
  throw new Error(
    "Could not locate service-usage.json in data/service-usage.json or workspace root."
  );
}

function resolveWritableDbPath(): string {
  const localDir = path.join(process.cwd(), "data");
  try {
    fs.mkdirSync(localDir, { recursive: true });
    fs.accessSync(localDir, fs.constants.W_OK);
    return path.join(localDir, "ops.db");
  } catch {
    return path.join(os.tmpdir(), "ops.db");
  }
}

/**
 * Returns a ready-to-query SQLite database instance, automatically seeding or
 * refreshing from service-usage.json whenever the source file changes.
 */
export function getDb(): DatabaseSync {
  const dataPath = resolveDataFilePath();
  const rawBytes = fs.readFileSync(/*turbopackIgnore: true*/ dataPath, "utf8");
  const currentHash = crypto.createHash("sha256").update(rawBytes).digest("hex").slice(0, 16);

  if (cachedDb && cachedHash === currentHash) {
    return cachedDb;
  }

  const dbPath = resolveWritableDbPath();
  const db = new DatabaseSync(dbPath);
  initializeSchema(db);

  const existingRun = db
    .prepare("SELECT dataset_hash FROM ingestion_runs ORDER BY id DESC LIMIT 1")
    .get() as { dataset_hash: string } | undefined;

  if (!existingRun || existingRun.dataset_hash !== currentHash) {
    const parsedJson = JSON.parse(rawBytes) as unknown;
    seedDatabaseFromRaw(db, parsedJson, currentHash);
  }

  cachedDb = db;
  cachedHash = currentHash;
  return db;
}

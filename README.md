# Ops Pulse — Morning Service Telemetry Dashboard

A focused full-stack operations dashboard built for an operations lead's 10-minute morning triage across 30 days of telemetry (`2026-10-01` to `2026-10-30`) for 8 production services.

## Run in One Command

```bash
npm install && npm run dev
```

Open [http://localhost:3000](http://localhost:3000). On first request, the server atomically ingests `data/service-usage.json`, normalizes anomalies, and initializes the SQLite database at `data/ops.db`—no manual seed step or external database required.

For production mode:

```bash
npm run build && npm start
```

Run the test suite, typecheck, and linter:

```bash
npm test && npm run typecheck && npm run lint
```

---

## Rough Edges Found & How They Were Handled

Rather than hiding or zero-filling imperfect telemetry, every anomaly in `data/service-usage.json` is resolved deterministically at ingestion time and recorded in the `data_quality_events` SQLite table (inspectable anytime via the **Data Hygiene** drawer in the UI):

1. **Exact duplicate row (`2026-10-12`, `payments-api`)**
   - *Observed:* Identical record (`92,895` requests, `280` errors, `167` ms p95, `$92.04`) appears twice.
   - *Handling:* Deduplicated on `(date, service)` so traffic, errors, and spend are not double-counted.
2. **Casing variant & service collision (`2026-10-19`, `Payments-API` vs `web-gateway`)**
   - *Observed:* A second row on `2026-10-19` uses `"Payments-API"` (`588,035` requests, `46` ms p95, `$147.03`), colliding with the legitimate `payments-api` row (`95,398` requests, `183` ms p95, `$96.98`), while `web-gateway` is missing its `2026-10-19` entry. Notably, the colliding row's p95 (`46` ms) and unit cost (`$0.25 / 1k req`) match `web-gateway`'s baseline.
   - *Handling:* Normalized service names (`trim().toLowerCase()`), scored colliding rows against each service's unambiguous baseline profile, kept the genuine `payments-api` record, and quarantined the colliding `Payments-API` row with an audit note identifying the probable `web-gateway` mislabelling—avoiding both `payments-api` corruption and silent re-attribution.
3. **Negative spend (`2026-10-09`, `search`, `cost_usd: -130.28`)**
   - *Observed:* `search` recorded `-$130.28` despite serving `273,809` requests.
   - *Handling:* Stored `cost_usd` as `NULL` (preserving `raw_cost_usd` for auditability) and excluded it from spend totals so `search` isn't artificially discounted by `$260+` (if sign-flipped) or `$130.28`. Billing coverage explicitly shows `29/30` valid days.
4. **Missing latency readings (`2026-10-05` `media-resize`, `2026-10-15` `auth-api`)**
   - *Observed:* `p95_ms` is `null`.
   - *Handling:* Stored as SQL `NULL` and excluded from `p95` averages and chart lines (breaking cleanly instead of plotting `0 ms`), while tracking sample coverage (`29/30`).
5. **Missing service-day (`2026-10-19`, `web-gateway`)**
   - *Observed:* Only 29 of 30 days are present for `web-gateway`.
   - *Handling:* Flagged explicitly in the coverage column (`29/30d · gap`), chart gap markers, and audit drawer rather than zero-filling.

---

## Automated Triage Signals

The dashboard compares the recent 7-day window against the earlier baseline automatically:

- **Critical degradation (`search` in `ap-southeast-1`)**: Beginning **Oct 21**, `search` error rate climbed from `0.61%` baseline to `2.60%` recent (`3.59%` by Oct 30, **+489%**) while p95 latency climbed from `244 ms` to `1,069 ms` (`1,389 ms` peak on Oct 30).
- **Watch (`reports` in `eu-west-1`)**: Sustained high p95 latency (`~934 ms` avg) and highest unit cost (`$4.56 / 1k req`).
- **Spend concentration (`web-gateway`)**: Largest absolute spend driver (`~29%` of fleet spend), driven by volume at a healthy `$0.25 / 1k req`.

---

## Architecture & Stack

- **Next.js (App Router) + React + TypeScript**: Server-rendered initial load (`src/app/page.tsx`) paired with parameterized API filtering (`GET /api/overview`, `GET /api/health`).
- **SQLite (`node:sqlite`)**: Built-in Node.js SQLite engine (zero native addon compilation or architecture mismatch) with normalized relational tables (`services`, `service_daily_usage`, `data_quality_events`, `ingestion_runs`), foreign keys, check constraints, and `(date, service)` indexes.
- **Custom SVG Visualizations**: Lightweight responsive trend chart and inline service sparklines with null-safe path segmentation and gap markers.
- **Vitest**: Unit and integration tests covering data normalization (`tests/normalize.test.ts`) and SQLite filtering / anomaly detection (`tests/queries-and-insights.test.ts`).

---

## One Thing I'd Change

If taking this to production, I would **separate raw ingestion from curated serving via an immutable `raw_events` staging table and an explicit quarantine/remediation workflow**. Right now, the colliding `2026-10-19` `Payments-API` row is safely quarantined so it never corrupts `payments-api`, and `web-gateway` shows a `29/30d` gap—which is honest, but leaves `web-gateway` undercounted by one day's traffic and `$147.03` of spend. In production, an operator should be able to confirm and re-attribute a quarantined record to `web-gateway` with a signed audit trail rather than leaving that decision static in code.

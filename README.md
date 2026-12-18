# Service Ops Dashboard — Morning Triage

An operations-lead morning dashboard turning 30 days of imperfect usage telemetry (`data/service-usage.json`) across 8 services into an actionable health, latency, and cloud-spend overview.

## Run with One Command

Prerequisite: Node.js 18+

```bash
npm install && npm start
```

Open [http://localhost:3000](http://localhost:3000).

- **Single server, single port**: Express serves `/api/*` and automatically serves the built React app (`dist/client`) or mounts Vite middleware if you haven't run `npm run build` yet.
- **Development mode (HMR)**: `npm run dev`
- **Production build**: `npm run build`
- **Run tests**: `npm test`

## Deploy Live on Render

This repo includes [`render.yaml`](./render.yaml) and binds to `0.0.0.0:$PORT`.

In Render (**New Web Service**):
- **Build Command**: `npm install --include=dev && npm run build`
- **Start Command**: `npm start`
- **Health Check Path**: `/api/health`

## What Was Built

### Core + Stretches
- **API (`server/index.ts`, `server/analytics.ts`)**:
  - `GET /api/health` — service and cleaned/raw record counts
  - `GET /api/dashboard?service=&from=&to=&q=` — KPIs, automated triage alerts, per-service scorecard, daily time series, filtered rows, and data-quality audit
  - `GET /api/usage` — filtered cleaned records and audit summary
- **Decision KPIs**:
  1. **Error Rate & Risk** (overall error % + active degrading service count)
  2. **Latency Health** (request-weighted p95 + peak p95 service)
  3. **Spend & Unit Cost** (total spend, daily burn rate, `$ / 1k requests`)
  4. **Request Volume**
- **Filters & Search**: Left-rail service navigator & clickable sortable scorecard rows, date presets (`30d`, `14d`, `7d`, `Oct 21–30`), custom date inputs, `/` keyboard-focused live search across service/region/status, and a Dark/Light theme toggle.
- **Automated Insights**:
  - Compares recent 7 days vs earlier baseline per service and automatically flags **`search`** as degrading (error rate rose from ~0.69% baseline to 2.67% last 7d / 3.59% peak; p95 latency climbed from 270 ms baseline to 1,389 ms peak starting Oct 21).
  - Flags **`reports`** as a unit-cost outlier (`~$4.50 / 1k req`, ~18× `web-gateway`).

## Data Rough Edges Found & Handled (`server/cleaner.ts`)

1. **Exact duplicate row (`2026-10-12`, `payments-api`)**: Identical metrics appeared twice (241 raw rows → 240 clean rows). Deduplicated so Oct 12 isn't double-counted.
2. **Mislabelled & case-variant row (`2026-10-19`, `"Payments-API"`)**: `payments-api` already had its canonical Oct 19 record (`95,398` req, `183 ms` p95, `$96.98`), while `web-gateway` was missing Oct 19. The `"Payments-API"` row (`588,035` req, `46 ms` p95, `$147.03`, `$0.25/1k req`) matches `web-gateway`'s historical telemetry profile, so the cleaner reattributes it to `web-gateway` instead of discarding it or corrupting `payments-api`.
3. **Negative cost (`2026-10-09`, `search`, `cost_usd: -130.28`)**: Matches `search`'s `~$0.48/1k req` rate (`273,809` requests), indicating a sign-inversion error. Normalized to `$130.28` and recorded in the audit drawer.
4. **Missing latency (`p95_ms: null` on `2026-10-05` `media-resize` and `2026-10-15` `auth-api`)**: Preserved as `null` (`N/A` in UI and explicit gaps in charts) and excluded from p95 averages so latency isn't artificially dragged down by zero-filling.

All fixes are surfaced transparently in the slide-over **Data Quality & Rough-Edge Audit** drawer and verified in `tests/cleaner.test.ts` and `tests/api.test.ts`.

## One Thing I'd Change With More Time

Move the telemetry ingestion into SQLite or Postgres with day-of-week-normalized anomaly scoring (comparing Tuesdays against prior Tuesdays instead of flat 7-day rolling windows, since weekday traffic is ~40–45% higher than weekends across all 8 services) and add per-service SLO thresholds stored per environment.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type Express } from 'express';
import { buildDashboardResponse } from './analytics.js';
import { cleanUsageDataset } from './cleaner.js';
import type { RawUsageRecord } from './types.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DEFAULT_DATA_PATH = path.join(ROOT_DIR, 'data', 'service-usage.json');
const DIST_CLIENT_DIR = path.join(ROOT_DIR, 'dist', 'client');

export function loadCleanedDataset(dataPath = DEFAULT_DATA_PATH) {
  const rawJson = fs.readFileSync(dataPath, 'utf-8');
  const rawRecords = JSON.parse(rawJson) as RawUsageRecord[];
  return cleanUsageDataset(rawRecords);
}

export function createApiApp(dataPath = DEFAULT_DATA_PATH): Express {
  const app = express();
  const { records: cleanRecords, dataQuality } = loadCleanedDataset(dataPath);

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      records: cleanRecords.length,
      rawRecords: dataQuality.rawRecordCount,
    });
  });

  app.get('/api/dashboard', (req, res) => {
    const service =
      typeof req.query.service === 'string' ? req.query.service : 'all';
    const from = typeof req.query.from === 'string' ? req.query.from : '';
    const to = typeof req.query.to === 'string' ? req.query.to : '';
    const q = typeof req.query.q === 'string' ? req.query.q : '';

    const payload = buildDashboardResponse(cleanRecords, dataQuality, {
      service,
      from,
      to,
      q,
    });
    res.json(payload);
  });

  app.get('/api/usage', (req, res) => {
    const service =
      typeof req.query.service === 'string' ? req.query.service : 'all';
    const from = typeof req.query.from === 'string' ? req.query.from : '';
    const to = typeof req.query.to === 'string' ? req.query.to : '';
    const q = typeof req.query.q === 'string' ? req.query.q : '';

    const payload = buildDashboardResponse(cleanRecords, dataQuality, {
      service,
      from,
      to,
      q,
    });
    res.json({
      meta: payload.meta,
      records: payload.records,
      dataQuality: payload.dataQuality,
    });
  });

  return app;
}

async function startServer() {
  const app = createApiApp();
  const port = Number(process.env.PORT) || 3000;
  const host = '0.0.0.0';
  const useDevMiddleware =
    process.argv.includes('--dev') || !fs.existsSync(DIST_CLIENT_DIR);

  if (!useDevMiddleware && fs.existsSync(DIST_CLIENT_DIR)) {
    app.use(express.static(DIST_CLIENT_DIR));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) {
        return next();
      }
      res.sendFile(path.join(DIST_CLIENT_DIR, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: ROOT_DIR,
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(port, host, () => {
    console.log(
      `Service Ops Dashboard running at http://localhost:${port} (${useDevMiddleware ? 'vite-middleware' : 'production-static'})`,
    );
  });
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);

if (isEntrypoint) {
  startServer().catch((err) => {
    console.error('Failed to start server:', err);
    process.exit(1);
  });
}

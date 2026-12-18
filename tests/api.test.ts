import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiApp } from '../server/index.js';
import type { DashboardResponse } from '../server/types.js';

describe('Dashboard API', () => {
  const app = createApiApp(path.resolve(__dirname, '../data/service-usage.json'));
  let server: ReturnType<typeof app.listen>;
  let baseUrl = '';

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('serves health check with raw and clean record counts', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      status: string;
      records: number;
      rawRecords: number;
    };
    expect(body).toEqual({
      status: 'ok',
      records: 240,
      rawRecords: 241,
    });
  });

  it('flags search as degrading and returns all 8 services on full dashboard query', async () => {
    const res = await fetch(`${baseUrl}/api/dashboard`);
    expect(res.status).toBe(200);
    const data = (await res.json()) as DashboardResponse;

    expect(data.meta.cleanCount).toBe(240);
    expect(data.services).toHaveLength(8);
    expect(data.kpis.degradingServiceCount).toBe(1);

    const searchSvc = data.services.find((s) => s.service === 'search');
    expect(searchSvc?.status).toBe('degrading');
    expect(searchSvc?.errorRateDeltaRatio).toBeGreaterThan(2);
    expect(searchSvc?.latencyDeltaRatio).toBeGreaterThan(2);

    const criticalAlert = data.alerts.find(
      (a) => a.severity === 'critical' && a.service === 'search',
    );
    expect(criticalAlert).toBeDefined();
  });

  it('filters accurately by service, date range, and search query', async () => {
    const svcRes = await fetch(
      `${baseUrl}/api/dashboard?service=auth-api&from=2026-10-14&to=2026-10-16`,
    );
    expect(svcRes.status).toBe(200);
    const svcData = (await svcRes.json()) as DashboardResponse;

    expect(svcData.services).toHaveLength(1);
    expect(svcData.services[0].service).toBe('auth-api');
    expect(svcData.records).toHaveLength(3);
    // 2026-10-15 auth-api has null p95_ms; average must ignore null, not treat it as 0
    const oct14 = svcData.records.find((r) => r.date === '2026-10-14')?.p95_ms;
    const oct16 = svcData.records.find((r) => r.date === '2026-10-16')?.p95_ms;
    expect(oct14).not.toBeNull();
    expect(oct16).not.toBeNull();
    expect(svcData.services[0].avgP95Ms).toBe(
      Math.round(((oct14 ?? 0) + (oct16 ?? 0)) / 2),
    );

    const searchRes = await fetch(`${baseUrl}/api/dashboard?q=eu-west-1`);
    expect(searchRes.status).toBe(200);
    const searchData = (await searchRes.json()) as DashboardResponse;
    expect(searchData.services.map((s) => s.service)).toEqual(['reports']);
  });
});

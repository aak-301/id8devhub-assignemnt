import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanUsageDataset } from '../server/cleaner.js';
import type { RawUsageRecord } from '../server/types.js';

const REAL_DATA_PATH = path.resolve(__dirname, '../data/service-usage.json');

describe('cleanUsageDataset', () => {
  it('cleans the real 30-day dataset from 241 raw rows to 240 canonical rows', () => {
    const raw = JSON.parse(
      fs.readFileSync(REAL_DATA_PATH, 'utf-8'),
    ) as RawUsageRecord[];

    const { records, dataQuality } = cleanUsageDataset(raw);

    expect(dataQuality.rawRecordCount).toBe(241);
    expect(dataQuality.cleanRecordCount).toBe(240);
    expect(records).toHaveLength(240);
    expect(dataQuality.duplicatesRemoved).toBe(1);
    expect(dataQuality.serviceNamesRepaired).toBe(1);
    expect(dataQuality.negativeCostsCorrected).toBe(1);
    expect(dataQuality.missingLatencyPoints).toBe(2);

    // Every service should have exactly 30 daily entries
    const countsByService = new Map<string, number>();
    for (const r of records) {
      countsByService.set(r.service, (countsByService.get(r.service) ?? 0) + 1);
    }
    expect(countsByService.size).toBe(8);
    for (const count of countsByService.values()) {
      expect(count).toBe(30);
    }

    // 2026-10-19 should have both payments-api and repaired web-gateway
    const oct19Payments = records.find(
      (r) => r.date === '2026-10-19' && r.service === 'payments-api',
    );
    const oct19Gateway = records.find(
      (r) => r.date === '2026-10-19' && r.service === 'web-gateway',
    );
    expect(oct19Payments?.requests).toBe(95398);
    expect(oct19Gateway?.requests).toBe(588035);
    expect(oct19Gateway?.anomalies).toContain('misattributed_service');

    // Negative cost on 2026-10-09 search should be corrected to positive
    const oct09Search = records.find(
      (r) => r.date === '2026-10-09' && r.service === 'search',
    );
    expect(oct09Search?.cost_usd).toBe(130.28);
    expect(oct09Search?.anomalies).toContain('negative_cost');

    // Missing p95_ms should remain null (never coerced to 0)
    const oct05Media = records.find(
      (r) => r.date === '2026-10-05' && r.service === 'media-resize',
    );
    const oct15Auth = records.find(
      (r) => r.date === '2026-10-15' && r.service === 'auth-api',
    );
    expect(oct05Media?.p95_ms).toBeNull();
    expect(oct15Auth?.p95_ms).toBeNull();
  });

  it('deduplicates exact duplicates, fixes negative costs, and preserves null latency on synthetic input', () => {
    const sample: RawUsageRecord[] = [
      {
        date: '2026-10-01',
        service: 'Auth-API',
        region: 'ap-south-1',
        requests: 1000,
        errors: 10,
        p95_ms: 80,
        cost_usd: 12.5,
      },
      {
        date: '2026-10-01',
        service: 'auth-api',
        region: 'ap-south-1',
        requests: 1000,
        errors: 10,
        p95_ms: 80,
        cost_usd: 12.5,
      },
      {
        date: '2026-10-02',
        service: 'auth-api',
        region: 'ap-south-1',
        requests: 2000,
        errors: 20,
        p95_ms: null,
        cost_usd: -25.0,
      },
    ];

    const { records, dataQuality } = cleanUsageDataset(sample);

    expect(records).toHaveLength(2);
    expect(dataQuality.duplicatesRemoved).toBe(1);
    expect(dataQuality.negativeCostsCorrected).toBe(1);
    expect(dataQuality.missingLatencyPoints).toBe(1);

    expect(records[0].service).toBe('auth-api');
    expect(records[0].error_rate).toBe(1);
    expect(records[1].cost_usd).toBe(25.0);
    expect(records[1].p95_ms).toBeNull();
  });
});

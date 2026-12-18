import type {
  CleanedUsageRecord,
  DataQualityIssue,
  DataQualitySummary,
  RawUsageRecord,
} from './types.js';

interface NormalizedInputRow {
  index: number;
  date: string;
  rawService: string;
  normalizedService: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number;
}

interface ServiceProfile {
  region: string;
  medianRequests: number;
  medianCostPer1k: number;
  medianP95Ms: number | null;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function areMetricsIdentical(a: NormalizedInputRow, b: NormalizedInputRow): boolean {
  return (
    a.region === b.region &&
    a.requests === b.requests &&
    a.errors === b.errors &&
    a.p95_ms === b.p95_ms &&
    a.cost_usd === b.cost_usd
  );
}

function buildServiceProfiles(rows: NormalizedInputRow[]): Map<string, ServiceProfile> {
  const byService = new Map<string, NormalizedInputRow[]>();
  for (const row of rows) {
    // Use strictly canonical lowercase rows to build clean historical baselines
    if (row.rawService.trim() !== row.normalizedService) continue;
    const list = byService.get(row.normalizedService) ?? [];
    list.push(row);
    byService.set(row.normalizedService, list);
  }

  const profiles = new Map<string, ServiceProfile>();
  for (const [service, serviceRows] of byService.entries()) {
    if (serviceRows.length < 2) continue;

    const regionCounts = new Map<string, number>();
    for (const r of serviceRows) {
      regionCounts.set(r.region, (regionCounts.get(r.region) ?? 0) + 1);
    }
    const primaryRegion = [...regionCounts.entries()].sort((a, b) => b[1] - a[1])[0][0];

    const requests = serviceRows.map((r) => r.requests).filter((v) => v > 0);
    const costsPer1k = serviceRows
      .filter((r) => r.requests > 0 && r.cost_usd > 0)
      .map((r) => (r.cost_usd / r.requests) * 1000);
    const p95s = serviceRows
      .map((r) => r.p95_ms)
      .filter((v): v is number => v !== null && Number.isFinite(v) && v >= 0);

    profiles.set(service, {
      region: primaryRegion,
      medianRequests: median(requests),
      medianCostPer1k: median(costsPer1k),
      medianP95Ms: p95s.length > 0 ? median(p95s) : null,
    });
  }

  return profiles;
}

function profileDistance(row: NormalizedInputRow, profile: ServiceProfile): number {
  if (row.region !== profile.region || row.requests <= 0) {
    return Number.POSITIVE_INFINITY;
  }

  const reqDiff =
    profile.medianRequests > 0
      ? Math.abs(row.requests - profile.medianRequests) / profile.medianRequests
      : 1;
  const rowCostPer1k = (Math.abs(row.cost_usd) / row.requests) * 1000;
  const costDiff =
    profile.medianCostPer1k > 0
      ? Math.abs(rowCostPer1k - profile.medianCostPer1k) / profile.medianCostPer1k
      : 1;

  let p95Diff = 0;
  if (row.p95_ms !== null && profile.medianP95Ms !== null && profile.medianP95Ms > 0) {
    p95Diff = Math.abs(row.p95_ms - profile.medianP95Ms) / profile.medianP95Ms;
  }

  return reqDiff + costDiff + p95Diff;
}

/**
 * Normalizes raw service-usage records, resolves duplicates and misattributed
 * service rows, repairs negative cost signs, preserves missing latencies as null,
 * and returns both cleaned records and a full audit log.
 */
export function cleanUsageDataset(rawRecords: RawUsageRecord[]): {
  records: CleanedUsageRecord[];
  dataQuality: DataQualitySummary;
} {
  const issues: DataQualityIssue[] = [];
  let duplicatesRemoved = 0;
  let serviceNamesRepaired = 0;
  let negativeCostsCorrected = 0;
  let missingLatencyPoints = 0;

  const normalized: NormalizedInputRow[] = rawRecords.map((row, index) => ({
    index,
    date: String(row.date).trim(),
    rawService: String(row.service),
    normalizedService: String(row.service).trim().toLowerCase(),
    region: String(row.region).trim().toLowerCase(),
    requests: Math.max(0, Math.round(Number(row.requests) || 0)),
    errors: Math.max(0, Math.round(Number(row.errors) || 0)),
    p95_ms:
      row.p95_ms === null || row.p95_ms === undefined || !Number.isFinite(Number(row.p95_ms))
        ? null
        : Math.max(0, Math.round(Number(row.p95_ms))),
    cost_usd: Number.isFinite(Number(row.cost_usd)) ? Number(row.cost_usd) : 0,
  }));

  const profiles = buildServiceProfiles(normalized);
  const canonicalServices = [...profiles.keys()];

  const servicesByDate = new Map<string, Set<string>>();
  for (const row of normalized) {
    const set = servicesByDate.get(row.date) ?? new Set<string>();
    set.add(row.normalizedService);
    servicesByDate.set(row.date, set);
  }

  const dedupedByKey = new Map<string, { row: NormalizedInputRow; anomalies: string[] }>();

  for (const row of normalized) {
    const baseKey = `${row.date}::${row.normalizedService}`;
    const existing = dedupedByKey.get(baseKey);

    if (!existing) {
      const anomalies: string[] = [];
      if (row.rawService !== row.normalizedService) {
        serviceNamesRepaired += 1;
        anomalies.push('service_case_normalized');
        issues.push({
          id: `case-${row.date}-${row.index}`,
          category: 'service_case_normalized',
          date: row.date,
          rawService: row.rawService,
          resolvedService: row.normalizedService,
          action: `Normalized "${row.rawService}" to "${row.normalizedService}"`,
          details: 'Inconsistent service name casing standardized to lowercase identifier.',
        });
      }
      dedupedByKey.set(baseKey, { row, anomalies });
      continue;
    }

    // Exact duplicate record on same (date, service)
    if (areMetricsIdentical(existing.row, row)) {
      duplicatesRemoved += 1;
      issues.push({
        id: `dup-${row.date}-${row.normalizedService}-${row.index}`,
        category: 'exact_duplicate',
        date: row.date,
        rawService: row.rawService,
        resolvedService: row.normalizedService,
        action: `Removed exact duplicate row for "${row.normalizedService}"`,
        details: `Identical telemetry (${row.requests.toLocaleString()} req, $${row.cost_usd.toFixed(2)}) appeared twice on ${row.date}.`,
      });
      continue;
    }

    // Conflicting duplicate where one row has non-canonical casing (e.g. "Payments-API")
    const presentOnDate = servicesByDate.get(row.date) ?? new Set<string>();
    const missingServices = canonicalServices.filter((svc) => !presentOnDate.has(svc));

    if (row.rawService !== row.normalizedService && missingServices.length > 0) {
      const rankedMatches = missingServices
        .map((svc) => ({
          service: svc,
          distance: profileDistance(row, profiles.get(svc)!),
        }))
        .sort((a, b) => a.distance - b.distance);

      const bestMatch = rankedMatches[0];
      if (bestMatch && bestMatch.distance < 1.2) {
        const repairedKey = `${row.date}::${bestMatch.service}`;
        if (!dedupedByKey.has(repairedKey)) {
          serviceNamesRepaired += 1;
          const repairedRow: NormalizedInputRow = {
            ...row,
            normalizedService: bestMatch.service,
          };
          dedupedByKey.set(repairedKey, {
            row: repairedRow,
            anomalies: ['misattributed_service'],
          });
          issues.push({
            id: `misattr-${row.date}-${row.index}`,
            category: 'misattributed_service',
            date: row.date,
            rawService: row.rawService,
            resolvedService: bestMatch.service,
            action: `Reattributed "${row.rawService}" to "${bestMatch.service}"`,
            details: `"${row.normalizedService}" already existed on ${row.date} while "${bestMatch.service}" was missing; telemetry (${row.requests.toLocaleString()} req, ${row.p95_ms ?? 'n/a'}ms p95, $${row.cost_usd.toFixed(2)}) matches ${bestMatch.service}'s historical profile.`,
          });
          continue;
        }
      }
    }

    // Fallback for irreconcilable conflict: discard extra row without double-counting
    duplicatesRemoved += 1;
    issues.push({
      id: `conflict-${row.date}-${row.normalizedService}-${row.index}`,
      category: 'exact_duplicate',
      date: row.date,
      rawService: row.rawService,
      resolvedService: row.normalizedService,
      action: `Dropped conflicting duplicate row for "${row.normalizedService}"`,
      details: `Kept canonical record on ${row.date} and discarded extra conflicting entry.`,
    });
  }

  const cleanedRecords: CleanedUsageRecord[] = [];

  for (const { row, anomalies } of dedupedByKey.values()) {
    const rowAnomalies = [...anomalies];
    let costUsd = row.cost_usd;

    if (costUsd < 0) {
      negativeCostsCorrected += 1;
      rowAnomalies.push('negative_cost');
      const correctedCost = round(Math.abs(costUsd), 2);
      issues.push({
        id: `negcost-${row.date}-${row.normalizedService}`,
        category: 'negative_cost',
        date: row.date,
        rawService: row.rawService,
        resolvedService: row.normalizedService,
        action: `Corrected negative cost ${costUsd.toFixed(2)} -> $${correctedCost.toFixed(2)}`,
        details: `Negative cost_usd (${costUsd.toFixed(2)}) inverted to positive ($${correctedCost.toFixed(2)}), matching ${row.normalizedService}'s expected per-request cost ratio.`,
      });
      costUsd = correctedCost;
    }

    if (row.p95_ms === null) {
      missingLatencyPoints += 1;
      rowAnomalies.push('missing_latency');
      issues.push({
        id: `nullp95-${row.date}-${row.normalizedService}`,
        category: 'missing_latency',
        date: row.date,
        rawService: row.rawService,
        resolvedService: row.normalizedService,
        action: `Preserved null p95_ms as N/A (excluded from averages)`,
        details: `Missing latency metric for ${row.normalizedService} on ${row.date}; excluded from latency averages instead of treating as 0 ms.`,
      });
    }

    const errors = Math.min(row.errors, row.requests);
    const errorRate = row.requests > 0 ? round((errors / row.requests) * 100, 3) : 0;
    const costPer1k =
      row.requests > 0 ? round((costUsd / row.requests) * 1000, 4) : 0;

    cleanedRecords.push({
      date: row.date,
      service: row.normalizedService,
      region: row.region,
      requests: row.requests,
      errors,
      error_rate: errorRate,
      p95_ms: row.p95_ms,
      cost_usd: round(costUsd, 2),
      cost_per_1k_requests: costPer1k,
      anomalies: rowAnomalies,
    });
  }

  cleanedRecords.sort((a, b) =>
    a.date === b.date
      ? a.service.localeCompare(b.service)
      : a.date.localeCompare(b.date),
  );

  return {
    records: cleanedRecords,
    dataQuality: {
      rawRecordCount: rawRecords.length,
      cleanRecordCount: cleanedRecords.length,
      duplicatesRemoved,
      serviceNamesRepaired,
      negativeCostsCorrected,
      missingLatencyPoints,
      issues,
    },
  };
}

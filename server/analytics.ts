import type {
  CleanedUsageRecord,
  DashboardKpis,
  DashboardResponse,
  DailyAggregate,
  DataQualitySummary,
  OperationalAlert,
  ServiceHealthStatus,
  ServiceSummary,
} from './types.js';

export interface DashboardFilterOptions {
  service?: string;
  from?: string;
  to?: string;
  q?: string;
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function computeErrorRate(rows: CleanedUsageRecord[]): number {
  const totalRequests = rows.reduce((s, r) => s + r.requests, 0);
  if (totalRequests === 0) return 0;
  const totalErrors = rows.reduce((s, r) => s + r.errors, 0);
  return round((totalErrors / totalRequests) * 100, 3);
}

function computeWeightedP95(rows: CleanedUsageRecord[]): number | null {
  const valid = rows.filter(
    (r): r is CleanedUsageRecord & { p95_ms: number } =>
      r.p95_ms !== null && r.requests > 0,
  );
  if (valid.length === 0) return null;
  const totalWeight = valid.reduce((s, r) => s + r.requests, 0);
  if (totalWeight === 0) return null;
  const weighted = valid.reduce((s, r) => s + r.p95_ms * r.requests, 0);
  return round(weighted / totalWeight, 0);
}

function summarizeService(
  service: string,
  windowRows: CleanedUsageRecord[],
  trendRows: CleanedUsageRecord[],
): ServiceSummary {
  const sortedWindow = [...windowRows].sort((a, b) => a.date.localeCompare(b.date));
  const sortedTrend = [...trendRows].sort((a, b) => a.date.localeCompare(b.date));

  const requests = sortedWindow.reduce((s, r) => s + r.requests, 0);
  const errors = sortedWindow.reduce((s, r) => s + r.errors, 0);
  const totalCostUsd = round(
    sortedWindow.reduce((s, r) => s + r.cost_usd, 0),
    2,
  );
  const errorRate = requests > 0 ? round((errors / requests) * 100, 3) : 0;
  const costPer1kRequests =
    requests > 0 ? round((totalCostUsd / requests) * 1000, 3) : 0;

  const p95Values = sortedWindow
    .map((r) => r.p95_ms)
    .filter((v): v is number => v !== null);
  const avgP95Raw = mean(p95Values);
  const avgP95Ms = avgP95Raw !== null ? round(avgP95Raw, 0) : null;
  const maxP95Ms = p95Values.length > 0 ? Math.max(...p95Values) : null;
  const latestP95Row = [...sortedWindow].reverse().find((r) => r.p95_ms !== null);
  const latestP95Ms = latestP95Row?.p95_ms ?? null;

  // Compare recent 7 days against earlier baseline days in the trend slice
  let recentErrorRate: number | null = null;
  let baselineErrorRate: number | null = null;
  let recentAvgP95Ms: number | null = null;
  let baselineAvgP95Ms: number | null = null;
  let errorRateDeltaRatio: number | null = null;
  let latencyDeltaRatio: number | null = null;

  if (sortedTrend.length >= 10) {
    const recentSlice = sortedTrend.slice(-7);
    const baselineSlice = sortedTrend.slice(0, -7);

    recentErrorRate = computeErrorRate(recentSlice);
    baselineErrorRate = computeErrorRate(baselineSlice);
    if (baselineErrorRate > 0) {
      errorRateDeltaRatio = round(recentErrorRate / baselineErrorRate, 2);
    }

    const recentP95 = mean(
      recentSlice.map((r) => r.p95_ms).filter((v): v is number => v !== null),
    );
    const baselineP95 = mean(
      baselineSlice.map((r) => r.p95_ms).filter((v): v is number => v !== null),
    );
    if (recentP95 !== null && baselineP95 !== null) {
      recentAvgP95Ms = round(recentP95, 0);
      baselineAvgP95Ms = round(baselineP95, 0);
      if (baselineP95 > 0) {
        latencyDeltaRatio = round(recentP95 / baselineP95, 2);
      }
    }
  }

  let status: ServiceHealthStatus = 'healthy';
  const errDegrading =
    errorRateDeltaRatio !== null &&
    errorRateDeltaRatio >= 1.75 &&
    (recentErrorRate ?? 0) >= 0.5;
  const p95Degrading =
    latencyDeltaRatio !== null &&
    latencyDeltaRatio >= 1.75 &&
    recentAvgP95Ms !== null &&
    baselineAvgP95Ms !== null &&
    recentAvgP95Ms - baselineAvgP95Ms >= 100;

  if (errDegrading || p95Degrading) {
    status = 'degrading';
  } else if (
    (errorRateDeltaRatio !== null && errorRateDeltaRatio >= 1.3) ||
    (latencyDeltaRatio !== null && latencyDeltaRatio >= 1.3) ||
    (avgP95Ms !== null && avgP95Ms >= 750) ||
    errorRate >= 0.9
  ) {
    status = 'watch';
  }

  return {
    service,
    region: sortedWindow[0]?.region ?? sortedTrend[0]?.region ?? 'unknown',
    daysCount: sortedWindow.length,
    requests,
    errors,
    errorRate,
    avgP95Ms,
    maxP95Ms,
    latestP95Ms,
    totalCostUsd,
    costPer1kRequests,
    status,
    errorRateDeltaRatio,
    latencyDeltaRatio,
    recentErrorRate,
    baselineErrorRate,
    recentAvgP95Ms,
    baselineAvgP95Ms,
  };
}

function buildAlerts(
  allServicesInDateWindow: ServiceSummary[],
  dataQuality: DataQualitySummary,
): OperationalAlert[] {
  const alerts: OperationalAlert[] = [];

  const degrading = allServicesInDateWindow
    .filter((s) => s.status === 'degrading')
    .sort(
      (a, b) =>
        (b.errorRateDeltaRatio ?? 0) +
        (b.latencyDeltaRatio ?? 0) -
        ((a.errorRateDeltaRatio ?? 0) + (a.latencyDeltaRatio ?? 0)),
    );

  for (const svc of degrading) {
    const errText =
      svc.errorRateDeltaRatio !== null &&
      svc.recentErrorRate !== null &&
      svc.baselineErrorRate !== null
        ? `error rate surged ${svc.errorRateDeltaRatio.toFixed(1)}× (${svc.baselineErrorRate.toFixed(2)}% baseline → ${svc.recentErrorRate.toFixed(2)}% last 7d)`
        : `error rate elevated at ${svc.errorRate.toFixed(2)}%`;

    const p95Text =
      svc.latencyDeltaRatio !== null &&
      svc.recentAvgP95Ms !== null &&
      svc.baselineAvgP95Ms !== null
        ? `p95 latency rose ${svc.latencyDeltaRatio.toFixed(1)}× (${svc.baselineAvgP95Ms} ms → ${svc.recentAvgP95Ms} ms, peaking at ${svc.maxP95Ms ?? svc.recentAvgP95Ms} ms)`
        : '';

    alerts.push({
      id: `degrading-${svc.service}`,
      severity: 'critical',
      service: svc.service,
      title: `${svc.service} is actively degrading`,
      summary: `${errText}${p95Text ? `; ${p95Text}` : ''}.`,
      recommendation: `Inspect recent deployments and ${svc.region} capacity for ${svc.service} before peak weekday traffic.`,
      metricBadge: `${svc.errorRateDeltaRatio?.toFixed(1) ?? svc.latencyDeltaRatio?.toFixed(1) ?? '!' }× worse`,
    });
  }

  // Flag high unit-cost outlier (>= 3x median cost per 1k requests across services)
  if (allServicesInDateWindow.length >= 3) {
    const unitCosts = allServicesInDateWindow
      .map((s) => s.costPer1kRequests)
      .filter((c) => c > 0)
      .sort((a, b) => a - b);
    const medianUnitCost = unitCosts[Math.floor(unitCosts.length / 2)] ?? 0;
    const costOutlier = [...allServicesInDateWindow]
      .filter((s) => medianUnitCost > 0 && s.costPer1kRequests >= medianUnitCost * 3)
      .sort((a, b) => b.costPer1kRequests - a.costPer1kRequests)[0];

    if (costOutlier) {
      const ratio = round(costOutlier.costPer1kRequests / medianUnitCost, 1);
      alerts.push({
        id: `cost-outlier-${costOutlier.service}`,
        severity: 'warning',
        service: costOutlier.service,
        title: `${costOutlier.service} has the highest unit cost (${ratio}× fleet median)`,
        summary: `Costs $${costOutlier.costPer1kRequests.toFixed(2)} per 1k requests with ${costOutlier.avgP95Ms ?? 'N/A'} ms average p95 latency across ${costOutlier.requests.toLocaleString()} requests.`,
        recommendation: `Review query batching, caching, or instance sizing on ${costOutlier.service} (${costOutlier.region}).`,
        metricBadge: `$${costOutlier.costPer1kRequests.toFixed(2)}/1k req`,
      });
    }
  }

  const totalFixed =
    dataQuality.duplicatesRemoved +
    dataQuality.serviceNamesRepaired +
    dataQuality.negativeCostsCorrected +
    dataQuality.missingLatencyPoints;

  if (totalFixed > 0) {
    alerts.push({
      id: 'data-quality-audit',
      severity: 'info',
      service: 'all',
      title: `${totalFixed} dataset rough edges automatically handled`,
      summary: `Removed ${dataQuality.duplicatesRemoved} duplicate, repaired ${dataQuality.serviceNamesRepaired} mislabelled service row, inverted ${dataQuality.negativeCostsCorrected} negative cost, and preserved ${dataQuality.missingLatencyPoints} null p95 points.`,
      recommendation: 'Open the Data Quality Audit drawer below to inspect each raw-to-clean fix.',
      metricBadge: `${dataQuality.cleanRecordCount}/${dataQuality.rawRecordCount} clean rows`,
    });
  }

  return alerts;
}

function computeDailySeries(records: CleanedUsageRecord[]): DailyAggregate[] {
  const byDate = new Map<string, CleanedUsageRecord[]>();
  for (const r of records) {
    const list = byDate.get(r.date) ?? [];
    list.push(r);
    byDate.set(r.date, list);
  }

  return [...byDate.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, rows]) => {
      const requests = rows.reduce((s, r) => s + r.requests, 0);
      const errors = rows.reduce((s, r) => s + r.errors, 0);
      const costUsd = round(
        rows.reduce((s, r) => s + r.cost_usd, 0),
        2,
      );
      return {
        date,
        requests,
        errors,
        errorRate: requests > 0 ? round((errors / requests) * 100, 3) : 0,
        avgP95Ms: computeWeightedP95(rows),
        costUsd,
      };
    });
}

function computeKpis(
  records: CleanedUsageRecord[],
  services: ServiceSummary[],
): DashboardKpis {
  const totalRequests = records.reduce((s, r) => s + r.requests, 0);
  const totalErrors = records.reduce((s, r) => s + r.errors, 0);
  const overallErrorRate =
    totalRequests > 0 ? round((totalErrors / totalRequests) * 100, 3) : 0;
  const weightedAvgP95Ms = computeWeightedP95(records);

  const latencyRows = records.filter(
    (r): r is CleanedUsageRecord & { p95_ms: number } => r.p95_ms !== null,
  );
  let peakP95Ms: number | null = null;
  let peakP95Service: string | null = null;
  for (const r of latencyRows) {
    if (peakP95Ms === null || r.p95_ms > peakP95Ms) {
      peakP95Ms = r.p95_ms;
      peakP95Service = r.service;
    }
  }

  const totalCostUsd = round(
    records.reduce((s, r) => s + r.cost_usd, 0),
    2,
  );
  const distinctDays = new Set(records.map((r) => r.date)).size;
  const avgDailyCostUsd =
    distinctDays > 0 ? round(totalCostUsd / distinctDays, 2) : 0;
  const costPer1kRequests =
    totalRequests > 0 ? round((totalCostUsd / totalRequests) * 1000, 3) : 0;
  const degradingServiceCount = services.filter(
    (s) => s.status === 'degrading',
  ).length;

  return {
    totalRequests,
    totalErrors,
    overallErrorRate,
    weightedAvgP95Ms,
    peakP95Ms,
    peakP95Service,
    totalCostUsd,
    avgDailyCostUsd,
    costPer1kRequests,
    degradingServiceCount,
  };
}

export function buildDashboardResponse(
  allCleanRecords: CleanedUsageRecord[],
  dataQuality: DataQualitySummary,
  filters: DashboardFilterOptions = {},
): DashboardResponse {
  const allServices = [...new Set(allCleanRecords.map((r) => r.service))].sort();
  const allRegions = [...new Set(allCleanRecords.map((r) => r.region))].sort();
  const allDates = [...new Set(allCleanRecords.map((r) => r.date))].sort();
  const minDate = allDates[0] ?? '';
  const maxDate = allDates[allDates.length - 1] ?? '';

  const serviceFilter = (filters.service ?? 'all').trim().toLowerCase() || 'all';
  const fromFilter = (filters.from ?? minDate).trim() || minDate;
  const toFilter = (filters.to ?? maxDate).trim() || maxDate;
  const queryFilter = (filters.q ?? '').trim().toLowerCase();

  // Apply date range first so per-service summaries reflect the chosen window
  const dateFilteredRecords = allCleanRecords.filter(
    (r) =>
      (!fromFilter || r.date >= fromFilter) && (!toFilter || r.date <= toFilter),
  );

  const byServiceAllTime = new Map<string, CleanedUsageRecord[]>();
  for (const r of allCleanRecords) {
    const list = byServiceAllTime.get(r.service) ?? [];
    list.push(r);
    byServiceAllTime.set(r.service, list);
  }

  const byServiceInWindow = new Map<string, CleanedUsageRecord[]>();
  for (const r of dateFilteredRecords) {
    const list = byServiceInWindow.get(r.service) ?? [];
    list.push(r);
    byServiceInWindow.set(r.service, list);
  }

  // Summarize every service present in the date window using window rows when >= 10 days, else full trend
  const allServicesSummary: ServiceSummary[] = [...byServiceInWindow.entries()]
    .map(([svc, winRows]) => {
      const trendSource =
        winRows.length >= 10 ? winRows : (byServiceAllTime.get(svc) ?? winRows);
      return summarizeService(svc, winRows, trendSource);
    })
    .sort((a, b) => {
      const rank = { degrading: 0, watch: 1, healthy: 2 };
      if (rank[a.status] !== rank[b.status]) {
        return rank[a.status] - rank[b.status];
      }
      return b.errorRate - a.errorRate;
    });

  const summaryByService = new Map(
    allServicesSummary.map((s) => [s.service, s]),
  );

  const matchingServices = allServicesSummary.filter((summary) => {
    if (serviceFilter !== 'all' && summary.service !== serviceFilter) {
      return false;
    }
    if (!queryFilter) return true;
    const haystack =
      `${summary.service} ${summary.region} ${summary.status}`.toLowerCase();
    return haystack.includes(queryFilter);
  });

  const matchingServiceSet = new Set(matchingServices.map((s) => s.service));

  const filteredRecords = dateFilteredRecords.filter((r) => {
    if (serviceFilter !== 'all' && r.service !== serviceFilter) return false;
    if (!queryFilter) return true;
    const svcStatus = summaryByService.get(r.service)?.status ?? '';
    const haystack = `${r.service} ${r.region} ${r.date} ${svcStatus} ${r.anomalies.join(' ')}`.toLowerCase();
    return haystack.includes(queryFilter) || matchingServiceSet.has(r.service);
  });

  const alerts = buildAlerts(allServicesSummary, dataQuality);
  const kpis = computeKpis(filteredRecords, matchingServices);
  const dailySeries = computeDailySeries(filteredRecords);

  return {
    meta: {
      rawCount: dataQuality.rawRecordCount,
      cleanCount: dataQuality.cleanRecordCount,
      filteredCount: filteredRecords.length,
      services: allServices,
      regions: allRegions,
      minDate,
      maxDate,
      appliedFilters: {
        service: serviceFilter,
        from: fromFilter,
        to: toFilter,
        q: queryFilter,
      },
    },
    kpis,
    alerts,
    services: matchingServices,
    dailySeries,
    records: filteredRecords,
    dataQuality,
  };
}

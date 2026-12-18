export interface RawUsageRecord {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  p95_ms: number | null;
  cost_usd: number;
}

export interface CleanedUsageRecord {
  date: string;
  service: string;
  region: string;
  requests: number;
  errors: number;
  error_rate: number;
  p95_ms: number | null;
  cost_usd: number;
  cost_per_1k_requests: number;
  anomalies: string[];
}

export type AnomalyCategory =
  | 'exact_duplicate'
  | 'misattributed_service'
  | 'service_case_normalized'
  | 'negative_cost'
  | 'missing_latency';

export interface DataQualityIssue {
  id: string;
  category: AnomalyCategory;
  date: string;
  rawService: string;
  resolvedService: string | null;
  action: string;
  details: string;
}

export interface DataQualitySummary {
  rawRecordCount: number;
  cleanRecordCount: number;
  duplicatesRemoved: number;
  serviceNamesRepaired: number;
  negativeCostsCorrected: number;
  missingLatencyPoints: number;
  issues: DataQualityIssue[];
}

export type ServiceHealthStatus = 'degrading' | 'watch' | 'healthy';

export interface ServiceSummary {
  service: string;
  region: string;
  daysCount: number;
  requests: number;
  errors: number;
  errorRate: number;
  avgP95Ms: number | null;
  maxP95Ms: number | null;
  latestP95Ms: number | null;
  totalCostUsd: number;
  costPer1kRequests: number;
  status: ServiceHealthStatus;
  errorRateDeltaRatio: number | null;
  latencyDeltaRatio: number | null;
  recentErrorRate: number | null;
  baselineErrorRate: number | null;
  recentAvgP95Ms: number | null;
  baselineAvgP95Ms: number | null;
}

export interface OperationalAlert {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  service: string;
  title: string;
  summary: string;
  recommendation: string;
  metricBadge: string;
}

export interface DailyAggregate {
  date: string;
  requests: number;
  errors: number;
  errorRate: number;
  avgP95Ms: number | null;
  costUsd: number;
}

export interface DashboardKpis {
  totalRequests: number;
  totalErrors: number;
  overallErrorRate: number;
  weightedAvgP95Ms: number | null;
  peakP95Ms: number | null;
  peakP95Service: string | null;
  totalCostUsd: number;
  avgDailyCostUsd: number;
  costPer1kRequests: number;
  degradingServiceCount: number;
}

export interface DashboardResponse {
  meta: {
    rawCount: number;
    cleanCount: number;
    filteredCount: number;
    services: string[];
    regions: string[];
    minDate: string;
    maxDate: string;
    appliedFilters: {
      service: string;
      from: string;
      to: string;
      q: string;
    };
  };
  kpis: DashboardKpis;
  alerts: OperationalAlert[];
  services: ServiceSummary[];
  dailySeries: DailyAggregate[];
  records: CleanedUsageRecord[];
  dataQuality: DataQualitySummary;
}

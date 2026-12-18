import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock,
  DollarSign,
  Info,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
} from 'lucide-react';
import { DataQualityPanel } from './components/DataQualityPanel.js';
import { ServiceTable } from './components/ServiceTable.js';
import { TrendChart } from './components/TrendChart.js';
import type { DashboardResponse } from './types.js';

type SecondaryMetric = 'latency' | 'cost' | 'requests';

function formatCompact(n: number): string {
  return new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 2,
  }).format(n);
}

function shiftDate(isoDate: string, deltaDays: number): string {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + deltaDays);
  return date.toISOString().slice(0, 10);
}

export function App() {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedService, setSelectedService] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [secondaryMetric, setSecondaryMetric] =
    useState<SecondaryMetric>('latency');
  const [auditOpen, setAuditOpen] = useState(false);
  const [showAllRows, setShowAllRows] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (selectedService !== 'all') params.set('service', selectedService);
        if (fromDate) params.set('from', fromDate);
        if (toDate) params.set('to', toDate);
        if (debouncedSearch) params.set('q', debouncedSearch);

        const res = await fetch(`/api/dashboard?${params.toString()}`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`API returned ${res.status}`);
        }
        const json = (await res.json()) as DashboardResponse;
        setData(json);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError((err as Error).message || 'Failed to load dashboard data');
        }
      } finally {
        setLoading(false);
      }
    }
    load();
    return () => controller.abort();
  }, [selectedService, fromDate, toDate, debouncedSearch]);

  const minDate = data?.meta.minDate ?? '2026-10-01';
  const maxDate = data?.meta.maxDate ?? '2026-10-30';
  const effectiveFrom = fromDate || minDate;
  const effectiveTo = toDate || maxDate;

  const serviceStatusMap = useMemo(() => {
    const map = new Map<string, 'degrading' | 'watch' | 'healthy'>();
    for (const s of data?.services ?? []) {
      map.set(s.service, s.status);
    }
    return map;
  }, [data]);

  const applyDatePreset = (from: string, to: string) => {
    setFromDate(from);
    setToDate(to);
  };

  const resetFilters = () => {
    setSelectedService('all');
    setFromDate('');
    setToDate('');
    setSearchInput('');
    setDebouncedSearch('');
  };

  const hasCustomFilters =
    selectedService !== 'all' ||
    Boolean(fromDate) ||
    Boolean(toDate) ||
    Boolean(searchInput);

  const errorChartPoints = useMemo(
    () =>
      (data?.dailySeries ?? []).map((d) => ({
        date: d.date,
        value: d.errorRate,
        secondary: `${formatCompact(d.errors)} / ${formatCompact(d.requests)} req`,
      })),
    [data],
  );

  const secondaryChartConfig = useMemo(() => {
    const series = data?.dailySeries ?? [];
    if (secondaryMetric === 'cost') {
      return {
        title: 'Daily Cloud Spend ($)',
        subtitle:
          selectedService === 'all'
            ? 'Combined daily cost across matching services'
            : `Daily cost for ${selectedService}`,
        color: '#4338ca',
        unitLabel: 'USD',
        formatValue: (v: number) => `$${v.toFixed(0)}`,
        points: series.map((d) => ({
          date: d.date,
          value: d.costUsd,
          secondary: `${formatCompact(d.requests)} req`,
        })),
      };
    }
    if (secondaryMetric === 'requests') {
      return {
        title: 'Daily Request Volume',
        subtitle: 'Weekday peaks vs weekend traffic dips',
        color: '#0284c7',
        unitLabel: 'req',
        formatValue: (v: number) => formatCompact(v),
        points: series.map((d) => ({
          date: d.date,
          value: d.requests,
          secondary: `$${d.costUsd.toFixed(2)}`,
        })),
      };
    }
    return {
      title: 'Weighted p95 Latency (ms)',
      subtitle: 'Missing raw metrics preserved as gaps (never zero-filled)',
      color: '#d97706',
      unitLabel: 'ms',
      formatValue: (v: number) => `${Math.round(v)}`,
      points: series.map((d) => ({
        date: d.date,
        value: d.avgP95Ms,
        secondary: `${d.errorRate.toFixed(2)}% err`,
      })),
    };
  }, [data, secondaryMetric, selectedService]);

  const sortedRecords = useMemo(
    () =>
      [...(data?.records ?? [])].sort((a, b) =>
        a.date === b.date
          ? a.service.localeCompare(b.service)
          : b.date.localeCompare(a.date),
      ),
    [data],
  );

  const visibleRecords = showAllRows ? sortedRecords : sortedRecords.slice(0, 24);

  if (error) {
    return (
      <main className="app-shell">
        <div className="card">
          <h2>Unable to load operations telemetry</h2>
          <p>{error}</p>
          <button type="button" className="btn btn-primary" onClick={resetFilters}>
            Retry
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <div className="eyebrow">
            <Activity size={14} />
            Morning Operations Triage
          </div>
          <h1>Service Usage &amp; Health Dashboard</h1>
          <p className="subtitle">
            {data
              ? `${data.meta.services.length} services · ${effectiveFrom} to ${effectiveTo} · ${data.meta.filteredCount} daily records shown`
              : 'Loading 30-day usage telemetry...'}
          </p>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn"
            onClick={() => {
              setAuditOpen(true);
              document
                .getElementById('data-quality-audit')
                ?.scrollIntoView({ behavior: 'smooth' });
            }}
          >
            <ShieldCheck size={15} color="#047857" />
            Data Hygiene ({data?.dataQuality.issues.length ?? 0} fixes)
          </button>
        </div>
      </header>

      {data && data.alerts.length > 0 && (
        <section className="alerts-grid" aria-label="Automated morning insights">
          {data.alerts.map((alert) => (
            <article
              key={alert.id}
              className={`alert-card alert-${alert.severity}`}
            >
              <div>
                <div className="alert-header">
                  <div className="alert-title-wrap">
                    {alert.severity === 'critical' ? (
                      <AlertTriangle size={16} />
                    ) : alert.severity === 'warning' ? (
                      <DollarSign size={16} />
                    ) : (
                      <Info size={16} />
                    )}
                    <span>{alert.title}</span>
                  </div>
                  <span className="alert-badge tabular">{alert.metricBadge}</span>
                </div>
                <p className="alert-summary" style={{ marginTop: 6 }}>
                  {alert.summary}
                </p>
              </div>

              <div className="alert-footer">
                <span>{alert.recommendation}</span>
                {alert.service !== 'all' ? (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setSelectedService(alert.service)}
                  >
                    Inspect {alert.service}
                    <ArrowRight size={13} />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => {
                      setAuditOpen(true);
                      document
                        .getElementById('data-quality-audit')
                        ?.scrollIntoView({ behavior: 'smooth' });
                    }}
                  >
                    View audit
                    <ArrowRight size={13} />
                  </button>
                )}
              </div>
            </article>
          ))}
        </section>
      )}

      <section className="filter-panel" aria-label="Filters">
        <div className="filter-controls">
          <div className="control-group">
            <div className="search-box">
              <Search size={15} />
              <input
                type="search"
                className="input input-search"
                placeholder="Search service, region, status..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                aria-label="Search service, region, or status"
              />
            </div>

            <label style={{ fontSize: 12, color: '#64748b' }}>
              From{' '}
              <input
                type="date"
                className="input"
                value={effectiveFrom}
                min={minDate}
                max={effectiveTo}
                onChange={(e) => setFromDate(e.target.value)}
              />
            </label>

            <label style={{ fontSize: 12, color: '#64748b' }}>
              To{' '}
              <input
                type="date"
                className="input"
                value={effectiveTo}
                min={effectiveFrom}
                max={maxDate}
                onChange={(e) => setToDate(e.target.value)}
              />
            </label>
          </div>

          <div className="preset-group">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => applyDatePreset(minDate, maxDate)}
            >
              Full 30d
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => applyDatePreset(shiftDate(maxDate, -13), maxDate)}
            >
              Last 14d
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => applyDatePreset(shiftDate(maxDate, -6), maxDate)}
            >
              Last 7d
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => applyDatePreset('2026-10-21', maxDate)}
            >
              Oct 21–30 Shift
            </button>
            {hasCustomFilters && (
              <button
                type="button"
                className="btn btn-sm"
                onClick={resetFilters}
              >
                <RotateCcw size={13} />
                Reset
              </button>
            )}
          </div>
        </div>

        <div className="pill-row">
          <button
            type="button"
            className={`pill ${selectedService === 'all' ? 'active' : ''}`}
            onClick={() => setSelectedService('all')}
          >
            <Server size={12} />
            All Services ({data?.meta.services.length ?? 8})
          </button>

          {(data?.meta.services ?? []).map((svc) => {
            const status = serviceStatusMap.get(svc) ?? 'healthy';
            return (
              <button
                key={svc}
                type="button"
                className={`pill ${selectedService === svc ? 'active' : ''}`}
                onClick={() =>
                  setSelectedService(selectedService === svc ? 'all' : svc)
                }
              >
                <span className={`dot dot-${status}`} />
                {svc}
              </button>
            );
          })}
        </div>
      </section>

      {data && (
        <div className="section-stack" style={{ opacity: loading ? 0.72 : 1 }}>
          <section className="kpi-grid" aria-label="Headline metrics">
            <article className="kpi-card">
              <div className="kpi-label">
                <span>Error Rate &amp; Risk</span>
                <AlertTriangle size={15} color="#dc2626" />
              </div>
              <div
                className={`kpi-value tabular ${
                  data.kpis.degradingServiceCount > 0 ? 'danger' : ''
                }`}
              >
                {data.kpis.overallErrorRate.toFixed(2)}%
              </div>
              <div className="kpi-sub tabular">
                {formatCompact(data.kpis.totalErrors)} errors ·{' '}
                <strong>
                  {data.kpis.degradingServiceCount === 0
                    ? '0 services degrading'
                    : `${data.kpis.degradingServiceCount} service degrading`}
                </strong>
              </div>
            </article>

            <article className="kpi-card">
              <div className="kpi-label">
                <span>Latency (Weighted p95)</span>
                <Clock size={15} color="#d97706" />
              </div>
              <div className="kpi-value tabular">
                {data.kpis.weightedAvgP95Ms !== null
                  ? `${data.kpis.weightedAvgP95Ms} ms`
                  : 'N/A'}
              </div>
              <div className="kpi-sub tabular">
                Peak:{' '}
                <strong>
                  {data.kpis.peakP95Ms !== null
                    ? `${data.kpis.peakP95Ms} ms (${data.kpis.peakP95Service})`
                    : 'N/A'}
                </strong>
              </div>
            </article>

            <article className="kpi-card">
              <div className="kpi-label">
                <span>Total Spend &amp; Efficiency</span>
                <DollarSign size={15} color="#4338ca" />
              </div>
              <div className="kpi-value tabular">
                $
                {data.kpis.totalCostUsd.toLocaleString('en-US', {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </div>
              <div className="kpi-sub tabular">
                ${data.kpis.avgDailyCostUsd.toFixed(2)}/day ·{' '}
                <strong>${data.kpis.costPer1kRequests.toFixed(2)} / 1k req</strong>
              </div>
            </article>

            <article className="kpi-card">
              <div className="kpi-label">
                <span>Total Request Volume</span>
                <Activity size={15} color="#0284c7" />
              </div>
              <div className="kpi-value tabular">
                {formatCompact(data.kpis.totalRequests)}
              </div>
              <div className="kpi-sub tabular">
                Across {data.services.length} service
                {data.services.length === 1 ? '' : 's'} ·{' '}
                {data.dailySeries.length} day
                {data.dailySeries.length === 1 ? '' : 's'}
              </div>
            </article>
          </section>

          <section className="charts-grid" aria-label="Time-series trends">
            <TrendChart
              title="Daily Error Rate (%)"
              subtitle={
                selectedService === 'all'
                  ? 'Fleet-wide error ratio (watch sharp rise starting Oct 21)'
                  : `Daily error percentage for ${selectedService}`
              }
              points={errorChartPoints}
              color="#dc2626"
              unitLabel="%"
              formatValue={(v) => v.toFixed(2)}
            />

            <TrendChart
              title={secondaryChartConfig.title}
              subtitle={secondaryChartConfig.subtitle}
              points={secondaryChartConfig.points}
              color={secondaryChartConfig.color}
              unitLabel={secondaryChartConfig.unitLabel}
              formatValue={secondaryChartConfig.formatValue}
              headerRight={
                <div className="preset-group">
                  <button
                    type="button"
                    className={`pill ${secondaryMetric === 'latency' ? 'active' : ''}`}
                    onClick={() => setSecondaryMetric('latency')}
                  >
                    p95 Latency
                  </button>
                  <button
                    type="button"
                    className={`pill ${secondaryMetric === 'cost' ? 'active' : ''}`}
                    onClick={() => setSecondaryMetric('cost')}
                  >
                    Spend ($)
                  </button>
                  <button
                    type="button"
                    className={`pill ${secondaryMetric === 'requests' ? 'active' : ''}`}
                    onClick={() => setSecondaryMetric('requests')}
                  >
                    Traffic
                  </button>
                </div>
              }
            />
          </section>

          <ServiceTable
            services={data.services}
            selectedService={selectedService}
            onSelectService={setSelectedService}
          />

          <DataQualityPanel
            dataQuality={data.dataQuality}
            isOpen={auditOpen}
            onToggle={() => setAuditOpen((v) => !v)}
          />

          <section className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Daily Telemetry Log</h3>
                <p className="card-subtitle">
                  Showing {visibleRecords.length} of {sortedRecords.length} cleaned
                  records (newest first)
                </p>
              </div>
              {sortedRecords.length > 24 && (
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => setShowAllRows((v) => !v)}
                >
                  {showAllRows
                    ? 'Show latest 24 rows'
                    : `Show all ${sortedRecords.length} rows`}
                </button>
              )}
            </div>

            {visibleRecords.length === 0 ? (
              <div className="empty-state">No records match the current filters.</div>
            ) : (
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Service</th>
                      <th>Region</th>
                      <th className="num">Requests</th>
                      <th className="num">Errors</th>
                      <th className="num">Error %</th>
                      <th className="num">p95 (ms)</th>
                      <th className="num">Cost ($)</th>
                      <th>Data Notes</th>
                    </tr>
                  </thead>
                  <tbody className="tabular">
                    {visibleRecords.map((row) => (
                      <tr key={`${row.date}-${row.service}`}>
                        <td>{row.date}</td>
                        <td style={{ fontWeight: 600 }}>{row.service}</td>
                        <td>
                          <span className="region-tag">{row.region}</span>
                        </td>
                        <td className="num">{row.requests.toLocaleString()}</td>
                        <td className="num">{row.errors.toLocaleString()}</td>
                        <td className="num">{row.error_rate.toFixed(2)}%</td>
                        <td className="num">
                          {row.p95_ms !== null ? `${row.p95_ms} ms` : 'N/A'}
                        </td>
                        <td className="num">${row.cost_usd.toFixed(2)}</td>
                        <td>
                          {row.anomalies.length === 0 ? (
                            <span style={{ color: '#94a3b8' }}>—</span>
                          ) : (
                            row.anomalies.map((tag) => (
                              <span key={tag} className="anomaly-tag">
                                {tag}
                              </span>
                            ))
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </main>
  );
}

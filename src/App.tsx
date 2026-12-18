import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Clock,
  DollarSign,
  Info,
  Layers,
  Moon,
  RotateCcw,
  Search,
  Server,
  ShieldCheck,
  Sun,
  Terminal,
} from 'lucide-react';
import { DataQualityDrawer } from './components/DataQualityDrawer.js';
import { ServiceTable } from './components/ServiceTable.js';
import { Sparkline } from './components/Sparkline.js';
import { TrendChart } from './components/TrendChart.js';
import type { DashboardResponse, ServiceSummary } from './types.js';

type SecondaryMetric = 'latency' | 'cost' | 'requests';
type ThemeMode = 'dark' | 'light';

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
  const [fleetServices, setFleetServices] = useState<ServiceSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedService, setSelectedService] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [secondaryMetric, setSecondaryMetric] =
    useState<SecondaryMetric>('latency');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [showAllRows, setShowAllRows] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = window.localStorage.getItem('ops-theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    window.localStorage.setItem('ops-theme', theme);
  }, [theme]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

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
        if (selectedService === 'all' && !debouncedSearch) {
          setFleetServices(json.services);
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setError((err as Error).message || 'Failed to load telemetry');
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

  const railServices = useMemo(() => {
    if (fleetServices.length > 0) return fleetServices;
    return data?.services ?? [];
  }, [fleetServices, data]);

  const activeServiceSummary = useMemo(
    () => railServices.find((s) => s.service === selectedService) ?? null,
    [railServices, selectedService],
  );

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

  const activePreset = useMemo(() => {
    if (!fromDate && !toDate) return '30d';
    if (fromDate === minDate && toDate === maxDate) return '30d';
    if (fromDate === shiftDate(maxDate, -13) && toDate === maxDate) return '14d';
    if (fromDate === shiftDate(maxDate, -6) && toDate === maxDate) return '7d';
    if (fromDate === '2026-10-21' && toDate === maxDate) return 'incident';
    return 'custom';
  }, [fromDate, toDate, minDate, maxDate]);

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
            : `Daily cloud cost for ${selectedService}`,
        color: '#818cf8',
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
        color: '#38bdf8',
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
      color: '#f59e0b',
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
      <div className="console-layout">
        <main className="workspace" style={{ padding: 24 }}>
          <div className="panel">
            <h2 className="panel-title">Unable to load operations telemetry</h2>
            <p className="panel-sub" style={{ marginBottom: 12 }}>
              {error}
            </p>
            <button type="button" className="btn" onClick={resetFilters}>
              Retry
            </button>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="console-layout">
      <aside className="rail" aria-label="Service navigation">
        <div className="rail-top">
          <div className="brand-lockup">
            <div className="brand-mark">
              <Terminal size={15} />
            </div>
            <div>
              <div className="brand-title">Ops Console</div>
              <div className="brand-sub">
                <span className="live-dot" />
                30d Telemetry · {data?.meta.cleanCount ?? 240} rows
              </div>
            </div>
          </div>

          <div>
            <div className="rail-section-label">Workspace</div>
            <nav className="rail-nav">
              <button
                type="button"
                className={`rail-item ${selectedService === 'all' ? 'active' : ''}`}
                onClick={() => setSelectedService('all')}
              >
                <span className="rail-item-left">
                  <Layers size={14} />
                  <span className="rail-item-name">Fleet Overview</span>
                </span>
                <span className="rail-meta">{railServices.length}</span>
              </button>
            </nav>
          </div>

          <div>
            <div className="rail-section-label">Services</div>
            <nav className="rail-nav">
              {railServices.map((svc) => {
                const isActive = selectedService === svc.service;
                return (
                  <button
                    key={svc.service}
                    type="button"
                    className={`rail-item ${isActive ? 'active' : ''}`}
                    onClick={() =>
                      setSelectedService(isActive ? 'all' : svc.service)
                    }
                  >
                    <span className="rail-item-left">
                      <span className={`dot dot-${svc.status}`} />
                      <span className="rail-item-name">{svc.service}</span>
                    </span>
                    <span className="rail-meta">
                      {svc.errorRate.toFixed(2)}%
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>
        </div>

        <div className="rail-footer">
          <button
            type="button"
            className="hygiene-pill-btn"
            onClick={() => setDrawerOpen(true)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
              <ShieldCheck size={14} color="var(--healthy)" />
              <span>Data Hygiene</span>
            </span>
            <span className="mono" style={{ color: 'var(--text-muted)' }}>
              {data?.dataQuality.issues.length ?? 5} fixes
            </span>
          </button>
        </div>
      </aside>

      <div className="workspace">
        <header className="command-bar">
          <div className="breadcrumbs">
            <span className="crumb-muted">Morning Triage</span>
            <span className="crumb-sep">/</span>
            <span className="crumb-active">
              {selectedService === 'all' ? (
                'All Services'
              ) : (
                <>
                  <span
                    className={`dot dot-${activeServiceSummary?.status ?? 'healthy'}`}
                  />
                  {selectedService}
                </>
              )}
            </span>
          </div>

          <div className="command-controls">
            <div className="search-wrap">
              <Search size={13} className="search-icon" />
              <input
                ref={searchInputRef}
                type="search"
                className="input input-search"
                placeholder="Filter service, region, status..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                aria-label="Search service, region, or status"
              />
              {!searchInput && <span className="kbd-hint">/</span>}
            </div>

            <div className="segmented" role="group" aria-label="Date range presets">
              <button
                type="button"
                className={`seg-btn ${activePreset === '30d' ? 'active' : ''}`}
                onClick={() => applyDatePreset(minDate, maxDate)}
              >
                30d
              </button>
              <button
                type="button"
                className={`seg-btn ${activePreset === '14d' ? 'active' : ''}`}
                onClick={() => applyDatePreset(shiftDate(maxDate, -13), maxDate)}
              >
                14d
              </button>
              <button
                type="button"
                className={`seg-btn ${activePreset === '7d' ? 'active' : ''}`}
                onClick={() => applyDatePreset(shiftDate(maxDate, -6), maxDate)}
              >
                7d
              </button>
              <button
                type="button"
                className={`seg-btn ${activePreset === 'incident' ? 'active' : ''}`}
                onClick={() => applyDatePreset('2026-10-21', maxDate)}
              >
                Oct 21–30
              </button>
            </div>

            <input
              type="date"
              className="input input-date"
              aria-label="From date"
              value={effectiveFrom}
              min={minDate}
              max={effectiveTo}
              onChange={(e) => setFromDate(e.target.value)}
            />
            <input
              type="date"
              className="input input-date"
              aria-label="To date"
              value={effectiveTo}
              min={effectiveFrom}
              max={maxDate}
              onChange={(e) => setToDate(e.target.value)}
            />

            {hasCustomFilters && (
              <button
                type="button"
                className="btn"
                onClick={resetFilters}
                title="Reset all filters"
              >
                <RotateCcw size={13} />
                Reset
              </button>
            )}

            <button
              type="button"
              className="btn btn-icon"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
            </button>
          </div>
        </header>

        <main className="canvas-body" style={{ opacity: loading ? 0.72 : 1 }}>
          <div className="mobile-services">
            <button
              type="button"
              className={`btn btn-sm`}
              style={
                selectedService === 'all'
                  ? {
                      background: 'var(--bg-active)',
                      borderColor: 'var(--accent)',
                    }
                  : undefined
              }
              onClick={() => setSelectedService('all')}
            >
              <Server size={12} />
              All ({railServices.length})
            </button>
            {railServices.map((svc) => (
              <button
                key={svc.service}
                type="button"
                className="btn btn-sm"
                style={
                  selectedService === svc.service
                    ? {
                        background: 'var(--bg-active)',
                        borderColor: 'var(--accent)',
                      }
                    : undefined
                }
                onClick={() =>
                  setSelectedService(
                    selectedService === svc.service ? 'all' : svc.service,
                  )
                }
              >
                <span className={`dot dot-${svc.status}`} />
                {svc.service}
              </button>
            ))}
          </div>

          {data && data.alerts.length > 0 && (
            <section
              className="alerts-strip animate-in"
              aria-label="Automated morning insights"
            >
              {data.alerts.map((alert) => (
                <article
                  key={alert.id}
                  className={`alert-tile ${alert.severity}`}
                >
                  <div>
                    <div className="alert-top">
                      <div className="alert-head">
                        {alert.severity === 'critical' ? (
                          <AlertTriangle size={15} />
                        ) : alert.severity === 'warning' ? (
                          <DollarSign size={15} />
                        ) : (
                          <Info size={15} />
                        )}
                        <span>{alert.title}</span>
                      </div>
                      <span className="alert-chip">{alert.metricBadge}</span>
                    </div>
                    <p className="alert-desc">{alert.summary}</p>
                  </div>

                  <div className="alert-bottom">
                    <span>{alert.recommendation}</span>
                    {alert.service !== 'all' ? (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setSelectedService(alert.service)}
                      >
                        Inspect {alert.service}
                        <ArrowRight size={12} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setDrawerOpen(true)}
                      >
                        Open Audit
                        <ArrowRight size={12} />
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </section>
          )}

          {data && (
            <>
              <section
                className="kpi-strip animate-in"
                aria-label="Headline metrics"
              >
                <article
                  className={`kpi-tile ${
                    data.kpis.degradingServiceCount > 0 ? 'has-risk' : ''
                  }`}
                >
                  <div className="kpi-head">
                    <span className="kpi-label">Error Rate &amp; Risk</span>
                    <AlertTriangle size={14} color="var(--critical)" />
                  </div>
                  <div className="kpi-body">
                    <div
                      className={`kpi-number ${
                        data.kpis.degradingServiceCount > 0 ? 'danger' : ''
                      }`}
                    >
                      {data.kpis.overallErrorRate.toFixed(2)}%
                    </div>
                    <Sparkline
                      values={data.dailySeries.map((d) => d.errorRate)}
                      color="var(--critical)"
                    />
                  </div>
                  <div className="kpi-foot">
                    <span>{formatCompact(data.kpis.totalErrors)} errors</span>
                    <strong>
                      {data.kpis.degradingServiceCount === 0
                        ? '0 degrading'
                        : `${data.kpis.degradingServiceCount} degrading`}
                    </strong>
                  </div>
                </article>

                <article className="kpi-tile">
                  <div className="kpi-head">
                    <span className="kpi-label">Weighted p95 Latency</span>
                    <Clock size={14} color="var(--warning)" />
                  </div>
                  <div className="kpi-body">
                    <div className="kpi-number">
                      {data.kpis.weightedAvgP95Ms !== null
                        ? `${data.kpis.weightedAvgP95Ms} ms`
                        : 'N/A'}
                    </div>
                    <Sparkline
                      values={data.dailySeries.map((d) => d.avgP95Ms)}
                      color="var(--warning)"
                    />
                  </div>
                  <div className="kpi-foot">
                    <span>Peak latency</span>
                    <strong className="mono">
                      {data.kpis.peakP95Ms !== null
                        ? `${data.kpis.peakP95Ms}ms (${data.kpis.peakP95Service})`
                        : 'N/A'}
                    </strong>
                  </div>
                </article>

                <article className="kpi-tile">
                  <div className="kpi-head">
                    <span className="kpi-label">Cloud Spend &amp; Unit Cost</span>
                    <DollarSign size={14} color="var(--accent-bright)" />
                  </div>
                  <div className="kpi-body">
                    <div className="kpi-number">
                      $
                      {data.kpis.totalCostUsd.toLocaleString('en-US', {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 0,
                      })}
                    </div>
                    <Sparkline
                      values={data.dailySeries.map((d) => d.costUsd)}
                      color="var(--accent-bright)"
                    />
                  </div>
                  <div className="kpi-foot">
                    <span className="mono">
                      ${data.kpis.avgDailyCostUsd.toFixed(0)}/day
                    </span>
                    <strong className="mono">
                      ${data.kpis.costPer1kRequests.toFixed(2)} / 1k req
                    </strong>
                  </div>
                </article>

                <article className="kpi-tile">
                  <div className="kpi-head">
                    <span className="kpi-label">Request Throughput</span>
                    <Activity size={14} color="#38bdf8" />
                  </div>
                  <div className="kpi-body">
                    <div className="kpi-number">
                      {formatCompact(data.kpis.totalRequests)}
                    </div>
                    <Sparkline
                      values={data.dailySeries.map((d) => d.requests)}
                      color="#38bdf8"
                    />
                  </div>
                  <div className="kpi-foot">
                    <span>
                      {data.services.length} service
                      {data.services.length === 1 ? '' : 's'}
                    </span>
                    <strong className="mono">
                      {data.dailySeries.length}d window
                    </strong>
                  </div>
                </article>
              </section>

              <section className="charts-grid animate-in" aria-label="Trend charts">
                <TrendChart
                  title="Daily Error Rate (%)"
                  subtitle={
                    selectedService === 'all'
                      ? 'Fleet-wide ratio (note inflection starting Oct 21)'
                      : `Daily error percentage for ${selectedService}`
                  }
                  points={errorChartPoints}
                  color="#ef4444"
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
                    <div className="segmented">
                      <button
                        type="button"
                        className={`seg-btn ${
                          secondaryMetric === 'latency' ? 'active' : ''
                        }`}
                        onClick={() => setSecondaryMetric('latency')}
                      >
                        p95 Latency
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${
                          secondaryMetric === 'cost' ? 'active' : ''
                        }`}
                        onClick={() => setSecondaryMetric('cost')}
                      >
                        Spend ($)
                      </button>
                      <button
                        type="button"
                        className={`seg-btn ${
                          secondaryMetric === 'requests' ? 'active' : ''
                        }`}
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

              <section className="panel">
                <div className="panel-header">
                  <div>
                    <h3 className="panel-title">Daily Telemetry Log</h3>
                    <p className="panel-sub">
                      Showing {visibleRecords.length} of {sortedRecords.length}{' '}
                      cleaned rows (newest first)
                    </p>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => setDrawerOpen(true)}
                    >
                      <ShieldCheck size={13} color="var(--healthy)" />
                      Audit log ({data.dataQuality.issues.length})
                    </button>
                    {sortedRecords.length > 24 && (
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => setShowAllRows((v) => !v)}
                      >
                        {showAllRows
                          ? 'Collapse to 24'
                          : `Show all ${sortedRecords.length}`}
                      </button>
                    )}
                  </div>
                </div>

                {visibleRecords.length === 0 ? (
                  <div className="empty-state">
                    No records match the current filters.
                  </div>
                ) : (
                  <div className="table-wrap">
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
                      <tbody className="mono">
                        {visibleRecords.map((row) => (
                          <tr key={`${row.date}-${row.service}`}>
                            <td>{row.date}</td>
                            <td
                              style={{
                                fontFamily: 'var(--font-sans)',
                                fontWeight: 600,
                                color: 'var(--text-primary)',
                              }}
                            >
                              {row.service}
                            </td>
                            <td>
                              <span className="region-chip">{row.region}</span>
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
                                <span style={{ color: 'var(--text-muted)' }}>—</span>
                              ) : (
                                row.anomalies.map((tag) => (
                                  <span key={tag} className="anomaly-pill">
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

              <DataQualityDrawer
                dataQuality={data.dataQuality}
                open={drawerOpen}
                onClose={() => setDrawerOpen(false)}
              />
            </>
          )}
        </main>
      </div>
    </div>
  );
}

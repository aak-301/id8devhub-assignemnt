import { useMemo, useState } from 'react';
import { ArrowDownUp, ArrowUpRight } from 'lucide-react';
import type { ServiceSummary } from '../types.js';

interface ServiceTableProps {
  services: ServiceSummary[];
  selectedService: string;
  onSelectService: (service: string) => void;
}

type SortKey =
  | 'status'
  | 'requests'
  | 'errorRate'
  | 'avgP95Ms'
  | 'totalCostUsd'
  | 'costPer1kRequests';

function formatCompact(n: number): string {
  return new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 2,
  }).format(n);
}

const STATUS_RANK = { degrading: 0, watch: 1, healthy: 2 };

export function ServiceTable({
  services,
  selectedService,
  onSelectService,
}: ServiceTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('status');
  const [sortAsc, setSortAsc] = useState(true);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortAsc((v) => !v);
      return;
    }
    setSortKey(key);
    setSortAsc(key === 'status');
  };

  const sortedServices = useMemo(() => {
    return [...services].sort((a, b) => {
      let diff = 0;
      if (sortKey === 'status') {
        diff = STATUS_RANK[a.status] - STATUS_RANK[b.status];
        if (diff === 0) diff = b.errorRate - a.errorRate;
      } else if (sortKey === 'avgP95Ms') {
        diff = (a.avgP95Ms ?? -1) - (b.avgP95Ms ?? -1);
      } else {
        diff = a[sortKey] - b[sortKey];
      }
      return sortAsc ? diff : -diff;
    });
  }, [services, sortKey, sortAsc]);

  const maxErrorRate = Math.max(...services.map((s) => s.errorRate), 0.1);
  const maxUnitCost = Math.max(...services.map((s) => s.costPer1kRequests), 0.1);

  return (
    <section className="panel">
      <div className="panel-header">
        <div>
          <h3 className="panel-title">Service Health &amp; Spend Scorecard</h3>
          <p className="panel-sub">
            Click column headers to sort, or click any row to isolate that service across the console.
          </p>
        </div>
        {selectedService !== 'all' && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onSelectService('all')}
          >
            Clear selection ({selectedService})
          </button>
        )}
      </div>

      {sortedServices.length === 0 ? (
        <div className="empty-state">No services match your active filters.</div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Service</th>
                <th>Region</th>
                <th className="sortable" onClick={() => toggleSort('status')}>
                  Status <ArrowDownUp size={10} style={{ verticalAlign: 'middle' }} />
                </th>
                <th className="num sortable" onClick={() => toggleSort('requests')}>
                  Requests <ArrowDownUp size={10} style={{ verticalAlign: 'middle' }} />
                </th>
                <th className="num sortable" onClick={() => toggleSort('errorRate')}>
                  Error Rate <ArrowDownUp size={10} style={{ verticalAlign: 'middle' }} />
                </th>
                <th className="num sortable" onClick={() => toggleSort('avgP95Ms')}>
                  Avg / Peak p95 <ArrowDownUp size={10} style={{ verticalAlign: 'middle' }} />
                </th>
                <th className="num sortable" onClick={() => toggleSort('totalCostUsd')}>
                  Spend <ArrowDownUp size={10} style={{ verticalAlign: 'middle' }} />
                </th>
                <th
                  className="num sortable"
                  onClick={() => toggleSort('costPer1kRequests')}
                >
                  $ / 1k Req <ArrowDownUp size={10} style={{ verticalAlign: 'middle' }} />
                </th>
                <th />
              </tr>
            </thead>
            <tbody className="mono">
              {sortedServices.map((svc) => {
                const isSelected = selectedService === svc.service;
                const errWorse =
                  svc.errorRateDeltaRatio !== null && svc.errorRateDeltaRatio >= 1.5;
                const latWorse =
                  svc.latencyDeltaRatio !== null && svc.latencyDeltaRatio >= 1.5;

                const errColor =
                  svc.status === 'degrading'
                    ? 'var(--critical)'
                    : svc.status === 'watch'
                      ? 'var(--warning)'
                      : 'var(--healthy)';

                return (
                  <tr
                    key={svc.service}
                    className={`clickable-row ${isSelected ? 'selected-row' : ''}`}
                    onClick={() =>
                      onSelectService(isSelected ? 'all' : svc.service)
                    }
                  >
                    <td>
                      <div className="service-name-cell" style={{ fontFamily: 'var(--font-sans)' }}>
                        <span className={`dot dot-${svc.status}`} />
                        <span>{svc.service}</span>
                      </div>
                    </td>
                    <td>
                      <span className="region-chip">{svc.region}</span>
                    </td>
                    <td>
                      <span
                        className={`status-badge status-${svc.status}`}
                        style={{ fontFamily: 'var(--font-sans)' }}
                      >
                        {svc.status}
                      </span>
                    </td>
                    <td className="num">{formatCompact(svc.requests)}</td>
                    <td className="num">
                      <div className="bar-meter-wrap">
                        <div className="bar-track" aria-hidden="true">
                          <div
                            className="bar-fill"
                            style={{
                              width: `${Math.min(100, (svc.errorRate / maxErrorRate) * 100)}%`,
                              background: errColor,
                            }}
                          />
                        </div>
                        <span>{svc.errorRate.toFixed(2)}%</span>
                        {svc.errorRateDeltaRatio !== null && (
                          <span
                            className={`delta-badge ${
                              errWorse ? 'delta-bad' : 'delta-muted'
                            }`}
                            title="Last 7 days vs earlier baseline"
                          >
                            {svc.errorRateDeltaRatio.toFixed(1)}×
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="num">
                      <span style={{ color: 'var(--text-primary)' }}>
                        {svc.avgP95Ms !== null ? `${svc.avgP95Ms}ms` : 'N/A'}
                      </span>{' '}
                      <span style={{ color: 'var(--text-muted)' }}>
                        / {svc.maxP95Ms !== null ? `${svc.maxP95Ms}ms` : 'N/A'}
                      </span>
                      {svc.latencyDeltaRatio !== null && latWorse && (
                        <span
                          className="delta-badge delta-bad"
                          title="Last 7 days p95 vs earlier baseline"
                        >
                          {svc.latencyDeltaRatio.toFixed(1)}×
                        </span>
                      )}
                    </td>
                    <td className="num">
                      $
                      {svc.totalCostUsd.toLocaleString('en-US', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </td>
                    <td className="num">
                      <div className="bar-meter-wrap">
                        <div className="bar-track" aria-hidden="true">
                          <div
                            className="bar-fill"
                            style={{
                              width: `${Math.min(
                                100,
                                (svc.costPer1kRequests / maxUnitCost) * 100,
                              )}%`,
                              background:
                                svc.costPer1kRequests > 3
                                  ? 'var(--warning)'
                                  : 'var(--accent)',
                            }}
                          />
                        </div>
                        <span>${svc.costPer1kRequests.toFixed(2)}</span>
                      </div>
                    </td>
                    <td className="num" style={{ color: 'var(--text-muted)' }}>
                      <ArrowUpRight size={14} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

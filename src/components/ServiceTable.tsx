import type { ServiceSummary } from '../types.js';

interface ServiceTableProps {
  services: ServiceSummary[];
  selectedService: string;
  onSelectService: (service: string) => void;
}

function formatCompact(n: number): string {
  return new Intl.NumberFormat('en-US', {
    notation: 'compact',
    maximumFractionDigits: 2,
  }).format(n);
}

export function ServiceTable({
  services,
  selectedService,
  onSelectService,
}: ServiceTableProps) {
  return (
    <section className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">Service Health &amp; Spend Scorecard</h3>
          <p className="card-subtitle">
            Sorted by risk. Click any row to focus charts and daily logs on that service.
          </p>
        </div>
        {selectedService !== 'all' && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => onSelectService('all')}
          >
            Show all services
          </button>
        )}
      </div>

      {services.length === 0 ? (
        <div className="empty-state">No services match your active filters.</div>
      ) : (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Service</th>
                <th>Region</th>
                <th>Status</th>
                <th className="num">Requests</th>
                <th className="num">Error Rate</th>
                <th className="num">Avg / Peak p95</th>
                <th className="num">Total Spend</th>
                <th className="num">$ / 1k Req</th>
              </tr>
            </thead>
            <tbody className="tabular">
              {services.map((svc) => {
                const isSelected = selectedService === svc.service;
                const errWorse =
                  svc.errorRateDeltaRatio !== null && svc.errorRateDeltaRatio >= 1.5;
                const latWorse =
                  svc.latencyDeltaRatio !== null && svc.latencyDeltaRatio >= 1.5;

                return (
                  <tr
                    key={svc.service}
                    className={`clickable-row ${isSelected ? 'selected-row' : ''}`}
                    onClick={() =>
                      onSelectService(isSelected ? 'all' : svc.service)
                    }
                  >
                    <td>
                      <div className="service-cell">
                        <span className={`dot dot-${svc.status}`} />
                        <span>{svc.service}</span>
                      </div>
                    </td>
                    <td>
                      <span className="region-tag">{svc.region}</span>
                    </td>
                    <td>
                      <span className={`status-badge status-${svc.status}`}>
                        {svc.status}
                      </span>
                    </td>
                    <td className="num">{formatCompact(svc.requests)}</td>
                    <td className="num">
                      {svc.errorRate.toFixed(2)}%
                      {svc.errorRateDeltaRatio !== null && (
                        <span
                          className={`delta-chip ${
                            errWorse ? 'delta-bad' : 'delta-neutral'
                          }`}
                          title="Last 7 days vs earlier baseline"
                        >
                          {svc.errorRateDeltaRatio.toFixed(1)}×
                        </span>
                      )}
                    </td>
                    <td className="num">
                      {svc.avgP95Ms !== null ? `${svc.avgP95Ms} ms` : 'N/A'}{' '}
                      <span style={{ color: '#64748b' }}>
                        / {svc.maxP95Ms !== null ? `${svc.maxP95Ms} ms` : 'N/A'}
                      </span>
                      {svc.latencyDeltaRatio !== null && latWorse && (
                        <span
                          className="delta-chip delta-bad"
                          title="Last 7 days p95 vs earlier baseline"
                        >
                          {svc.latencyDeltaRatio.toFixed(1)}×
                        </span>
                      )}
                    </td>
                    <td className="num">${svc.totalCostUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
                    <td className="num">${svc.costPer1kRequests.toFixed(2)}</td>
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

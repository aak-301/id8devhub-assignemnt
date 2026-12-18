import { useEffect } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import type { DataQualitySummary } from '../types.js';

interface DataQualityDrawerProps {
  dataQuality: DataQualitySummary;
  open: boolean;
  onClose: () => void;
}

export function DataQualityDrawer({
  dataQuality,
  open,
  onClose,
}: DataQualityDrawerProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Data quality and rough-edge audit"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="drawer-panel">
        <header className="drawer-header">
          <div>
            <div className="panel-title">
              <ShieldCheck size={17} color="var(--healthy)" />
              Data Quality &amp; Rough-Edge Audit
            </div>
            <p className="panel-sub">
              Reconciled {dataQuality.rawRecordCount} raw records into{' '}
              {dataQuality.cleanRecordCount} canonical daily rows before aggregation.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-icon"
            onClick={onClose}
            aria-label="Close audit drawer"
          >
            <X size={16} />
          </button>
        </header>

        <div className="drawer-body">
          <div className="audit-summary-grid">
            <div className="audit-stat-box">
              <div className="audit-stat-val">{dataQuality.duplicatesRemoved}</div>
              <div className="audit-stat-lbl">Exact duplicates removed</div>
            </div>
            <div className="audit-stat-box">
              <div className="audit-stat-val">{dataQuality.serviceNamesRepaired}</div>
              <div className="audit-stat-lbl">Mislabelled service repaired</div>
            </div>
            <div className="audit-stat-box">
              <div className="audit-stat-val">{dataQuality.negativeCostsCorrected}</div>
              <div className="audit-stat-lbl">Negative costs fixed</div>
            </div>
            <div className="audit-stat-box">
              <div className="audit-stat-val">{dataQuality.missingLatencyPoints}</div>
              <div className="audit-stat-lbl">Null p95 kept as N/A</div>
            </div>
          </div>

          <div className="rail-section-label" style={{ padding: '4px 0 0' }}>
            Reconciliation Log ({dataQuality.issues.length} findings)
          </div>

          {dataQuality.issues.map((issue) => (
            <article key={issue.id} className="issue-card">
              <div className="issue-top">
                <span className="anomaly-pill">{issue.category}</span>
                <span className="issue-mapping">{issue.date}</span>
              </div>
              <div className="issue-action">{issue.action}</div>
              <div className="issue-mapping">
                {issue.rawService} → {issue.resolvedService ?? 'dropped'}
              </div>
              <p className="issue-details">{issue.details}</p>
            </article>
          ))}
        </div>
      </aside>
    </div>
  );
}

import { ShieldCheck } from 'lucide-react';
import type { DataQualitySummary } from '../types.js';

interface DataQualityPanelProps {
  dataQuality: DataQualitySummary;
  isOpen: boolean;
  onToggle: () => void;
}

export function DataQualityPanel({
  dataQuality,
  isOpen,
  onToggle,
}: DataQualityPanelProps) {
  return (
    <section className="card" id="data-quality-audit">
      <div className="card-header">
        <div>
          <h3 className="card-title" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ShieldCheck size={17} color="#047857" />
            Data Quality &amp; Rough-Edge Audit
          </h3>
          <p className="card-subtitle">
            Reconciled {dataQuality.rawRecordCount} raw records into{' '}
            {dataQuality.cleanRecordCount} clean daily rows before aggregation.
          </p>
        </div>
        <button type="button" className="btn btn-sm" onClick={onToggle}>
          {isOpen ? 'Hide details' : `Inspect ${dataQuality.issues.length} findings`}
        </button>
      </div>

      <div className="audit-grid tabular">
        <div className="audit-stat">
          <div className="audit-stat-num">{dataQuality.duplicatesRemoved}</div>
          <div className="audit-stat-label">Exact duplicates removed</div>
        </div>
        <div className="audit-stat">
          <div className="audit-stat-num">{dataQuality.serviceNamesRepaired}</div>
          <div className="audit-stat-label">Mislabelled service repaired</div>
        </div>
        <div className="audit-stat">
          <div className="audit-stat-num">{dataQuality.negativeCostsCorrected}</div>
          <div className="audit-stat-label">Negative costs fixed</div>
        </div>
        <div className="audit-stat">
          <div className="audit-stat-num">{dataQuality.missingLatencyPoints}</div>
          <div className="audit-stat-label">Null p95 kept as N/A</div>
        </div>
      </div>

      {isOpen && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Category</th>
                <th>Raw → Resolved</th>
                <th>Action Taken</th>
                <th>Rationale</th>
              </tr>
            </thead>
            <tbody>
              {dataQuality.issues.map((issue) => (
                <tr key={issue.id}>
                  <td className="tabular">{issue.date}</td>
                  <td>
                    <span className="anomaly-tag">{issue.category}</span>
                  </td>
                  <td>
                    <code>{issue.rawService}</code> →{' '}
                    <code>{issue.resolvedService ?? 'dropped'}</code>
                  </td>
                  <td>{issue.action}</td>
                  <td style={{ whiteSpace: 'normal', minWidth: 260 }}>
                    {issue.details}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

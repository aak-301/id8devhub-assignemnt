import { useState } from 'react';

export interface ChartPoint {
  date: string;
  value: number | null;
  secondary?: string;
}

interface TrendChartProps {
  title: string;
  subtitle: string;
  points: ChartPoint[];
  color: string;
  unitLabel: string;
  formatValue: (value: number) => string;
  headerRight?: React.ReactNode;
}

export function TrendChart({
  title,
  subtitle,
  points,
  color,
  unitLabel,
  formatValue,
  headerRight,
}: TrendChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const width = 620;
  const height = 210;
  const padLeft = 52;
  const padRight = 16;
  const padTop = 16;
  const padBottom = 28;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const numericValues = points
    .map((p) => p.value)
    .filter((v): v is number => v !== null);
  const rawMax = numericValues.length > 0 ? Math.max(...numericValues) : 1;
  const rawMin = numericValues.length > 0 ? Math.min(...numericValues) : 0;
  const yMax = rawMax === 0 ? 1 : rawMax * 1.12;
  const yMin = rawMin > 0 && rawMax / Math.max(rawMin, 1) < 1.3 ? rawMin * 0.8 : 0;
  const span = Math.max(yMax - yMin, 1e-6);

  const xForIndex = (idx: number) => {
    if (points.length <= 1) return padLeft + innerW / 2;
    return padLeft + (idx / (points.length - 1)) * innerW;
  };

  const yForValue = (val: number) =>
    padTop + innerH - ((val - yMin) / span) * innerH;

  // Build contiguous polyline segments so null points render as clear gaps
  const segments: Array<Array<{ x: number; y: number }>> = [];
  let currentSegment: Array<{ x: number; y: number }> = [];
  points.forEach((pt, idx) => {
    if (pt.value === null) {
      if (currentSegment.length > 0) {
        segments.push(currentSegment);
        currentSegment = [];
      }
      return;
    }
    currentSegment.push({ x: xForIndex(idx), y: yForValue(pt.value) });
  });
  if (currentSegment.length > 0) {
    segments.push(currentSegment);
  }

  const yTicks = [0, 0.5, 1].map((t) => yMin + t * (yMax - yMin));
  const xTickIndices =
    points.length <= 1
      ? [0]
      : points.length <= 5
        ? points.map((_, i) => i)
        : [0, Math.floor((points.length - 1) / 2), points.length - 1];

  const hoveredPoint = hoveredIdx !== null ? points[hoveredIdx] : null;

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h3 className="card-title">{title}</h3>
          <p className="card-subtitle">{subtitle}</p>
        </div>
        {headerRight}
      </div>

      {points.length === 0 || numericValues.length === 0 ? (
        <div className="empty-state">No numeric points in this selection.</div>
      ) : (
        <div className="chart-wrap">
          {hoveredPoint && (
            <div className="chart-tooltip tabular">
              <strong>{hoveredPoint.date}</strong> ·{' '}
              {hoveredPoint.value !== null
                ? `${formatValue(hoveredPoint.value)} ${unitLabel}`.trim()
                : 'N/A (missing)'}
              {hoveredPoint.secondary ? ` · ${hoveredPoint.secondary}` : ''}
            </div>
          )}

          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="chart-svg"
            role="img"
            aria-label={title}
            onMouseLeave={() => setHoveredIdx(null)}
          >
            {yTicks.map((tick, idx) => {
              const y = yForValue(tick);
              return (
                <g key={idx}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke="#e2e8f0"
                    strokeDasharray="3 3"
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 4}
                    textAnchor="end"
                    fontSize="11"
                    fill="#64748b"
                  >
                    {formatValue(tick)}
                  </text>
                </g>
              );
            })}

            {xTickIndices.map((idx) => {
              const pt = points[idx];
              if (!pt) return null;
              return (
                <text
                  key={pt.date}
                  x={xForIndex(idx)}
                  y={height - 6}
                  textAnchor="middle"
                  fontSize="11"
                  fill="#64748b"
                >
                  {pt.date.slice(5)}
                </text>
              );
            })}

            {segments.map((seg, segIdx) => {
              if (seg.length === 1) {
                return (
                  <circle
                    key={segIdx}
                    cx={seg[0].x}
                    cy={seg[0].y}
                    r={4}
                    fill={color}
                  />
                );
              }
              const pathD = seg
                .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
                .join(' ');
              const areaD = `${pathD} L ${seg[seg.length - 1].x.toFixed(1)} ${(
                padTop + innerH
              ).toFixed(1)} L ${seg[0].x.toFixed(1)} ${(padTop + innerH).toFixed(1)} Z`;

              return (
                <g key={segIdx}>
                  <path d={areaD} fill={color} opacity={0.09} />
                  <path
                    d={pathD}
                    fill="none"
                    stroke={color}
                    strokeWidth={2.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              );
            })}

            {points.map((pt, idx) => {
              const x = xForIndex(idx);
              const isHovered = hoveredIdx === idx;
              const bandWidth =
                points.length > 1 ? innerW / (points.length - 1) : innerW;
              return (
                <g key={pt.date}>
                  {isHovered && (
                    <line
                      x1={x}
                      y1={padTop}
                      x2={x}
                      y2={padTop + innerH}
                      stroke="#94a3b8"
                      strokeDasharray="3 3"
                    />
                  )}
                  {pt.value !== null && (
                    <circle
                      cx={x}
                      cy={yForValue(pt.value)}
                      r={isHovered ? 5 : 2.5}
                      fill={isHovered ? '#ffffff' : color}
                      stroke={color}
                      strokeWidth={isHovered ? 2.5 : 0}
                    />
                  )}
                  <rect
                    x={x - bandWidth / 2}
                    y={padTop}
                    width={Math.max(bandWidth, 10)}
                    height={innerH}
                    fill="transparent"
                    onMouseEnter={() => setHoveredIdx(idx)}
                  />
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}

interface SparklineProps {
  values: Array<number | null>;
  color: string;
}

export function Sparkline({ values, color }: SparklineProps) {
  const valid = values
    .map((v, idx) => ({ v, idx }))
    .filter((item): item is { v: number; idx: number } => item.v !== null);

  if (valid.length < 2) {
    return <div className="kpi-spark" />;
  }

  const width = 78;
  const height = 28;
  const pad = 2;
  const nums = valid.map((d) => d.v);
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  const span = Math.max(max - min, 1e-6);

  const coords = valid.map((d) => {
    const x =
      pad + (d.idx / Math.max(values.length - 1, 1)) * (width - pad * 2);
    const y = pad + (1 - (d.v - min) / span) * (height - pad * 2);
    return { x, y };
  });

  const linePath = coords
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ');
  const last = coords[coords.length - 1];

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="kpi-spark"
      aria-hidden="true"
    >
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        opacity={0.85}
      />
      <circle cx={last.x} cy={last.y} r={2.5} fill={color} />
    </svg>
  );
}

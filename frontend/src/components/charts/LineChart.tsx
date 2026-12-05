import { useState } from 'react';
import { niceTicks } from './BarChart';
import { SERIES } from './palette';

export interface LineSeries {
  name: string;
  points: { x: string; y: number }[];
}

interface Props {
  series: LineSeries[];
  title: string;
  formatValue: (v: number) => string;
  height?: number;
}

/** Multi-series line chart (max 4 series) with a legend, crosshair and shared tooltip. */
export function LineChart({ series, title, formatValue, height = 260 }: Props) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 680;
  const H = height;
  const pad = { t: 16, r: 16, b: 28, l: 56 };
  const labels = series[0]?.points.map((p) => p.x) ?? [];
  const all = series.flatMap((s) => s.points.map((p) => p.y));
  const ticks = niceTicks(Math.max(1, ...all));
  const top = ticks[ticks.length - 1];
  const innerW = W - pad.l - pad.r;
  const innerH = H - pad.t - pad.b;
  const x = (i: number) => pad.l + (labels.length <= 1 ? innerW / 2 : (i / (labels.length - 1)) * innerW);
  const y = (v: number) => pad.t + innerH - (v / top) * innerH;
  const labelEvery = Math.ceil(labels.length / 6);

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const rel = (e.clientX - rect.left) / rect.width;
    setHover(Math.round(rel * (labels.length - 1)));
  };

  return (
    <figure className="chart">
      {series.length > 1 && (
        <ul className="chart__legend" aria-label="Legend">
          {series.map((s, i) => (
            <li key={s.name}>
              <span className="chart__swatch" style={{ background: SERIES[i] }} aria-hidden />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <div className="chart__plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="chart__grid" />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="chart__tick">
                {formatValue(t)}
              </text>
            </g>
          ))}
          {labels.map((l, i) =>
            i % labelEvery === 0 ? (
              <text key={l + i} x={x(i)} y={H - 8} textAnchor="middle" className="chart__tick">
                {l}
              </text>
            ) : null
          )}
          {series.slice(0, 4).map((s, si) => (
            <path
              key={s.name}
              d={s.points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.y).toFixed(1)}`).join(' ')}
              fill="none"
              stroke={SERIES[si]}
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          ))}
          {hover !== null && labels[hover] !== undefined && (
            <g>
              <line x1={x(hover)} x2={x(hover)} y1={pad.t} y2={pad.t + innerH} className="chart__crosshair" />
              {series.slice(0, 4).map((s, si) => (
                <circle key={s.name} cx={x(hover)} cy={y(s.points[hover]?.y ?? 0)} r={4.5} fill={SERIES[si]} stroke="#fff" strokeWidth={2} />
              ))}
            </g>
          )}
          <rect
            x={pad.l}
            y={pad.t}
            width={innerW}
            height={innerH}
            fill="transparent"
            onMouseMove={onMove}
            onMouseLeave={() => setHover(null)}
          />
        </svg>
        {hover !== null && labels[hover] !== undefined && (
          <div className="chart__tooltip" style={{ left: `${(x(hover) / W) * 100}%` }}>
            <strong>{labels[hover]}</strong>
            {series.slice(0, 4).map((s, si) => (
              <span key={s.name} className="chart__tooltip-row">
                <i style={{ background: SERIES[si] }} aria-hidden />
                {s.name}: {formatValue(s.points[hover]?.y ?? 0)}
              </span>
            ))}
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <thead>
          <tr>
            <th>Time</th>
            {series.map((s) => (
              <th key={s.name}>{s.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {labels.map((l, i) => (
            <tr key={l + i}>
              <th scope="row">{l}</th>
              {series.map((s) => (
                <td key={s.name}>{formatValue(s.points[i]?.y ?? 0)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

import { useMemo, useState } from 'react';

export interface BarDatum {
  key: string;
  label: string;
  value: number;
  detail?: string;
}

interface Props {
  data: BarDatum[];
  formatValue: (v: number) => string;
  height?: number;
  title: string;
  color?: string;
}

/** Single-series vertical bars with a per-bar hover/focus tooltip and a hidden data table. */
export function BarChart({ data, formatValue, height = 220, title, color = '#4C7CF0' }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const W = 640;
  const H = height;
  const pad = { t: 16, r: 8, b: 28, l: 52 };
  const max = Math.max(1, ...data.map((d) => d.value));
  const ticks = useMemo(() => niceTicks(max), [max]);
  const top = ticks[ticks.length - 1];
  const innerW = W - pad.l - pad.r;
  const innerH = H - pad.t - pad.b;
  const step = innerW / Math.max(1, data.length);
  const barW = Math.min(36, step - 6);
  const y = (v: number) => pad.t + innerH - (v / top) * innerH;
  const labelEvery = Math.ceil(data.length / 8);

  return (
    <figure className="chart">
      <div className="chart__plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title} preserveAspectRatio="none">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="chart__grid" />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="chart__tick">
                {formatValue(t)}
              </text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = pad.l + i * step + (step - barW) / 2;
            const h = Math.max(2, (d.value / top) * innerH);
            const r = Math.min(4, barW / 2);
            const yTop = pad.t + innerH - h;
            return (
              <g key={d.key}>
                <path
                  d={`M${x},${pad.t + innerH} V${yTop + r} Q${x},${yTop} ${x + r},${yTop} H${x + barW - r} Q${x + barW},${yTop} ${x + barW},${yTop + r} V${pad.t + innerH} Z`}
                  fill={color}
                  opacity={active === null || active === i ? 1 : 0.45}
                />
                <rect
                  x={pad.l + i * step}
                  y={pad.t}
                  width={step}
                  height={innerH}
                  fill="transparent"
                  tabIndex={0}
                  aria-label={`${d.label}: ${formatValue(d.value)}`}
                  onMouseEnter={() => setActive(i)}
                  onMouseLeave={() => setActive(null)}
                  onFocus={() => setActive(i)}
                  onBlur={() => setActive(null)}
                />
                {i % labelEvery === 0 && (
                  <text x={pad.l + i * step + step / 2} y={H - 8} textAnchor="middle" className="chart__tick">
                    {d.label}
                  </text>
                )}
              </g>
            );
          })}
          <line x1={pad.l} x2={W - pad.r} y1={pad.t + innerH} y2={pad.t + innerH} className="chart__axis" />
        </svg>
        {active !== null && data[active] && (
          <div className="chart__tooltip" style={{ left: `${((pad.l + active * step + step / 2) / W) * 100}%` }}>
            <strong>{formatValue(data[active].value)}</strong>
            <span>{data[active].label}</span>
            {data[active].detail && <span>{data[active].detail}</span>}
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>
          {data.map((d) => (
            <tr key={d.key}>
              <th scope="row">{d.label}</th>
              <td>{formatValue(d.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}

export function niceTicks(max: number, count = 4): number[] {
  const raw = max / count;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = 0; v <= max + step * 0.001 || out.length < 2; v += step) out.push(Number(v.toFixed(6)));
  if (out[out.length - 1] < max) out.push(out[out.length - 1] + step);
  return out;
}

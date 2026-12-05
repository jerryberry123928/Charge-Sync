import { useEffect, useRef } from 'react';
import * as echarts from 'echarts';
import type { EChartsOption } from 'echarts';

interface EChartProps {
  option: EChartsOption;
  height?: number;
  ariaLabel?: string;
}

/**
 * Responsive Apache ECharts wrapper tailored to the ChargeSync obsidian-cyan design system.
 * Uses ResizeObserver and cleanly disposes the chart instance on unmount.
 */
export function EChart({ option, height = 260, ariaLabel }: EChartProps) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const instRef = useRef<echarts.ECharts | null>(null);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    const chart = echarts.init(el, undefined, { renderer: 'canvas' });
    instRef.current = chart;

    const ro = new ResizeObserver(() => {
      chart.resize();
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.dispose();
      instRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!instRef.current) return;
    instRef.current.setOption(
      {
        backgroundColor: 'transparent',
        textStyle: { fontFamily: 'Inter, system-ui, sans-serif', color: '#94a3b8' },
        tooltip: {
          backgroundColor: 'rgba(11, 15, 22, 0.95)',
          borderColor: 'rgba(0, 212, 255, 0.3)',
          borderWidth: 1,
          textStyle: { color: '#f3f6fb', fontSize: 12 },
        },
        ...option,
      },
      { notMerge: true }
    );
  }, [option]);

  return <div ref={elRef} role="img" aria-label={ariaLabel} style={{ width: '100%', height }} />;
}

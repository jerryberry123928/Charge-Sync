import { useMemo, useState } from 'react';
import type { EChartsOption } from 'echarts';
import { Brain, TrendingUp, Wrench } from 'lucide-react';
import { Badge, Button, EmptyState, ErrorState, LoadingBlock, PageHeader, Panel, RiskBadge, StatusBadge, Tabs } from '../../components/ui';
import { EChart } from '../../components/charts/EChart';
import { BarChart } from '../../components/charts/BarChart';
import { AdminCommandPanel } from '../../components/domain/AdminCommandPanel';
import { useToast } from '../../context/ToastContext';
import { useResource } from '../../hooks/useResource';
import { api } from '../../lib/endpoints';
import { formatDate, formatDateTime, formatINR, formatKw, formatKwh, formatNumber } from '../../lib/format';
import type { ForecastResult, MaintenanceResult } from '../../lib/types';

type ReportView = 'stations' | 'revenue' | 'health';

export function Insights() {
  const toast = useToast();
  const reports = useResource(() => api.reports(), []);
  const [forecast, setForecast] = useState<ForecastResult | null>(null);
  const [health, setHealth] = useState<MaintenanceResult | null>(null);
  const [running, setRunning] = useState<'forecast' | 'health' | null>(null);
  const [view, setView] = useState<ReportView>('stations');

  const runForecast = async () => {
    setRunning('forecast');
    try {
      const r = await api.ai.forecast(true);
      setForecast(r);
      toast.success(`Forecast updated for ${r.stations.length} stations.`);
      reports.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRunning(null);
    }
  };

  const runHealth = async () => {
    setRunning('health');
    try {
      const r = await api.ai.maintenance(true);
      setHealth(r);
      const critical = r.chargers.filter((c) => c.health_status === 'Critical').length;
      toast.success(`Health check finished. ${critical} charger${critical === 1 ? '' : 's'} at high risk.`);
      reports.reload();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setRunning(null);
    }
  };

  const series = useMemo(
    () =>
      [...(forecast?.stations ?? [])]
        .sort((a, b) => b.forecast_load_kw - a.forecast_load_kw)
        .slice(0, 4)
        .map((s) => ({
        name: s.station_name,
        points: s.hourly_forecast.map((h) => ({ x: h.hour_label, y: h.predicted_kw })),
      })),
    [forecast]
  );

  const forecastChartOption = useMemo<EChartsOption>(() => {
    const colors = ['#00d4ff', '#a3e635', '#3b82f6', '#f59e0b'];
    const labels = series[0]?.points.map((p) => p.x) ?? [];
    return {
      grid: { top: 56, right: 16, bottom: 26, left: 50 },
      tooltip: { trigger: 'axis' },
      legend: { top: 0, textStyle: { color: '#94a3b8', fontSize: 10 } },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: 'rgba(255,255,255,0.12)' } },
        axisLabel: { color: '#7f8da3', fontSize: 10 },
      },
      yAxis: {
        type: 'value',
        splitLine: { lineStyle: { color: 'rgba(255,255,255,0.06)' } },
        axisLabel: { color: '#7f8da3', fontSize: 10, formatter: '{value} kW' },
      },
      series: series.map((s, idx) => ({
        name: s.name.length > 18 ? `${s.name.slice(0, 17)}…` : s.name,
        type: 'line',
        smooth: true,
        lineStyle: { color: colors[idx % colors.length], width: 2.2, type: 'dashed' },
        itemStyle: { color: colors[idx % colors.length] },
        data: s.points.map((p) => p.y),
      })),
    };
  }, [series]);

  const revenue = useMemo(
    () =>
      [...(reports.data?.daily_revenue ?? [])].reverse().map((r) => ({
        key: r.revenue_date,
        label: formatDate(r.revenue_date),
        value: Number(r.total_units_kwh),
        detail: `${formatINR(r.total_revenue)} · ${r.transaction_count} payments`,
      })),
    [reports.data]
  );

  return (
    <>
      <PageHeader title="Insights" lead="Forecast demand per station and check which chargers are likely to fail. Both update the station and charger records when they run." />

      <div className="grid grid--2">
        <Panel
          title="Demand forecast"
          subtitle={forecast ? `${forecast.model} · ${formatDateTime(forecast.generated_at)}` : 'Predicted load for the next hours, learned from past sessions.'}
          actions={
            <Button size="sm" icon={<TrendingUp size={14} />} onClick={runForecast} loading={running === 'forecast'}>
              {forecast ? 'Run again' : 'Run forecast'}
            </Button>
          }
        >
          {forecast ? (
            series.length ? (
              <>
                <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                  <span className="cs-badge cs-badge--cyan">ML FORECAST (DASHED)</span>
                  <span className="cs-badge cs-badge--lime">CHRONOLOGICAL HOLDOUT</span>
                </div>
                <EChart option={forecastChartOption} height={240} ariaLabel="Predicted load by station in kW" />
                {forecast.stations.length > 4 && <p className="note">The chart shows the four stations with the highest forecast load. All stations are listed below.</p>}
                <ul className="list" style={{ marginTop: 12 }}>
                  {forecast.stations.map((s) => (
                    <li key={s.station_id}>
                      <span>
                        <span className="cell-main">{s.station_name}</span>
                        <span className="cell-sub">
                          {s.historical_sessions} past sessions · avg {formatKwh(s.actual_avg_kwh)} each
                        </span>
                      </span>
                      <strong className="num">{formatKw(s.forecast_load_kw)}</strong>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <EmptyState title="Not enough history" body="The forecast needs completed sessions to learn from." />
            )
          ) : (
            <EmptyState icon={<Brain size={22} />} title="No forecast yet" body="Run the forecast to see expected load for each station over the coming hours." />
          )}
        </Panel>

        <Panel
          title="Charger health check"
          subtitle={health ? `${health.model} · ${formatDateTime(health.generated_at)}` : 'Looks for unusual sensor readings and scores each charger’s failure risk.'}
          actions={
            <Button size="sm" icon={<Wrench size={14} />} onClick={runHealth} loading={running === 'health'}>
              {health ? 'Run again' : 'Run health check'}
            </Button>
          }
        >
          {health ? (
            <>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Charger</th>
                      <th>Risk</th>
                      <th className="right">Alerts</th>
                      <th className="right">Max temp.</th>
                    </tr>
                  </thead>
                  <tbody>
                    {health.chargers.map((c) => (
                      <tr key={c.charger_id}>
                        <td>
                          <span className="cell-main">
                            #{c.charger_id} {c.hardware_model}
                          </span>
                          <span className="cell-sub">{c.station_name}</span>
                        </td>
                        <td>
                          <RiskBadge score={c.failure_prob_score} />
                        </td>
                        <td className="right">
                          {c.anomalies_detected}/{c.telemetry_points}
                        </td>
                        <td className="right">{c.max_temp_c} °C</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {health.disclaimer && <p className="note">{health.disclaimer}</p>}
            </>
          ) : (
            <EmptyState icon={<Wrench size={22} />} title="No health check yet" body="Run it to rescore every charger from its latest sensor readings." />
          )}
        </Panel>
      </div>

      <h2 className="sr-only">Reports</h2>
      <div className="mt">
        <Tabs
          label="Report"
          value={view}
          onChange={setView}
          tabs={[
            { key: 'stations', label: 'Station utilisation' },
            { key: 'revenue', label: 'Daily revenue' },
            { key: 'health', label: 'Charger health' },
          ]}
        />
      </div>
      {reports.error && <ErrorState message={reports.error} onRetry={reports.reload} />}
      {!reports.data && reports.loading && <LoadingBlock rows={5} />}
      {reports.data && (
        <Panel flush>
          {view === 'stations' && (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Station</th>
                    <th className="right">Chargers</th>
                    <th className="right">Free</th>
                    <th className="right">In use</th>
                    <th className="right">Offline</th>
                    <th className="right">Sessions</th>
                    <th className="right">Energy</th>
                    <th className="right">Forecast load</th>
                  </tr>
                </thead>
                <tbody>
                  {reports.data.station_utilization.map((s) => (
                    <tr key={s.station_id}>
                      <td className="cell-main">{s.station_name}</td>
                      <td className="right">{s.total_chargers}</td>
                      <td className="right">{s.available_chargers}</td>
                      <td className="right">{s.occupied_chargers}</td>
                      <td className="right">{s.unavailable_chargers}</td>
                      <td className="right">{formatNumber(s.total_sessions)}</td>
                      <td className="right">{formatKwh(s.total_energy_kwh)}</td>
                      <td className="right">{formatKw(s.forecast_load_kw)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {view === 'revenue' && (
            <div className="grid grid--main-side" style={{ padding: 24 }}>
              {revenue.length ? <BarChart data={revenue} formatValue={(v) => `${v.toFixed(0)} kWh`} title="Energy billed per day" /> : <EmptyState title="No revenue yet" />}
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th className="right">Payments</th>
                      <th className="right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reports.data.daily_revenue.map((r) => (
                      <tr key={r.revenue_date}>
                        <td>{formatDate(r.revenue_date)}</td>
                        <td className="right">{r.transaction_count}</td>
                        <td className="right cell-main">{formatINR(r.total_revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
          {view === 'health' && (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Charger</th>
                    <th>Station</th>
                    <th>Status</th>
                    <th>Risk</th>
                    <th className="right">Readings</th>
                    <th className="right">Flagged</th>
                    <th>Last reading</th>
                  </tr>
                </thead>
                <tbody>
                  {reports.data.charger_health_summary.map((c) => (
                    <tr key={c.charger_id}>
                      <td>
                        <span className="cell-main">
                          #{c.charger_id} {c.hardware_model}
                        </span>
                        <span className="cell-sub">{formatKw(c.max_power_kw)}</span>
                      </td>
                      <td>{c.station_name}</td>
                      <td>
                        <StatusBadge status={c.status} />
                      </td>
                      <td>
                        <RiskBadge score={c.failure_prob_score} />
                      </td>
                      <td className="right">{c.telemetry_points}</td>
                      <td className="right">{c.anomaly_count ? <Badge tone="bad">{c.anomaly_count}</Badge> : 0}</td>
                      <td>{formatDateTime(c.last_telemetry_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}
      <AdminCommandPanel />
    </>
  );
}

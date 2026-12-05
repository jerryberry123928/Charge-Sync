import { Activity, BarChart3, Cpu, DollarSign } from 'lucide-react';
import { useResource } from '../../hooks/useResource';
import { api } from '../../lib/endpoints';
import { formatDateTime, formatINR } from '../../lib/format';

export function AdminCommandPanel() {
  const analytics = useResource(() => api.adminAnalytics(), []);
  const history = useResource(() => api.ai.history(), []);

  if (analytics.loading && history.loading) return null;
  const ov = analytics.data?.overview;
  const revByStation = analytics.data?.revenue_by_station ?? [];
  const resBreak = analytics.data?.reservation_breakdown ?? [];
  const healthDist = analytics.data?.health_distribution ?? [];
  const runs = history.data?.runs ?? [];
  const assessments = history.data?.latest_assessments ?? [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18, marginTop: 22 }}>
      {ov && (
        <div className="panel" style={{ padding: 20, borderRadius: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
            <div>
              <span className="cs-badge cs-badge--cyan">ADMIN COMMAND CENTER · LIVE POSTGRESQL ANALYTICS</span>
              <h2 style={{ fontSize: '1.2rem', marginTop: 6 }}>Financial & Operational Intelligence</h2>
            </div>
          </div>

          <div className="cs-kpi-grid">
            <div className="cs-kpi-card">
              <span className="cs-kpi-card__label"><Activity size={11} /> Network Utilization</span>
              <span className="cs-kpi-card__val" style={{ color: 'var(--cyan)' }}>{ov.network_utilization_pct}%</span>
              <span className="cs-kpi-card__sub">{ov.available_chargers}/{ov.total_chargers} chargers free</span>
            </div>
            <div className="cs-kpi-card">
              <span className="cs-kpi-card__label"><DollarSign size={11} /> Avg Rev / Session</span>
              <span className="cs-kpi-card__val" style={{ color: 'var(--lime)' }}>{formatINR(ov.avg_revenue_per_session)}</span>
              <span className="cs-kpi-card__sub">{ov.completed_sessions} settled sessions</span>
            </div>
            <div className="cs-kpi-card">
              <span className="cs-kpi-card__label"><BarChart3 size={11} /> Energy Delivered</span>
              <span className="cs-kpi-card__val">{ov.total_energy_kwh.toFixed(1)} kWh</span>
              <span className="cs-kpi-card__sub">{ov.active_sessions} active right now</span>
            </div>
            <div className="cs-kpi-card">
              <span className="cs-kpi-card__label">Flagged Anomalies</span>
              <span className="cs-kpi-card__val" style={{ color: ov.total_anomalies > 0 ? 'var(--amber)' : 'var(--lime)' }}>
                {ov.total_anomalies}
              </span>
              <span className="cs-kpi-card__sub">JSONB sensor alerts</span>
            </div>
          </div>

          <div className="cs-grid-2">
            <div style={{ background: 'var(--bg-2)', padding: 14, borderRadius: 12, border: '1px solid var(--line)' }}>
              <h3 style={{ fontSize: '0.84rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--steel)', marginBottom: 10 }}>
                Revenue by Station
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {revByStation.map((s) => (
                  <div key={s.station_id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.86rem' }}>
                    <span>{s.station_name}</span>
                    <span className="mono" style={{ color: 'var(--cyan)', fontWeight: 700 }}>
                      {formatINR(s.total_revenue)} · {s.total_energy_kwh.toFixed(0)} kWh
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ background: 'var(--bg-2)', padding: 14, borderRadius: 12, border: '1px solid var(--line)' }}>
              <h3 style={{ fontSize: '0.84rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--steel)', marginBottom: 10 }}>
                Charger Health & Reservation Breakdown
              </h3>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
                {healthDist.map((h) => (
                  <span
                    key={h.band}
                    className={`cs-badge ${h.band === 'Healthy' ? 'cs-badge--lime' : h.band === 'Warning' ? 'cs-badge--amber' : 'cs-badge--red'}`}
                  >
                    {h.band}: {h.count}
                  </span>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {resBreak.map((r) => (
                  <span key={r.status} className="cs-badge cs-badge--cyan">
                    {r.status}: {r.count}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Persisted AI Model Evaluation Metrics & Maintenance Explanations */}
      {(runs.length > 0 || assessments.length > 0) && (
        <div className="panel" style={{ padding: 20, borderRadius: 16, display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <span className="cs-badge cs-badge--lime"><Cpu size={12} /> PERSISTED AI MODEL EVALUATION & EXPLANATIONS</span>
            <h2 style={{ fontSize: '1.15rem', marginTop: 6 }}>Model Run History (MAE / RMSE) & Inspection Recommendations</h2>
          </div>

          {runs.length > 0 && (
            <div className="table-wrap" style={{ overflowX: 'auto', borderRadius: 10 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'left', padding: '8px 10px' }}>Run</th>
                    <th style={{ textAlign: 'left', padding: '8px 10px' }}>Task & Model</th>
                    <th style={{ textAlign: 'right', padding: '8px 10px' }}>Rows</th>
                    <th style={{ textAlign: 'right', padding: '8px 10px' }}>MAE / RMSE</th>
                    <th style={{ textAlign: 'right', padding: '8px 10px' }}>Executed</th>
                  </tr>
                </thead>
                <tbody>
                  {runs.slice(0, 6).map((r) => (
                    <tr key={r.run_id}>
                      <td className="mono" style={{ padding: '8px 10px' }}>#{r.run_id}</td>
                      <td style={{ padding: '8px 10px' }}>
                        <strong>{r.task_type}</strong>
                        <div className="muted" style={{ fontSize: '0.76rem' }}>{r.model_name} ({r.model_version})</div>
                      </td>
                      <td className="mono" style={{ textAlign: 'right', padding: '8px 10px' }}>{r.training_rows}</td>
                      <td className="mono" style={{ textAlign: 'right', padding: '8px 10px', color: 'var(--cyan)' }}>
                        {r.mae !== null ? `${r.mae} / ${r.rmse}` : r.anomaly_rate !== null ? `Anom ${(r.anomaly_rate * 100).toFixed(1)}%` : '—'}
                      </td>
                      <td className="mono muted" style={{ textAlign: 'right', padding: '8px 10px', fontSize: '0.78rem' }}>
                        {formatDateTime(r.executed_at)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {assessments.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              <h3 style={{ fontSize: '0.84rem', textTransform: 'uppercase', letterSpacing: '0.08em', color: 'var(--steel)' }}>
                Latest Charger Health Explanations & Recommended Actions
              </h3>
              {assessments.slice(0, 5).map((a) => (
                <div
                  key={a.assessment_id}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: 'var(--bg-2)',
                    border: '1px solid var(--line)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <strong>#{a.charger_id} {a.hardware_model} · <span className="muted">{a.station_name}</span></strong>
                    <span className={`cs-badge ${a.health_status === 'Critical' ? 'cs-badge--red' : a.health_status === 'Warning' ? 'cs-badge--amber' : 'cs-badge--lime'}`}>
                      Health {a.health_score}/100 ({a.health_status})
                    </span>
                  </div>
                  <p style={{ fontSize: '0.84rem', color: 'var(--ink-2)' }}>{a.explanation}</p>
                  <p style={{ fontSize: '0.8rem', color: 'var(--cyan)' }}>Recommended Action: {a.recommended_action}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Compass, MapPin, Zap, Clock } from 'lucide-react';
import { useResource } from '../../hooks/useResource';
import { api } from '../../lib/endpoints';
import { CONNECTOR_TYPES } from '../../lib/types';
import { ErrorState, LoadingBlock } from '../../components/ui';

const PRESET_LOCATIONS = [
  { label: 'Koramangala (Central)', lat: 12.9352, lng: 77.6245 },
  { label: 'RVCE Mysore Road', lat: 12.9237, lng: 77.4987 },
  { label: 'Indiranagar 100ft Rd', lat: 12.9784, lng: 77.6408 },
  { label: 'Electronic City', lat: 12.8456, lng: 77.6603 },
  { label: 'Whitefield ITPL', lat: 12.985, lng: 77.7369 },
];

export function Recommend() {
  const navigate = useNavigate();
  const [connector, setConnector] = useState<string>('CCS2');
  const [locIdx, setLocIdx] = useState<number>(0);
  const [minKw, setMinKw] = useState<number>(0);
  const [maxPrice, setMaxPrice] = useState<number>(50);

  const loc = PRESET_LOCATIONS[locIdx];
  const { data, loading, error, reload } = useResource(
    () =>
      api.recommendations({
        connector_type: connector || undefined,
        user_lat: loc.lat,
        user_lng: loc.lng,
        min_power_kw: minKw > 0 ? minKw : undefined,
        max_price: maxPrice < 50 ? maxPrice : undefined,
      }),
    [connector, locIdx, minKw, maxPrice]
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <span className="cs-badge cs-badge--cyan">INTELLIGENT RECOMMENDATION ENGINE</span>
        <h1 style={{ marginTop: 6, fontSize: '1.7rem' }}>Smart Charging Station Finder</h1>
        <p className="muted" style={{ marginTop: 4 }}>
          Transparent multi-factor ranking: Availability (30%), Speed (20%), Distance (20%), Tariff Price (15%), and Low Predicted Demand (15%). Incompatible connectors are strictly excluded.
        </p>
      </div>

      <div className="panel" style={{ padding: 16, borderRadius: 14, display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'flex-end' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }}>
          <span className="muted">Your Vehicle Connector (Strict Filter)</span>
          <select value={connector} onChange={(e) => setConnector(e.target.value)} style={{ padding: '7px 12px', borderRadius: 8 }}>
            <option value="">Any Connector</option>
            {CONNECTOR_TYPES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }}>
          <span className="muted">Reference Location</span>
          <select value={locIdx} onChange={(e) => setLocIdx(Number(e.target.value))} style={{ padding: '7px 12px', borderRadius: 8 }}>
            {PRESET_LOCATIONS.map((p, idx) => (
              <option key={p.label} value={idx}>{p.label}</option>
            ))}
          </select>
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }}>
          <span className="muted">Min Power: <strong className="mono">{minKw} kW</strong></span>
          <input type="range" min={0} max={150} step={10} value={minKw} onChange={(e) => setMinKw(Number(e.target.value))} />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.8rem' }}>
          <span className="muted">Max Price: <strong className="mono">₹{maxPrice}/kWh</strong></span>
          <input type="range" min={16} max={50} step={1} value={maxPrice} onChange={(e) => setMaxPrice(Number(e.target.value))} />
        </label>
      </div>

      {loading && <LoadingBlock rows={5} />}
      {error && <ErrorState message={error} onRetry={reload} />}

      {!loading && !error && data && (
        data.recommendations.length === 0 ? (
          <div className="panel" style={{ padding: 28, borderRadius: 16, textAlign: 'center' }}>
            <Compass size={28} style={{ color: 'var(--amber)', margin: '0 auto 10px' }} />
            <h3>No Compatible Charging Stations Found</h3>
            <p className="muted" style={{ marginTop: 6 }}>
              No active hubs currently match connector <strong>{connector || 'Any'}</strong> under your speed/price filters. ChargeSync never recommends incompatible chargers.
            </p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {data.recommendations.map((rec, idx) => (
              <div
                key={rec.station_id}
                className="panel"
                style={{
                  padding: 20,
                  borderRadius: 16,
                  borderColor: idx === 0 ? 'rgba(0,229,255,0.45)' : undefined,
                  display: 'grid',
                  gridTemplateColumns: 'minmax(0, 1.5fr) minmax(240px, 1fr)',
                  gap: 18,
                  alignItems: 'center',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <span className={`cs-badge ${idx === 0 ? 'cs-badge--lime' : 'cs-badge--cyan'}`}>
                      #{idx + 1} MATCH · SCORE {rec.score}/100
                    </span>
                    <span className="cs-badge cs-badge--cyan">{rec.connector_types.join(' / ')}</span>
                    <span className="mono muted" style={{ fontSize: '0.78rem', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Clock size={12} /> {rec.estimated_wait_min === 0 ? '0 min wait' : `~${rec.estimated_wait_min} min wait`}
                    </span>
                  </div>

                  <h2 style={{ fontSize: '1.22rem' }}>{rec.station_name}</h2>
                  <p className="muted" style={{ fontSize: '0.84rem', display: 'flex', alignItems: 'center', gap: 5 }}>
                    <MapPin size={14} /> {rec.location} · <strong className="mono">{rec.distance_km} km</strong> away
                  </p>

                  <ul style={{ margin: '4px 0 0', paddingLeft: 18, color: 'var(--ink-2)', fontSize: '0.86rem', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {rec.reasons.map((r, ri) => (
                      <li key={ri}>{r}</li>
                    ))}
                  </ul>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
                    <div className="cs-kpi-card" style={{ padding: 10 }}>
                      <span className="cs-kpi-card__label">Free</span>
                      <span className="cs-kpi-card__val" style={{ fontSize: '1.1rem', color: 'var(--lime)' }}>
                        {rec.available_compatible_chargers}/{rec.compatible_chargers}
                      </span>
                    </div>
                    <div className="cs-kpi-card" style={{ padding: 10 }}>
                      <span className="cs-kpi-card__label">Speed</span>
                      <span className="cs-kpi-card__val" style={{ fontSize: '1.1rem', color: 'var(--cyan)' }}>
                        {rec.max_power_kw} kW
                      </span>
                    </div>
                    <div className="cs-kpi-card" style={{ padding: 10 }}>
                      <span className="cs-kpi-card__label">Tariff</span>
                      <span className="cs-kpi-card__val" style={{ fontSize: '1.1rem' }}>₹{rec.price_per_kwh}</span>
                    </div>
                  </div>

                  <div className="mono muted" style={{ fontSize: '0.73rem', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 }}>
                    <span>Avail: {rec.score_breakdown.availability}/30</span>
                    <span>Speed: {rec.score_breakdown.speed}/20</span>
                    <span>Dist: {rec.score_breakdown.distance}/20</span>
                    <span>Price: {rec.score_breakdown.price}/15</span>
                    <span>Load: {rec.score_breakdown.low_demand}/15</span>
                  </div>

                  <div style={{ display: 'flex', gap: 8 }}>
                    <button className="btn btn--primary btn--sm" style={{ flex: 1 }} onClick={() => navigate('/app/stations')}>
                      <Zap size={14} /> Book or Charge Here
                    </button>
                    <button className="btn btn--secondary btn--sm" onClick={() => navigate('/app/map')}>
                      View on Map
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
}

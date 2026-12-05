import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AlertTriangle, MapPin, Search, Zap } from 'lucide-react';
import { useResource } from '../../hooks/useResource';
import { useLiveEvents } from '../../hooks/useLiveEvents';
import { api } from '../../lib/endpoints';
import { CONNECTOR_TYPES, type ConnectorType, type MapStation } from '../../lib/types';
import { ErrorState, LoadingBlock } from '../../components/ui';

function markerStyle(s: MapStation): { color: string; label: string } {
  if (s.available_chargers > 0 && s.unavailable_chargers === 0) return { color: '#22c55e', label: 'Available' };
  if (s.available_chargers > 0 && s.unavailable_chargers > 0) return { color: '#f59e0b', label: 'Partial / Warning' };
  if (s.occupied_chargers > 0) return { color: '#00e5ff', label: 'Occupied' };
  return { color: '#ef4444', label: 'Maintenance / Fault' };
}

export function NetworkMap() {
  const navigate = useNavigate();
  const { data: stations, loading, error, reload } = useResource(() => api.map(), []);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [connector, setConnector] = useState<string>('');
  const [minKw, setMinKw] = useState<number>(0);
  const [maxPrice, setMaxPrice] = useState<number>(50);
  const [onlyAvailable, setOnlyAvailable] = useState(false);

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useLiveEvents((ev) => {
    if (ev.event === 'charger_status_changed' || ev.event === 'session_started' || ev.event === 'session_closed') {
      reload();
    }
  });

  const filtered = useMemo(() => {
    if (!stations) return [];
    const q = search.trim().toLowerCase();
    return stations.filter((s) => {
      if (q && !s.station_name.toLowerCase().includes(q) && !s.location.toLowerCase().includes(q)) return false;
      if (onlyAvailable && s.available_chargers <= 0) return false;
      if (connector && !s.connector_types.includes(connector as ConnectorType)) return false;
      if (minKw > 0 && s.max_power_kw < minKw) return false;
      if (s.price_per_kwh > maxPrice) return false;
      return true;
    });
  }, [stations, search, onlyAvailable, connector, minKw, maxPrice]);

  const selected = useMemo(
    () => filtered.find((s) => s.station_id === selectedId) ?? filtered[0] ?? null,
    [filtered, selectedId]
  );

  // Initialize real Leaflet + OpenStreetMap map once
  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;
    const map = L.map(mapContainerRef.current, {
      center: [12.9352, 77.6245], // Bengaluru Metro
      zoom: 11,
      zoomControl: true,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, [loading]);

  // Render PostgreSQL station markers on Leaflet map
  useEffect(() => {
    const group = layerGroupRef.current;
    if (!group) return;
    group.clearLayers();

    filtered.forEach((s) => {
      const st = markerStyle(s);
      const isSel = selected?.station_id === s.station_id;
      const marker = L.circleMarker([s.latitude, s.longitude], {
        radius: isSel ? 12 : 9,
        color: isSel ? '#ffffff' : st.color,
        weight: isSel ? 3 : 2,
        fillColor: st.color,
        fillOpacity: 0.85,
      });

      marker.bindPopup(
        `<div style="font-family:system-ui,sans-serif;min-width:190px;color:#0f172a">
          <strong>${s.station_name}</strong><br/>
          <span style="font-size:12px;color:#475569">${s.location}</span><br/>
          <div style="margin-top:6px;font-size:12px">
            <b>${s.available_chargers}/${s.total_chargers}</b> free · Up to <b>${s.max_power_kw} kW</b><br/>
            Tariff: <b>₹${s.price_per_kwh}/kWh</b> · Predicted: <b>${s.forecast_load_kw} kW</b>
          </div>
        </div>`
      );
      marker.on('click', () => setSelectedId(s.station_id));
      marker.addTo(group);
    });
  }, [filtered, selected]);

  // Smooth flyTo when user selects a station
  useEffect(() => {
    if (selected && mapRef.current) {
      mapRef.current.flyTo([selected.latitude, selected.longitude], Math.max(mapRef.current.getZoom(), 12), {
        duration: 0.6,
      });
    }
  }, [selected?.station_id]);

  if (loading) return <LoadingBlock rows={6} />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <span className="cs-badge cs-badge--cyan">OPENSTREETMAP · LEAFLET GEOSPATIAL MAP</span>
        <h1 style={{ marginTop: 6, fontSize: '1.65rem' }}>Interactive Charging Network Map</h1>
        <p className="muted" style={{ marginTop: 4 }}>
          Real OpenStreetMap geographic tiles plotting live PostgreSQL station coordinates, availability, tariffs, and predicted demand.
        </p>
      </div>

      {/* Search & Filters */}
      <div className="panel" style={{ padding: 14, borderRadius: 14, display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center' }}>
        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem', minWidth: 200 }}>
          <span className="muted">Search Station / Area</span>
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <Search size={14} style={{ position: 'absolute', left: 10, color: 'var(--steel)' }} />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="e.g. Indiranagar, RVCE…"
              style={{ padding: '6px 10px 6px 30px', borderRadius: 8, width: '100%' }}
            />
          </div>
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem' }}>
          <span className="muted">Connector</span>
          <select value={connector} onChange={(e) => setConnector(e.target.value)} style={{ padding: '6px 10px', borderRadius: 8 }}>
            <option value="">All connectors</option>
            {CONNECTOR_TYPES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem' }}>
          <span className="muted">Min Speed: <strong className="mono">{minKw} kW</strong></span>
          <input type="range" min={0} max={180} step={10} value={minKw} onChange={(e) => setMinKw(Number(e.target.value))} />
        </label>

        <label style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: '0.78rem' }}>
          <span className="muted">Max Tariff: <strong className="mono">₹{maxPrice}/kWh</strong></span>
          <input type="range" min={15} max={50} step={1} value={maxPrice} onChange={(e) => setMaxPrice(Number(e.target.value))} />
        </label>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.84rem', marginTop: 14 }}>
          <input type="checkbox" checked={onlyAvailable} onChange={(e) => setOnlyAvailable(e.target.checked)} />
          Available only
        </label>

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 10, fontSize: '0.75rem' }} className="mono">
          <span style={{ color: '#22c55e' }}>● Available</span>
          <span style={{ color: '#00e5ff' }}>● Occupied</span>
          <span style={{ color: '#f59e0b' }}>● Partial</span>
          <span style={{ color: '#ef4444' }}>● Maint/Fault</span>
        </div>
      </div>

      <div className="cs-grid-asym">
        {/* Real Leaflet Geographic Map Container */}
        <div
          ref={mapContainerRef}
          style={{
            height: 490,
            width: '100%',
            borderRadius: 16,
            border: '1px solid var(--line-strong)',
            overflow: 'hidden',
            zIndex: 1,
          }}
        />

        {/* Selected Station Inspector Panel */}
        <div className="panel" style={{ padding: 20, borderRadius: 16, display: 'flex', flexDirection: 'column', gap: 12 }}>
          {selected ? (
            <>
              <div>
                <span className="cs-badge cs-badge--lime">{markerStyle(selected).label}</span>
                <h2 style={{ marginTop: 8, fontSize: '1.18rem' }}>{selected.station_name}</h2>
                <p className="muted" style={{ fontSize: '0.84rem', marginTop: 4, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <MapPin size={14} /> {selected.location}
                </p>
                <p className="mono muted" style={{ fontSize: '0.74rem', marginTop: 3 }}>
                  GPS: {selected.latitude.toFixed(4)}° N, {selected.longitude.toFixed(4)}° E
                </p>
              </div>

              <div className="cs-kpi-grid" style={{ gridTemplateColumns: 'repeat(2, 1fr)' }}>
                <div className="cs-kpi-card" style={{ padding: 10 }}>
                  <span className="cs-kpi-card__label">Free Chargers</span>
                  <span className="cs-kpi-card__val" style={{ fontSize: '1.2rem', color: 'var(--lime)' }}>
                    {selected.available_chargers}/{selected.total_chargers}
                  </span>
                </div>
                <div className="cs-kpi-card" style={{ padding: 10 }}>
                  <span className="cs-kpi-card__label">Predicted Load</span>
                  <span className="cs-kpi-card__val" style={{ fontSize: '1.2rem', color: 'var(--cyan)' }}>
                    {selected.forecast_load_kw} kW
                  </span>
                </div>
                <div className="cs-kpi-card" style={{ padding: 10 }}>
                  <span className="cs-kpi-card__label">Tariff</span>
                  <span className="cs-kpi-card__val" style={{ fontSize: '1.2rem' }}>₹{selected.price_per_kwh}</span>
                </div>
                <div className="cs-kpi-card" style={{ padding: 10 }}>
                  <span className="cs-kpi-card__label">Utilization</span>
                  <span className="cs-kpi-card__val" style={{ fontSize: '1.2rem' }}>{selected.utilization_pct}%</span>
                </div>
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 7, maxHeight: 200, overflowY: 'auto' }}>
                {selected.chargers.map((ch) => (
                  <div
                    key={ch.charger_id}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 10,
                      background: 'var(--bg-2)',
                      border: '1px solid var(--line)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: '0.84rem' }}>#{ch.charger_id} {ch.hardware_model}</strong>
                      <div className="mono muted" style={{ fontSize: '0.73rem' }}>
                        {ch.max_power_kw} kW · {ch.connector_type}
                      </div>
                    </div>
                    <span
                      className={`cs-badge ${
                        ch.status === 'Available'
                          ? 'cs-badge--lime'
                          : ch.status === 'Occupied'
                            ? 'cs-badge--cyan'
                            : 'cs-badge--red'
                      }`}
                    >
                      {ch.failure_prob_score >= 0.65 && <AlertTriangle size={11} />}
                      {ch.status}
                    </span>
                  </div>
                ))}
              </div>

              <div style={{ display: 'flex', gap: 8, marginTop: 'auto' }}>
                <button className="btn btn--primary btn--sm" style={{ flex: 1 }} onClick={() => navigate('/app/stations')}>
                  <Zap size={14} /> Book / Charge
                </button>
                <button className="btn btn--secondary btn--sm" onClick={() => navigate('/app/recommend')}>
                  Smart Finder
                </button>
              </div>
            </>
          ) : (
            <p className="muted">No stations match your active filters.</p>
          )}
        </div>
      </div>
    </div>
  );
}

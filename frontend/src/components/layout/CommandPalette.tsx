import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  Bot,
  Calendar,
  Car,
  Compass,
  Cpu,
  LayoutDashboard,
  Map as MapIcon,
  Search,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../lib/endpoints';
import type { AssistantResponse } from '../../lib/types';

interface CmdItem {
  id: string;
  label: string;
  hint: string;
  to: string;
  operatorOnly?: boolean;
  icon: typeof LayoutDashboard;
}

const COMMANDS: CmdItem[] = [
  { id: 'overview', label: 'Command Overview', hint: 'KPIs, live flow & analytics', to: '/app', icon: LayoutDashboard },
  { id: 'map', label: 'Interactive Network Map', hint: 'Geospatial Bengaluru hubs', to: '/app/map', icon: MapIcon },
  { id: 'recommend', label: 'Smart Station Finder', hint: 'Compatible station ranking', to: '/app/recommend', icon: Compass },
  { id: 'stations', label: 'Stations & Chargers', hint: 'Inventory & status controls', to: '/app/stations', icon: Zap },
  { id: 'bookings', label: 'Reservations', hint: 'Conflict-free slot bookings', to: '/app/bookings', icon: Calendar },
  { id: 'charging', label: 'Charging Session Cockpit', hint: 'Live session, kWh & billing', to: '/app/charging', icon: Zap },
  { id: 'fleet', label: 'Fleet & Garage', hint: 'Registered EVs & users', to: '/app/fleet', icon: Car },
  { id: 'assistant', label: 'AI Charging Assistant', hint: 'Authorized natural-language queries', to: '/app/assistant', icon: Bot },
  { id: 'telemetry', label: 'JSONB Telemetry Stream', hint: 'Sensor logs & anomaly flags', to: '/app/telemetry', operatorOnly: true, icon: Activity },
  { id: 'insights', label: 'AI Intelligence & Reports', hint: 'Demand forecast & health scores', to: '/app/insights', operatorOnly: true, icon: Cpu },
];

export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const navigate = useNavigate();
  const { isOperator } = useAuth();
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [aiReply, setAiReply] = useState<AssistantResponse | null>(null);
  const [asking, setAsking] = useState(false);

  const visible = useMemo(() => {
    const allowed = COMMANDS.filter((c) => isOperator || !c.operatorOnly);
    const q = query.trim().toLowerCase();
    if (!q) return allowed;
    return allowed.filter(
      (c) => c.label.toLowerCase().includes(q) || c.hint.toLowerCase().includes(q) || c.to.includes(q)
    );
  }, [isOperator, query]);

  useEffect(() => {
    setActiveIdx(0);
    setAiReply(null);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIdx((i) => (visible.length ? (i + 1) % visible.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIdx((i) => (visible.length ? (i - 1 + visible.length) % visible.length : 0));
      } else if (e.key === 'Enter' && visible[activeIdx]) {
        e.preventDefault();
        navigate(visible[activeIdx].to);
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, visible, activeIdx, navigate, onClose]);

  if (!open) return null;

  const askQuick = async () => {
    if (!query.trim()) return;
    setAsking(true);
    try {
      const res = await api.assistant(query.trim());
      setAiReply(res);
    } catch {
      setAiReply(null);
    } finally {
      setAsking(false);
    }
  };

  return (
    <div className="cmd-backdrop" role="dialog" aria-modal="true" aria-label="Command palette" onClick={onClose}>
      <div className="cmd-dialog" onClick={(e) => e.stopPropagation()}>
        <div className="cmd-input-row">
          <Search size={18} style={{ color: 'var(--cyan)' }} aria-hidden />
          <input
            autoFocus
            className="cmd-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a screen or ask ChargeSync AI (e.g. cheapest station)..."
          />
          <span className="cs-kbd">ESC</span>
        </div>

        <div className="cmd-list">
          {visible.map((item, idx) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={`cmd-item ${idx === activeIdx ? 'cmd-item--active' : ''}`}
                onMouseEnter={() => setActiveIdx(idx)}
                onClick={() => {
                  navigate(item.to);
                  onClose();
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <Icon size={16} aria-hidden />
                  <span>
                    <strong style={{ display: 'block', fontSize: '0.88rem' }}>{item.label}</strong>
                    <small style={{ color: 'var(--steel)', fontSize: '0.76rem' }}>{item.hint}</small>
                  </span>
                </span>
                <span className="cs-kbd">{item.to}</span>
              </button>
            );
          })}

          {query.trim().length > 3 && (
            <div style={{ padding: '8px 6px', borderTop: '1px solid var(--line)', marginTop: 6 }}>
              <button
                type="button"
                className="cmd-item"
                style={{ color: 'var(--lime)' }}
                onClick={askQuick}
                disabled={asking}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <Sparkles size={15} aria-hidden />
                  <span>{asking ? 'Querying authorized platform data…' : `Ask AI Assistant: "${query.trim()}"`}</span>
                </span>
                <span className="cs-kbd">AI</span>
              </button>
              {aiReply && (
                <div
                  style={{
                    marginTop: 8,
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: 'var(--bg-2)',
                    border: '1px solid var(--line-strong)',
                    fontSize: '0.84rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                    <span className="cs-badge cs-badge--cyan">{aiReply.data_type}</span>
                    <button
                      type="button"
                      className="btn btn--ghost btn--sm"
                      style={{ padding: '2px 8px', fontSize: '0.74rem' }}
                      onClick={() => {
                        navigate('/app/assistant');
                        onClose();
                      }}
                    >
                      Open Assistant
                    </button>
                  </div>
                  <p style={{ color: 'var(--ink)' }}>{aiReply.answer}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

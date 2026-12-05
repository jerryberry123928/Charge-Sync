import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  Activity,
  Bot,
  Calendar,
  Car,
  ChevronLeft,
  ChevronRight,
  Compass,
  Cpu,
  LayoutDashboard,
  LogOut,
  Map as MapIcon,
  Search,
  Zap,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useLiveEvents } from '../../hooks/useLiveEvents';
import { displayName, initials } from '../../lib/format';
import { PageTransition } from '../motion/MotionPrimitives';
import { CommandPalette } from './CommandPalette';

interface NavItem {
  to: string;
  label: string;
  driverLabel?: string;
  operatorOnly?: boolean;
  group: 'CORE' | 'INTELLIGENCE';
  icon: typeof LayoutDashboard;
}

export const APP_NAV: NavItem[] = [
  { to: '/app', label: 'Command Centre', driverLabel: 'Overview', group: 'CORE', icon: LayoutDashboard },
  { to: '/app/map', label: 'Network Map', group: 'CORE', icon: MapIcon },
  { to: '/app/stations', label: 'Stations', group: 'CORE', icon: Zap },
  { to: '/app/bookings', label: 'Bookings', group: 'CORE', icon: Calendar },
  { to: '/app/charging', label: 'EV Cockpit', driverLabel: 'Charging', group: 'CORE', icon: Zap },
  { to: '/app/fleet', label: 'Fleet', driverLabel: 'Garage', group: 'CORE', icon: Car },
  { to: '/app/recommend', label: 'Smart Finder', group: 'INTELLIGENCE', icon: Compass },
  { to: '/app/assistant', label: 'AI Assistant', group: 'INTELLIGENCE', icon: Bot },
  { to: '/app/telemetry', label: 'Telemetry', operatorOnly: true, group: 'INTELLIGENCE', icon: Activity },
  { to: '/app/insights', label: 'AI Insights', operatorOnly: true, group: 'INTELLIGENCE', icon: Cpu },
];

export function AppShell() {
  const { user, isOperator, logout } = useAuth();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const { connected: wsLive } = useLiveEvents();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!user) return null;
  const signOut = () => logout(true);
  const items = APP_NAV.filter((n) => isOperator || !n.operatorOnly);
  const name = displayName(user);
  const coreItems = items.filter((i) => i.group === 'CORE');
  const aiItems = items.filter((i) => i.group === 'INTELLIGENCE');

  const renderLink = (n: NavItem) => {
    const Icon = n.icon;
    const text = isOperator ? n.label : n.driverLabel ?? n.label;
    const isActive = n.to === '/app' ? location.pathname === '/app' : location.pathname.startsWith(n.to);
    return (
      <NavLink key={n.to} to={n.to} end={n.to === '/app'} className="cs-nav__item" title={text}>
        {isActive && (
          <motion.span
            layoutId="cs-nav-active-pill"
            className="cs-nav__active-bg"
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
          />
        )}
        <Icon size={16} aria-hidden />
        {!collapsed && <span>{text}</span>}
      </NavLink>
    );
  };

  return (
    <div className={`cs-shell ${collapsed ? 'cs-shell--collapsed' : ''}`}>
      <aside className="cs-sidebar" aria-label="Primary navigation">
        <div className="cs-sidebar__head">
          <Link to="/app" className="cs-brand" title="ChargeSync">
            <span className="cs-brand__mark" aria-hidden>
              <Zap size={15} strokeWidth={2.6} />
            </span>
            {!collapsed && <span>CHARGESYNC</span>}
          </Link>
          <button
            type="button"
            className="btn btn--ghost btn--sm"
            style={{ padding: '4px 6px' }}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setCollapsed((c) => !c)}
          >
            {collapsed ? <ChevronRight size={14} /> : <ChevronLeft size={14} />}
          </button>
        </div>

        <nav className="cs-nav">
          {!collapsed && <div className="cs-nav__group">Operations</div>}
          {coreItems.map(renderLink)}

          {!collapsed && <div className="cs-nav__group">Intelligence</div>}
          {aiItems.map(renderLink)}
        </nav>

        <div className="cs-sidebar__foot">
          <div className="user-chip" title={user.email} style={{ justifyContent: collapsed ? 'center' : 'flex-start' }}>
            <span className="avatar" style={{ background: 'var(--cyan-soft)', color: 'var(--cyan)', border: '1px solid rgba(0,212,255,0.3)' }}>
              {initials(name)}
            </span>
            {!collapsed && (
              <span className="user-chip__text">
                <strong style={{ color: 'var(--ink)', fontSize: '0.84rem' }}>{name}</strong>
                <small style={{ color: 'var(--steel)', fontSize: '0.73rem' }}>{isOperator ? 'Station Operator' : 'EV Driver'}</small>
              </span>
            )}
          </div>
          <button className="btn btn--secondary btn--sm" onClick={signOut} title="Sign out" style={{ justifyContent: 'center' }}>
            <LogOut size={14} aria-hidden />
            {!collapsed && <span>Sign out</span>}
          </button>
        </div>
      </aside>

      <div className="cs-main-wrap">
        <header className="cs-topbar">
          <button type="button" className="cs-cmd-trigger" onClick={() => setCmdOpen(true)}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <Search size={14} />
              <span>Command palette or AI query…</span>
            </span>
            <span className="cs-kbd">⌘K</span>
          </button>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="cs-live-pill" title={wsLive ? 'Authenticated WebSocket live telemetry active' : 'REST connected'}>
              <span className="cs-live-dot" />
              {wsLive ? 'WS LIVE' : 'ONLINE'}
            </span>
            <span className="cs-badge cs-badge--cyan">{isOperator ? 'OPERATOR' : 'EV_USER'}</span>
          </div>
        </header>

        <main id="main" className="cs-content" tabIndex={-1}>
          <PageTransition key={location.pathname}>
            <Outlet />
          </PageTransition>
        </main>
      </div>

      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} />
    </div>
  );
}

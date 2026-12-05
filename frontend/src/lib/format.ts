const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
const inrShort = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const num = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 1 });

export const formatINR = (v: number | null | undefined, short = false) =>
  v === null || v === undefined ? '—' : (short ? inrShort : inr).format(Number(v));

export const formatNumber = (v: number | null | undefined) => (v === null || v === undefined ? '—' : num.format(Number(v)));

export const formatKwh = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${num.format(Number(v))} kWh`);

export const formatKw = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${num.format(Number(v))} kW`);

export const formatPercent = (v: number | null | undefined, digits = 0) =>
  v === null || v === undefined ? '—' : `${(Number(v) * 100).toFixed(digits)}%`;

export function formatDateTime(iso: string | null | undefined) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function formatDate(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

export function formatTime(iso: string | null | undefined) {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
}

export function formatDuration(minutes: number | null | undefined) {
  if (minutes === null || minutes === undefined) return '—';
  const m = Math.max(0, Math.round(minutes));
  const h = Math.floor(m / 60);
  return h ? (m % 60 ? `${h} h ${m % 60} min` : `${h} h`) : `${m} min`;
}

export function elapsedSince(iso: string, now = Date.now()) {
  const sec = Math.max(0, Math.floor((now - new Date(iso).getTime()) / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

/** Value for <input type="datetime-local"> in the browser's local time. */
export function toLocalInput(d: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function roundToNextQuarter(d = new Date()) {
  const out = new Date(d);
  out.setSeconds(0, 0);
  out.setMinutes(Math.ceil((out.getMinutes() + 1) / 15) * 15);
  return out;
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('');

export const displayName = (u: { fname?: string; lname?: string; name?: string; email: string }) =>
  u.name || [u.fname, u.lname].filter(Boolean).join(' ') || u.email;

export const firstName = (u: { fname?: string; name?: string; email: string }) =>
  u.fname || u.name?.split(' ')[0] || u.email.split('@')[0];

import { Link } from 'react-router-dom';

/** Wordmark: a lightning-stroke "C" plus the name, set tight like the reference wordmark. */
export function Logo({ to = '/' }: { to?: string }) {
  return (
    <Link to={to} className="logo" aria-label="ChargeSync home">
      <svg viewBox="0 0 28 28" width="26" height="26" aria-hidden>
        <path d="M20.5 6.2A10 10 0 1 0 20.5 21.8" fill="none" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round" />
        <path d="M15.6 7.5 10.8 15h4.4l-1.8 5.6 5.2-8h-4.4l1.4-5.1Z" fill="#4c7cf0" />
      </svg>
      <span>ChargeSync</span>
    </Link>
  );
}

import { ButtonLink } from '../components/ui';
import { Logo } from '../components/brand/Logo';

export function NotFound() {
  return (
    <div className="fullscreen-center" style={{ padding: 24 }}>
      <div style={{ textAlign: 'center', maxWidth: 420 }} className="stack">
        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <Logo />
        </div>
        <h1 style={{ fontSize: 'var(--t-2xl)' }}>This page isn’t on the map.</h1>
        <p className="muted">The link may be old, or the page has moved. Head back to the start.</p>
        <div>
          <ButtonLink to="/">Go to home</ButtonLink>
        </div>
      </div>
    </div>
  );
}

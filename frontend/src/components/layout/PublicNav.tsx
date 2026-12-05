import { Logo } from '../brand/Logo';
import { ButtonLink } from '../ui';
import { useAuth } from '../../context/AuthContext';
import { MobileMenu } from './MobileMenu';
import { Link } from 'react-router-dom';

const LINKS = [
  { href: '#top', label: 'Home' },
  { href: '#about', label: 'About' },
  { href: '#features', label: 'Features' },
  { href: '#stations', label: 'Station' },
  { href: '#support', label: 'Support' },
];

export function PublicNav() {
  const { user } = useAuth();
  const account = user ? (
    <Link className="nav-link" to="/app">Dashboard</Link>
  ) : (
    <Link className="nav-link" to="/login">Log in</Link>
  );
  return (
    <header className="topbar topbar--public">
      <Logo />
      <nav className="topbar__links" aria-label="Main">
        {LINKS.map((l) => (
          <a key={l.href} className="nav-link" href={l.href}>
            {l.label}
          </a>
        ))}
      </nav>
      <div className="topbar__end">
        {account}
        <ButtonLink to={{ hash: '#support' }} size="sm" className="topbar__cta">
          Contact us
        </ButtonLink>
        <MobileMenu>
          {LINKS.map((l) => (
            <a key={l.href} className="nav-link" href={l.href}>
              {l.label}
            </a>
          ))}
          {account}
        </MobileMenu>
      </div>
    </header>
  );
}

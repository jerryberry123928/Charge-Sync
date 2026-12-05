import { useEffect, useState, type ReactNode } from 'react';
import { Menu, X } from 'lucide-react';
import { useLocation } from 'react-router-dom';

/** Hamburger toggle + slide-down sheet used by both navbars below 900px. */
export function MobileMenu({ children, label = 'Menu' }: { children: ReactNode; label?: string }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname, location.hash]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div className="mobile-menu">
      <button className="icon-btn mobile-menu__toggle" aria-expanded={open} aria-controls="mobile-sheet" onClick={() => setOpen((o) => !o)}>
        {open ? <X size={20} /> : <Menu size={20} />}
        <span className="sr-only">{label}</span>
      </button>
      {open && (
        <div id="mobile-sheet" className="mobile-menu__sheet" onClick={(e) => (e.target as HTMLElement).closest('a,button') && setOpen(false)}>
          {children}
        </div>
      )}
    </div>
  );
}

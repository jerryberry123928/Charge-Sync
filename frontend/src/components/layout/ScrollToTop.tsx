import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

/** Scroll to top on route change; scroll to the anchor when the URL has a hash. */
export function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      document.getElementById(hash.slice(1))?.scrollIntoView();
      return;
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

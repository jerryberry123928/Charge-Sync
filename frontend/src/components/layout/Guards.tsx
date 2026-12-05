import type { ReactNode } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { Spinner } from '../ui';

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, checking, signedOut } = useAuth();
  const location = useLocation();
  if (checking) {
    return (
      <div className="fullscreen-center">
        <Spinner size={28} label="Checking your session" />
      </div>
    );
  }
  if (!user && signedOut) return <Navigate to="/" replace />;
  if (!user) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return <>{children}</>;
}

/** Operator-only screens. Drivers are sent to the overview (the API would return 403 anyway). */
export function RequireOperator({ children }: { children: ReactNode }) {
  const { isOperator } = useAuth();
  if (!isOperator) return <Navigate to="/app" replace />;
  return <>{children}</>;
}

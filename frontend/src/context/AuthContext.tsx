import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getToken, onUnauthorized, setToken } from '../lib/api';
import { api } from '../lib/endpoints';
import type { AuthUser } from '../lib/types';

interface AuthState {
  user: AuthUser | null;
  /** True while the stored token is being verified on first load. */
  checking: boolean;
  isOperator: boolean;
  /** True after the user pressed "Sign out" (as opposed to a session expiring). */
  signedOut: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (body: { fname: string; lname: string; email: string; phone_no: string; password: string }) => Promise<AuthUser>;
  /** Pass true when the user chose to sign out; false/omitted when the session expired. */
  logout: (userInitiated?: boolean) => void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(() => Boolean(getToken()));
  const [signedOut, setSignedOut] = useState(false);

  const logout = useCallback((userInitiated = false) => {
    setToken(null);
    setSignedOut(userInitiated);
    setUser(null);
  }, []);

  // Restore an existing session from the stored JWT.
  useEffect(() => {
    if (!getToken()) return;
    api.auth
      .me()
      .then((me) => {
        const [fname, ...rest] = (me.name || '').split(' ');
        setUser({ ...me, fname, lname: rest.join(' ') });
      })
      .catch(() => setToken(null))
      .finally(() => setChecking(false));
  }, []);

  // Any 401 on an authenticated request (expired / invalid token) signs the user out.
  useEffect(() => {
    onUnauthorized(() => logout(false));
    return () => onUnauthorized(null);
  }, [logout]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.auth.login(email, password);
    setToken(res.access_token);
    setSignedOut(false);
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(
    async (body: { fname: string; lname: string; email: string; phone_no: string; password: string }) => {
      const res = await api.auth.register({ ...body, role: 'EV_USER' });
      setToken(res.access_token);
      setSignedOut(false);
      setUser(res.user);
      return res.user;
    },
    []
  );

  const value = useMemo(
    () => ({ user, checking, signedOut, isOperator: user?.role === 'OPERATOR', login, register, logout }),
    [user, checking, signedOut, login, register, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/** For screens that only render behind <RequireAuth>. */
export function useCurrentUser(): AuthUser & { isOperator: boolean } {
  const { user, isOperator } = useAuth();
  if (!user) throw new Error('useCurrentUser used outside an authenticated route');
  return { ...user, isOperator };
}

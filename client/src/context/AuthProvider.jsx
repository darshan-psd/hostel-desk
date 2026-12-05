import { useCallback, useEffect, useMemo, useState } from 'react';
import { authApi } from '@/api/auth.api.js';
import { onSessionExpired, refreshSession, tokenStore } from '@/api/http.js';
import { AuthContext } from './auth-context.js';

export default function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', user: null });

  // Restore the session from the refresh cookie on first load.
  useEffect(() => {
    let cancelled = false;
    refreshSession()
      .then(({ user }) => {
        if (!cancelled) setState({ status: 'authenticated', user });
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'guest', user: null });
      });

    const unsubscribe = onSessionExpired(() => setState({ status: 'guest', user: null }));
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  /** Adopt a session issued by the API (sign-in or registration). */
  const establishSession = useCallback(({ accessToken, user }) => {
    tokenStore.set(accessToken);
    setState({ status: 'authenticated', user });
    return user;
  }, []);

  const login = useCallback(
    async (identifier, password) => establishSession(await authApi.login(identifier, password)),
    [establishSession],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      tokenStore.clear();
      setState({ status: 'guest', user: null });
    }
  }, []);

  const setUser = useCallback((user) => {
    setState((current) => ({ ...current, user }));
  }, []);

  const refreshUser = useCallback(async () => {
    const user = await authApi.me();
    setUser(user);
    return user;
  }, [setUser]);

  const value = useMemo(
    () => ({ ...state, login, logout, setUser, refreshUser, establishSession }),
    [state, login, logout, setUser, refreshUser, establishSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

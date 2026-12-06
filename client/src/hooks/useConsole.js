import { useMemo } from 'react';
import { consoleApi } from '@/api/console.api.js';
import { ROLE_META } from '@/constants/roles.js';
import { useAuth } from './useAuth.js';

/** The complaint-console API and portal base path ("/admin", "/warden"…) for the signed-in manager. */
export function useConsole() {
  const { user } = useAuth();
  const role = user?.role;
  return useMemo(() => ({ role, api: consoleApi(role), base: ROLE_META[role]?.home ?? '/admin', isAdmin: role === 'admin' }), [role]);
}

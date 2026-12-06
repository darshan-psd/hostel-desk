import { useCallback, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '@/hooks/useAuth.js';
import { ROLE_META } from '@/constants/roles.js';

export const FILTER_KEYS = ['preset', 'from', 'to', 'hostelId', 'blockId', 'floorId', 'roomId', 'categoryId', 'priority', 'status', 'staffId'];
const LIST_KEYS = ['priority', 'status'];
const STORAGE_KEY = 'dsu.reports.filters';

export const PRESET_OPTIONS = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'this_week', label: 'This week' },
  { value: 'last_week', label: 'Last week' },
  { value: 'this_month', label: 'This month' },
  { value: 'last_month', label: 'Last month' },
  { value: 'last_30_days', label: 'Last 30 days' },
  { value: 'last_90_days', label: 'Last 90 days' },
  { value: 'this_year', label: 'This year' },
  { value: 'last_year', label: 'Last year' },
  { value: 'custom', label: 'Custom range' },
];

/**
 * One filter state for every Reports & Analytics page. It lives in the URL (so
 * views are shareable and Back works) and is remembered for the session, so
 * moving between report pages keeps the same filters.
 */
export function useReportFilters() {
  const [params, setParams] = useSearchParams();

  useEffect(() => {
    if (FILTER_KEYS.some((k) => params.has(k))) return;
    const saved = sessionStorage.getItem(STORAGE_KEY);
    if (saved) setParams(new URLSearchParams(saved), { replace: true });
  }, [params, setParams]);

  const filters = useMemo(() => {
    const out = { preset: 'last_30_days' };
    for (const key of FILTER_KEYS) {
      const value = params.get(key);
      if (!value) continue;
      out[key] = LIST_KEYS.includes(key) ? value.split(',').filter(Boolean) : value;
    }
    return out;
  }, [params]);

  const apply = useCallback(
    (next) => {
      const search = new URLSearchParams();
      for (const key of FILTER_KEYS) {
        const value = next[key];
        if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) continue;
        if ((key !== 'from' && key !== 'to') || next.preset === 'custom') search.set(key, Array.isArray(value) ? value.join(',') : String(value));
      }
      for (const [k, v] of params) if (!FILTER_KEYS.includes(k)) search.set(k, v);
      sessionStorage.setItem(STORAGE_KEY, new URLSearchParams([...search].filter(([k]) => FILTER_KEYS.includes(k))).toString());
      setParams(search);
    },
    [params, setParams],
  );

  const clear = useCallback(() => {
    sessionStorage.removeItem(STORAGE_KEY);
    setParams(new URLSearchParams({ preset: 'last_30_days' }));
  }, [setParams]);

  /** Stable string for effect dependencies. */
  const key = FILTER_KEYS.map((k) => `${k}=${[].concat(filters[k] ?? '').join('|')}`).join('&');
  return { filters, apply, clear, key };
}

/** Base path of the analytics section for the signed-in role ("/admin/analytics", "/warden/analytics"…). */
export function useReportsBase() {
  const { user } = useAuth();
  const home = ROLE_META[user?.role]?.home ?? '/admin';
  return { base: `${home}/analytics`, home, role: user?.role, isAdmin: user?.role === 'admin', isStaff: user?.role === 'staff' };
}

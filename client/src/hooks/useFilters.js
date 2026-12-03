import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

/**
 * Filter state kept in the URL query string, so filtered views are shareable,
 * survive reloads, and dashboard cards can link straight to a filtered list.
 *
 * @param {string[]} keys  filter names to read
 * @returns {{ filters: Record<string,string>, page: number, update: (changes: object) => void,
 *            setPage: (page: number) => void, clear: () => void, activeCount: number, queryKey: string }}
 */
export function useFilters(keys) {
  const [params, setParams] = useSearchParams();
  const queryKey = params.toString();

  const filters = useMemo(
    () => Object.fromEntries(keys.map((key) => [key, params.get(key) ?? ''])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryKey, keys.join(',')],
  );
  const page = Number(params.get('page')) || 1;

  const update = useCallback(
    (changes, { resetPage = true } = {}) => {
      setParams(
        (previous) => {
          const next = new URLSearchParams(previous);
          for (const [key, value] of Object.entries(changes)) {
            if (value === '' || value === null || value === undefined || value === false) next.delete(key);
            else next.set(key, String(value));
          }
          if (resetPage && !('page' in changes)) next.delete('page');
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const setPage = useCallback((value) => update({ page: value > 1 ? value : '' }, { resetPage: false }), [update]);
  const clear = useCallback(() => setParams(new URLSearchParams(), { replace: true }), [setParams]);
  const activeCount = keys.filter((key) => filters[key]).length;

  return { filters, page, update, setPage, clear, activeCount, queryKey };
}

import { useAsync } from '@/hooks/useAsync.js';
import { useConsole } from '@/hooks/useConsole.js';

/** Categories (with problems), hostels (with blocks), staff, departments and supervisors for console filters and dialogs (scoped by the server). */
export function useLookups(reloadKey = 0) {
  const { api, role } = useConsole();
  return useAsync((signal) => api.complaints.lookups({ signal }), [reloadKey, role]);
}

export const toOptions = (items = [], label = (item) => item.name) =>
  items.map((item) => ({ value: item.id, label: label(item) }));

import { useAsync } from '@/hooks/useAsync.js';
import { adminApi } from '@/api/admin.api.js';

/** Categories (with problems), hostels (with blocks) and active staff for admin filters and dialogs. */
export function useLookups(reloadKey = 0) {
  return useAsync((signal) => adminApi.complaints.lookups({ signal }), [reloadKey]);
}

export const toOptions = (items = [], label = (item) => item.name) =>
  items.map((item) => ({ value: item.id, label: label(item) }));

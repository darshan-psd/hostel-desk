import { useState } from 'react';
import { DEFAULT_PAGE_SIZE } from '@/constants/pagination.js';

/**
 * Client-side paging for tables that receive all their rows at once.
 * The page is clamped when the row count shrinks (e.g. after a filter or reload).
 */
export function usePagedRows(rows = [], pageSize = DEFAULT_PAGE_SIZE, enabled = true) {
  const [requested, setPage] = useState(1);
  const total = rows?.length ?? 0;
  const active = enabled && total > pageSize;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requested, pages);
  const visible = active ? rows.slice((page - 1) * pageSize, page * pageSize) : rows ?? [];
  return { visible, page, setPage, total, pageSize, active };
}

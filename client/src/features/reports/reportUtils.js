import { useState } from 'react';
import { useAsync } from '@/hooks/useAsync.js';
import { useReportFilters } from './useReportFilters.js';

/** Shared formatting, colours and data hooks for the Reports & Analytics pages. */

export const fmtNum = (v, unit = '') => (v === null || v === undefined ? '—' : `${v}${unit}`);
export const fmtHours = (v) => (v === null || v === undefined ? '—' : v >= 48 ? `${Math.round((v / 24) * 10) / 10} d` : `${v} h`);
export const fmtDate = (v) => (v ? new Date(v.length === 10 ? `${v}T00:00:00` : v).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtPeriod = (p) => (p ? (p.start === p.end ? fmtDate(p.start) : `${fmtDate(p.start)} – ${fmtDate(p.end)}`) : '');


export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
export const SEVERITY = { emergency: '#dc3c3d', high: '#f18a59', medium: '#fbb315', low: '#257de0' };

/** Status pipeline groups (5 slots, fixed colours) so 13 statuses never exceed the palette. */
export const STATUS_GROUPS = [
  { key: 'pending', label: 'Pending', statuses: ['submitted', 'reviewed', 'reopened'], color: SERIES[0] },
  { key: 'assigned', label: 'Assigned', statuses: ['assigned', 'accepted'], color: SERIES[6] },
  { key: 'progress', label: 'In progress', statuses: ['in_progress', 'completed', 'admin_review'], color: SERIES[1] },
  { key: 'resolved', label: 'Resolved', statuses: ['resolved', 'verified', 'closed'], color: SERIES[5] },
  { key: 'void', label: 'Rejected / cancelled', statuses: ['rejected', 'cancelled'], color: '#94a3b8' },
];
export function groupStatuses(rows = []) {
  return STATUS_GROUPS.map((g) => ({ ...g, value: rows.filter((r) => g.statuses.includes(r.key)).reduce((s, r) => s + r.value, 0) }));
}

/**
 * Loads a report for the current global filters. `refresh()` bypasses the
 * server's short cache. Stale requests are aborted, so rapid filter changes
 * never race.
 */
export function useReport(loader, extraDeps = []) {
  const state = useReportFilters();
  const [fresh, setFresh] = useState(0);
  const result = useAsync((signal) => loader(state.filters, { signal, fresh: fresh > 0 }), [state.key, fresh, ...extraDeps]);
  return { ...state, ...result, refresh: () => setFresh((n) => n + 1) };
}


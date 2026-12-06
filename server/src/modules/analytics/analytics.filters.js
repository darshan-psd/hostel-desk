import { z } from 'zod';
import { env } from '../../config/env.js';
import { COMPLAINT_STATUSES, PRIORITIES } from '../../constants/complaints.js';
import { ApiError } from '../../utils/ApiError.js';
import { addDaysIso, isoWeekday, monthPeriod, previousPeriod, todayIso } from '../../utils/time.js';
import { complaintScopeSql } from '../access/scope.js';

/**
 * Global analytics filters, shared by every dashboard, report table and PDF.
 * The period is always a closed range of calendar dates [start, end] in the
 * institution timezone; SQL turns it into [start 00:00, end+1 00:00).
 */
export const PRESETS = [
  'today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month',
  'last_30_days', 'last_90_days', 'this_year', 'last_year', 'custom',
];

const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const id = z.coerce.number().int().positive();
const list = (allowed) =>
  z.union([z.string(), z.array(z.string())]).optional()
    .transform((value) => (value === undefined ? undefined : (Array.isArray(value) ? value : value.split(',')).map((v) => v.trim()).filter(Boolean)))
    .pipe(z.array(z.enum(allowed)).optional());

export const filterShape = {
  preset: z.enum(PRESETS).default('last_30_days'),
  from: date.optional(),
  to: date.optional(),
  hostelId: id.optional(),
  blockId: id.optional(),
  floorId: id.optional(),
  roomId: id.optional(),
  categoryId: id.optional(),
  staffId: id.optional(),
  priority: list(PRIORITIES),
  status: list(COMPLAINT_STATUSES),
};
export const filterSchema = z.object(filterShape);

/** Resolve a preset (or custom range) to { start, end } in the institution timezone. */
export function resolvePeriod({ preset = 'last_30_days', from, to }, today = todayIso()) {
  const [y, m] = today.split('-').map(Number);
  const weekStart = addDaysIso(today, 1 - isoWeekday(today));
  switch (preset) {
    case 'today': return { start: today, end: today };
    case 'yesterday': { const d = addDaysIso(today, -1); return { start: d, end: d }; }
    case 'this_week': return { start: weekStart, end: today };
    case 'last_week': return { start: addDaysIso(weekStart, -7), end: addDaysIso(weekStart, -1) };
    case 'this_month': return { start: monthPeriod(y, m).start, end: today };
    case 'last_month': return m === 1 ? monthPeriod(y - 1, 12) : monthPeriod(y, m - 1);
    case 'last_90_days': return { start: addDaysIso(today, -89), end: today };
    case 'this_year': return { start: `${y}-01-01`, end: today };
    case 'last_year': return { start: `${y - 1}-01-01`, end: `${y - 1}-12-31` };
    case 'custom': {
      if (!from || !to) throw ApiError.validation('Choose both dates for a custom range.', { from: 'Required', to: 'Required' });
      if (from > to) throw ApiError.validation('The start date must be on or before the end date.', { from: 'Start must be before end' });
      if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 1100) throw ApiError.validation('Choose a range of at most three years.', { to: 'Too long' });
      return { start: from, end: to };
    }
    default: return { start: addDaysIso(today, -29), end: today };
  }
}

/** Filters + resolved period + previous period, ready for the SQL builders. */
export function normalizeFilters(raw) {
  const filters = filterSchema.parse(raw ?? {});
  const period = resolvePeriod(filters);
  return { ...filters, period, previous: previousPeriod(period.start, period.end) };
}

/** Joins every complaint analytics query starts from (alias c, room r, block b, hostel h, floor fl). */
export const COMPLAINT_FROM = `
  complaints c
  JOIN rooms r ON r.id = c.room_id
  JOIN blocks b ON b.id = r.block_id
  JOIN hostels h ON h.id = b.hostel_id
  JOIN floors fl ON fl.id = r.floor_id`;

/** A small parameter collector: add(value) → "$n". */
export function params() {
  const values = [];
  const add = (value) => {
    values.push(value);
    return `$${values.length}`;
  };
  return { values, add };
}

/**
 * WHERE conditions for the caller's data scope + the dimension filters
 * (everything except dates). All values are bound parameters.
 */
export function complaintWhere(filters, scope, add) {
  const where = ['c.deleted_at IS NULL'];
  const scoped = complaintScopeSql(scope, add);
  if (scoped) where.push(`(${scoped})`);
  // Maintenance staff only ever see complaints they were assigned to.
  if (scope?.role === 'staff') {
    where.push(`EXISTS (SELECT 1 FROM complaint_assignments sa WHERE sa.complaint_id = c.id AND sa.staff_id = ${add(scope.userId)})`);
  }
  if (!scope || (!scope.all && !['warden', 'estate_manager', 'supervisor', 'staff'].includes(scope.role))) where.push('FALSE');
  if (filters.hostelId) where.push(`h.id = ${add(filters.hostelId)}`);
  if (filters.blockId) where.push(`b.id = ${add(filters.blockId)}`);
  if (filters.floorId) where.push(`fl.id = ${add(filters.floorId)}`);
  if (filters.roomId) where.push(`r.id = ${add(filters.roomId)}`);
  if (filters.categoryId) where.push(`c.category_id = ${add(filters.categoryId)}`);
  if (filters.priority?.length) where.push(`c.priority::text = ANY(${add(filters.priority)}::text[])`);
  if (filters.status?.length) where.push(`c.status::text = ANY(${add(filters.status)}::text[])`);
  if (filters.staffId) {
    where.push(`EXISTS (SELECT 1 FROM complaint_assignments fa WHERE fa.complaint_id = c.id AND fa.staff_id = ${add(filters.staffId)})`);
  }
  return where.join(' AND ');
}

/** SQL bounds of a period: [start 00:00, end+1 00:00) in the institution timezone. */
export function bounds(period, add) {
  const tz = add(env.APP_TIMEZONE);
  return {
    t0: `((${add(period.start)}::date)::timestamp AT TIME ZONE ${tz})`,
    t1: `((${add(period.end)}::date + 1)::timestamp AT TIME ZONE ${tz})`,
    tz,
  };
}

/** A compact, stable key for a filter set (used for caching and duplicate protection). */
export function filtersKey(filters) {
  const keys = ['hostelId', 'blockId', 'floorId', 'roomId', 'categoryId', 'staffId', 'priority', 'status'];
  return keys.filter((k) => filters[k] !== undefined && filters[k] !== null && !(Array.isArray(filters[k]) && !filters[k].length))
    .map((k) => `${k}=${Array.isArray(filters[k]) ? [...filters[k]].sort().join('|') : filters[k]}`).join(';') || 'all';
}

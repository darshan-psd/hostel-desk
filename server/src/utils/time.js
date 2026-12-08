import { env } from '../config/env.js';

/** Calendar parts of `date` in the institution timezone (or `timeZone`). */
export function zonedParts(date = new Date(), timeZone = env.APP_TIMEZONE) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, Number(part.value)]),
  );
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour };
}

// ─── SQL fragments: calendar dates in the institution timezone ──────────────
// A bare `::date` or date_trunc() on a timestamptz uses the database session's
// timezone, which is UTC on most servers. Always go through these instead.

const TZ_SQL = `'${env.APP_TIMEZONE.replaceAll("'", "''")}'`;

/** The instant a YYYY-MM-DD placeholder starts (`created_at >= …`). */
export const dayStartSql = (placeholder) => `((${placeholder}::date)::timestamp AT TIME ZONE ${TZ_SQL})`;
/** The instant the day after a YYYY-MM-DD placeholder starts (`created_at < …`). */
export const dayEndSql = (placeholder) => `((${placeholder}::date + 1)::timestamp AT TIME ZONE ${TZ_SQL})`;
/** Local wall-clock timestamp of a timestamptz expression, for date_trunc() and ::date. */
export const localSql = (expression) => `(${expression} AT TIME ZONE ${TZ_SQL})`;

const pad = (value) => String(value).padStart(2, '0');
const isoDate = (year, month, day) => `${year}-${pad(month)}-${pad(day)}`;
const lastDayOf = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Today's date (YYYY-MM-DD) in the institution timezone. */
export function todayIso(timeZone = env.APP_TIMEZONE) {
  const { year, month, day } = zonedParts(new Date(), timeZone);
  return isoDate(year, month, day);
}

/** { start, end } (inclusive, YYYY-MM-DD) of the calendar month containing `year-month`. */
export function monthPeriod(year, month) {
  return { start: isoDate(year, month, 1), end: isoDate(year, month, lastDayOf(year, month)) };
}

/** The month before the current one, in the institution timezone. */
export function previousMonthPeriod(now = new Date(), timeZone = env.APP_TIMEZONE) {
  const { year, month } = zonedParts(now, timeZone);
  return month === 1 ? monthPeriod(year - 1, 12) : monthPeriod(year, month - 1);
}

/** The period of the same length immediately before [start, end]. Months map to the previous calendar month. */
export function previousPeriod(start, end) {
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  if (sd === 1 && ed === lastDayOf(ey, em) && sy === ey && sm === em) {
    return sm === 1 ? monthPeriod(sy - 1, 12) : monthPeriod(sy, sm - 1);
  }
  const days = Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / 86_400_000) + 1;
  const prevEnd = new Date(Date.UTC(sy, sm - 1, sd) - 86_400_000);
  const prevStart = new Date(prevEnd.getTime() - (days - 1) * 86_400_000);
  return { start: prevStart.toISOString().slice(0, 10), end: prevEnd.toISOString().slice(0, 10) };
}

/** Format a timestamp for emails and reports, e.g. "05 Dec 2026, 10:42 am". */
export function formatInstitutionDateTime(value, timeZone = env.APP_TIMEZONE) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-IN', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(value));
}

export function formatInstitutionDate(value, timeZone = env.APP_TIMEZONE) {
  if (!value) return '—';
  const date = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T12:00:00Z`) : new Date(value);
  return new Intl.DateTimeFormat('en-IN', { timeZone, day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}

// ─── Calendar helpers for analytics periods and report schedules ────────────

/** Shift a YYYY-MM-DD date by `days` (calendar arithmetic, timezone-free). */
export function addDaysIso(iso, days) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** ISO weekday of a YYYY-MM-DD date: Monday = 1 … Sunday = 7. */
export function isoWeekday(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() || 7;
}

/** The UTC instant of a wall-clock time in `timeZone` (handles DST by re-checking the offset). */
export function zonedWallTimeToUtc(year, month, day, hour = 0, minute = 0, timeZone = env.APP_TIMEZONE) {
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const offsetAt = (instant) => {
    const p = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
        .formatToParts(new Date(instant))
        .filter((part) => part.type !== 'literal')
        .map((part) => [part.type, Number(part.value)]),
    );
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - instant;
  };
  let guess = wall - offsetAt(wall);
  guess = wall - offsetAt(guess);
  return new Date(guess);
}

/** YYYY-MM-DD of `date` in `timeZone`. */
export function zonedIsoDate(date = new Date(), timeZone = env.APP_TIMEZONE) {
  const { year, month, day } = zonedParts(date, timeZone);
  return isoDate(year, month, day);
}

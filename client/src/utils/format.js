const dateFormatter = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const dateTimeFormatter = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});
const relativeFormatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

const toDate = (value) => (value instanceof Date ? value : new Date(value));

export function formatDate(value) {
  if (!value) return '—';
  return dateFormatter.format(toDate(value));
}

export function formatDateTime(value) {
  if (!value) return '—';
  return dateTimeFormatter.format(toDate(value));
}

const UNITS = [
  ['year', 365 * 24 * 3600],
  ['month', 30 * 24 * 3600],
  ['week', 7 * 24 * 3600],
  ['day', 24 * 3600],
  ['hour', 3600],
  ['minute', 60],
];

/** "3 hours ago", "yesterday", "just now". */
export function formatRelative(value) {
  if (!value) return '—';
  const seconds = Math.round((toDate(value).getTime() - Date.now()) / 1000);
  if (Math.abs(seconds) < 45) return 'just now';
  for (const [unit, size] of UNITS) {
    if (Math.abs(seconds) >= size) return relativeFormatter.format(Math.round(seconds / size), unit);
  }
  return relativeFormatter.format(Math.round(seconds / 60), 'minute');
}

export function getInitials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function firstName(name = '') {
  return name.trim().split(/\s+/)[0] ?? '';
}

export function greeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

const ORDINALS = ['', '1st', '2nd', '3rd', '4th', '5th', '6th'];
export function formatAcademicYear(year) {
  return year ? `${ORDINALS[year] ?? `${year}th`} year` : '—';
}

/**
 * Per-field value normalisation. Every function takes a raw cell
 * ({ t, v, w?, f? } as stored from the spreadsheet, or a plain string from an
 * administrator correction) and returns { value, display, issues }.
 *   value   — normalised value (null when empty)
 *   display — the original text, for "original vs normalised" in the preview
 *   issues  — [{ code, severity: 'error'|'warning'|'info', message, suggestion? }]
 * Nothing is truncated or guessed: anything uncertain becomes an error.
 */

const PLACEHOLDERS = new Set(['-', '--', '---', '.', '?', 'na', 'n/a', 'n.a.', 'nil', 'null', 'none', 'not available', 'not applicable', 'nan', '#n/a']);
const issue = (code, severity, message, suggestion) => ({ code, severity, message, ...(suggestion ? { suggestion } : {}) });

/** Wrap a correction string as a text cell. */
export const textCell = (value) => (value === null || value === undefined ? null : { t: 's', v: String(value) });

/** Original text of a cell as the spreadsheet showed it. */
export function cellText(cell) {
  if (!cell) return '';
  if (cell.w !== undefined && cell.w !== null && cell.t !== 's') return String(cell.w);
  if (cell.v === null || cell.v === undefined) return '';
  return String(cell.v);
}

/**
 * Classify emptiness. Zero and FALSE are values, not empty.
 * @returns {{ empty: boolean, placeholder?: boolean, blocking?: object }}
 */
export function inspect(cell) {
  if (!cell || cell.t === 'z' || cell.v === null || cell.v === undefined) return { empty: true };
  if (cell.f) {
    return { empty: false, blocking: issue('formula', 'error', 'The cell contains a formula. Formulas are not evaluated.', 'Replace the formula with its value (Paste Special → Values).') };
  }
  if (cell.t === 'e') return { empty: false, blocking: issue('cell_error', 'error', `The cell shows a spreadsheet error (${cell.w ?? 'error'}).`, 'Fix or clear the cell.') };
  if (cell.t === 's') {
    const text = String(cell.v);
    if (!text.trim()) return { empty: true };
    if (PLACEHOLDERS.has(text.trim().toLowerCase())) return { empty: true, placeholder: true };
    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(text)) {
      return { empty: false, blocking: issue('control_characters', 'error', 'The value contains hidden control characters.', 'Retype the value.') };
    }
  }
  return { empty: false };
}

function result(cell, value, issues = []) {
  return { value, display: cellText(cell), issues };
}

/** Run the emptiness/formula checks shared by every field. */
function pre(cell) {
  const state = inspect(cell);
  if (state.blocking) return { done: result(cell, null, [state.blocking]) };
  if (state.empty) {
    return { done: result(cell, null, state.placeholder ? [issue('placeholder', 'info', `"${cellText(cell).trim()}" was treated as empty.`)] : []) };
  }
  return { state };
}

const collapse = (s) => s.normalize('NFC').replace(/\s+/g, ' ').trim();
/** Text that a spreadsheet would execute if exported unprotected. */
const looksLikeFormula = (s) => /^[=+@]/.test(s) || /^-[^\d]/.test(s);

/** Names: tidy whitespace only; keep case, initials, dots and every script. */
export function normaliseName(cell) {
  const p = pre(cell);
  if (p.done) return p.done;
  if (cell.t !== 's') return result(cell, null, [issue('invalid_type', 'error', 'A name must be text.')]);
  const value = collapse(String(cell.v));
  if (looksLikeFormula(value)) return result(cell, null, [issue('suspicious_value', 'error', 'The name starts with a formula character.', 'Remove the leading =, + or @.')]);
  if (!/\p{L}/u.test(value)) return result(cell, null, [issue('invalid_format', 'error', 'The name has no letters.')]);
  if (/[<>{}\\|$%^*_=~`]/.test(value) || /\d/.test(value)) {
    return result(cell, null, [issue('invalid_format', 'error', 'The name contains digits or symbols.', 'Use letters, spaces, dots, apostrophes and hyphens only.')]);
  }
  if (value.length < 2 || value.length > 120) return result(cell, null, [issue('invalid_length', 'error', 'The name must be 2–120 characters.')]);
  return result(cell, value);
}

/**
 * Register / roll numbers: always text. Upper case is the university rule
 * (the database only accepts A–Z, 0–9, "/" and "-"). Numeric cells are accepted
 * only when no digit can have been lost.
 */
export function normaliseIdentifier(cell) {
  const p = pre(cell);
  if (p.done) return p.done;
  const issues = [];
  let text;
  if (cell.t === 'n') {
    const shown = cell.w !== undefined ? String(cell.w).trim() : '';
    if (/e\+?\d/i.test(shown) || !Number.isSafeInteger(cell.v) || Math.abs(cell.v) >= 1e15) {
      return result(cell, null, [issue('precision_loss', 'error', 'The spreadsheet stored this identifier as a number and digits may have been lost.', 'Format the column as Text and re-enter the value.')]);
    }
    // A number format such as 00000 keeps the leading zeros in the displayed text.
    text = /^\d+$/.test(shown) ? shown : String(cell.v);
    issues.push(issue('numeric_identifier', 'warning', 'Stored as a number in the spreadsheet; check that no leading zeros were lost.', 'Format the column as Text.'));
  } else if (cell.t === 's') {
    text = String(cell.v).trim();
  } else {
    return result(cell, null, [issue('invalid_type', 'error', 'A register number must be text.')]);
  }
  if (/\s/.test(text)) return result(cell, null, [issue('invalid_format', 'error', 'The register number contains spaces.', `Use ${text.replace(/\s+/g, '')} if that is the correct number.`)]);
  const value = text.toUpperCase();
  if (!/^[A-Z0-9/-]{3,30}$/.test(value)) {
    return result(cell, null, [issue('invalid_format', 'error', 'A register number has 3–30 letters, digits, "/" or "-".')]);
  }
  return result(cell, value, issues);
}

const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;

/** Emails: trimmed and lower-cased (the sign-in system compares emails in lower case). Domains are never corrected. */
export function normaliseEmail(cell) {
  const p = pre(cell);
  if (p.done) return p.done;
  if (cell.t !== 's') return result(cell, null, [issue('invalid_type', 'error', 'An email address must be text.')]);
  const text = String(cell.v).trim();
  if (/[,;\s]/.test(text)) return result(cell, null, [issue('invalid_format', 'error', 'Enter a single email address without spaces.')]);
  if (text.length > 254 || !EMAIL_RE.test(text) || text.split('@')[0].length > 64 || /\.\./.test(text)) {
    return result(cell, null, [issue('invalid_format', 'error', `"${text}" is not a valid email address.`)]);
  }
  return result(cell, text.toLowerCase());
}

/**
 * Phones: Indian mobiles become 10 digits (9876543210 / +91 98765 43210 / 09876543210 / 919876543210).
 * Other +country numbers are kept with "+" (8–15 digits). Nothing is truncated.
 */
export function normalisePhone(cell) {
  const p = pre(cell);
  if (p.done) return p.done;
  let text;
  if (cell.t === 'n') {
    if (!Number.isSafeInteger(cell.v)) return result(cell, null, [issue('precision_loss', 'error', 'The phone number was stored as a number and may have lost digits.', 'Format the column as Text.')]);
    text = String(cell.v);
  } else if (cell.t === 's') {
    text = String(cell.v).trim();
  } else {
    return result(cell, null, [issue('invalid_type', 'error', 'A phone number must be text or digits.')]);
  }
  if (/[a-z@]/i.test(text)) return result(cell, null, [issue('invalid_format', 'error', 'The phone number contains letters.')]);
  const plus = text.startsWith('+');
  const digits = text.replace(/[\s().-]/g, '').replace(/^\+/, '');
  if (!/^\d+$/.test(digits)) return result(cell, null, [issue('invalid_format', 'error', 'The phone number contains unexpected characters.')]);
  let m;
  if ((m = /^(?:91|0)?([6-9]\d{9})$/.exec(digits)) && (!plus || digits.startsWith('91'))) return result(cell, m[1]);
  if (plus && !digits.startsWith('91') && digits.length >= 8 && digits.length <= 15) {
    return result(cell, `+${digits}`, [issue('international_phone', 'info', 'International number kept as entered.')]);
  }
  return result(cell, null, [issue('invalid_format', 'error', `"${text}" is not a valid mobile number.`, 'Use a 10-digit Indian mobile number, optionally with +91.')]);
}

const YEAR_WORDS = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, final: null };
const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6 };

/** Academic year 1–6 from 1, "1st Year", "First Year", "Year 1", "I Year", "II". */
export function normaliseAcademicYear(cell) {
  const p = pre(cell);
  if (p.done) return p.done;
  let n = null;
  if (cell.t === 'n') n = Number.isInteger(cell.v) ? cell.v : null;
  else if (cell.t === 's') {
    const t = String(cell.v).trim().toLowerCase().replace(/[.\-_]/g, ' ').replace(/\s+/g, ' ').replace(/\b(year|yr|of|study)\b/g, '').trim();
    if (/^\d$/.test(t)) n = Number(t);
    else if (/^\d(st|nd|rd|th)$/.test(t)) n = Number(t[0]);
    else if (t in YEAR_WORDS) n = YEAR_WORDS[t];
    else if (t in ROMAN) n = ROMAN[t];
  }
  if (!Number.isInteger(n) || n < 1 || n > 6) {
    return result(cell, null, [issue('invalid_format', 'error', `"${cellText(cell)}" is not an academic year.`, 'Use 1–6, "1st Year", "First Year" or "I Year".')]);
  }
  return result(cell, n);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const pad = (n) => String(n).padStart(2, '0');
function isoIfValid(y, m, d) {
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  if (y < 1990 || y > 2100) return null;
  return `${y}-${pad(m)}-${pad(d)}`;
}

/**
 * Dates: Excel date cells, YYYY-MM-DD, "12 Jun 2025", "Jun 12, 2025" and
 * DD-MM-YYYY / DD/MM/YYYY when unambiguous (day > 12 or day = month).
 * 03/04/2025 could be 3 April or 4 March, so it must be corrected.
 */
export function normaliseDate(cell) {
  const p = pre(cell);
  if (p.done) return p.done;
  if (cell.t === 'd') {
    const d = new Date(cell.v);
    if (Number.isNaN(d.getTime())) return result(cell, null, [issue('invalid_date', 'error', 'The date is not valid.')]);
    // SheetJS returns local-midnight dates; read the calendar date in UTC after rounding to the nearest day.
    const rounded = new Date(Math.round(d.getTime() / 86_400_000) * 86_400_000);
    const iso = isoIfValid(rounded.getUTCFullYear(), rounded.getUTCMonth() + 1, rounded.getUTCDate());
    return iso ? result(cell, iso) : result(cell, null, [issue('invalid_date', 'error', 'The date is out of range.')]);
  }
  if (cell.t === 'n') return result(cell, null, [issue('ambiguous_date', 'error', 'The date was stored as a plain number.', 'Format the cell as a date or type it as YYYY-MM-DD.')]);
  const text = String(cell.v).trim();
  let m;
  let iso = null;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text))) iso = isoIfValid(+m[1], +m[2], +m[3]);
  else if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(text))) {
    const [a, b, y] = [+m[1], +m[2], +m[3]];
    if (a <= 12 && b <= 12 && a !== b) {
      return result(cell, null, [issue('ambiguous_date', 'error', `"${text}" could be day/month or month/day.`, 'Type the date as YYYY-MM-DD, e.g. 2025-06-12.')]);
    }
    iso = a > 12 ? isoIfValid(y, b, a) : b > 12 ? null : isoIfValid(y, b, a);
  } else if ((m = /^(\d{1,2})[\s-]([a-z]{3,9})[\s-,]+(\d{4})$/i.exec(text))) {
    const mi = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    if (mi >= 0) iso = isoIfValid(+m[3], mi + 1, +m[1]);
  } else if ((m = /^([a-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})$/i.exec(text))) {
    const mi = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase());
    if (mi >= 0) iso = isoIfValid(+m[3], mi + 1, +m[2]);
  }
  return iso ? result(cell, iso) : result(cell, null, [issue('invalid_date', 'error', `"${text}" is not a valid date.`, 'Use YYYY-MM-DD.')]);
}

/** Expected graduation: a date, or a year (stored as the end of that academic year). */
export function normaliseGraduation(cell, { graduationMonthDay = '05-31' } = {}) {
  const p = pre(cell);
  if (p.done) return p.done;
  const text = cellText(cell).trim();
  if ((cell.t === 'n' && Number.isInteger(cell.v) && cell.v >= 1990 && cell.v <= 2100) || /^\d{4}$/.test(text)) {
    const year = cell.t === 'n' ? cell.v : Number(text);
    if (year < 1990 || year > 2100) return result(cell, null, [issue('invalid_date', 'error', 'The year is out of range.')]);
    return result(cell, `${year}-${graduationMonthDay}`, [issue('year_only', 'info', `Year only: stored as ${year}-${graduationMonthDay}.`)]);
  }
  return normaliseDate(cell);
}

/** Free text (course, batch, bed): tidy whitespace; numbers become their displayed text. */
export function normaliseText(cell, { max = 80 } = {}) {
  const p = pre(cell);
  if (p.done) return p.done;
  if (cell.t === 'b') return result(cell, null, [issue('invalid_type', 'error', 'Expected text, found TRUE/FALSE.')]);
  const value = collapse(cell.t === 'n' ? cellText(cell) : String(cell.v));
  if (looksLikeFormula(value)) return result(cell, null, [issue('suspicious_value', 'error', 'The value starts with a formula character.')]);
  if (value.length > max) return result(cell, null, [issue('invalid_length', 'error', `Maximum ${max} characters.`)]);
  return result(cell, value);
}

/** Hostel / block / department names as text (resolved against the database later). */
export function normaliseLocation(cell) {
  return normaliseText(cell, { max: 120 });
}

/** Room numbers stay text: 001, A-101 and B203 are all valid. Upper case matches the database rule. */
export function normaliseRoom(cell) {
  const p = pre(cell);
  if (p.done) return p.done;
  const issues = [];
  let text;
  if (cell.t === 'n') {
    const shown = cell.w !== undefined ? String(cell.w).trim() : String(cell.v);
    if (!Number.isInteger(cell.v)) return result(cell, null, [issue('invalid_format', 'error', 'Room numbers cannot have decimals.')]);
    text = /^\d+$/.test(shown) ? shown : String(cell.v);
  } else if (cell.t === 's') text = String(cell.v).trim();
  else return result(cell, null, [issue('invalid_type', 'error', 'A room number must be text.')]);
  text = text.replace(/^room\s*(no\.?|number)?\s*/i, '').toUpperCase();
  if (!/^[A-Z0-9-]{1,20}$/.test(text)) return result(cell, null, [issue('invalid_format', 'error', `"${cellText(cell)}" is not a room number.`, 'Use letters, digits and "-" only, e.g. 101 or A-101.')]);
  return result(cell, text, issues);
}

/** Sections: "A", "a" and "Section A" are the same. */
export function normaliseSection(cell) {
  const p = pre(cell);
  if (p.done) return p.done;
  const value = cellText(cell).trim().replace(/^(section|sec)\b[\s.:-]*/i, '').toUpperCase();
  if (!/^[A-Z0-9-]{1,10}$/.test(value)) return result(cell, null, [issue('invalid_format', 'error', `"${cellText(cell)}" is not a section.`, 'Use up to 10 letters, digits or "-", e.g. A.')]);
  return result(cell, value);
}

/** Floor numbers: 0–200, "Ground"/"G" = 0, "1st floor" = 1. */
export function normaliseFloor(cell) {
  const p = pre(cell);
  if (p.done) return p.done;
  const t = cellText(cell).trim().toLowerCase().replace(/floor/g, '').trim();
  let n = null;
  if (['g', 'ground', 'gf'].includes(t)) n = 0;
  else if (/^-?\d{1,3}(st|nd|rd|th)?$/.test(t)) n = parseInt(t, 10);
  if (n === null || n < -5 || n > 200) return result(cell, null, [issue('invalid_format', 'error', `"${cellText(cell)}" is not a floor number.`)]);
  return result(cell, n);
}

export const NORMALISERS = {
  name: normaliseName,
  identifier: normaliseIdentifier,
  email: normaliseEmail,
  phone: normalisePhone,
  academicYear: normaliseAcademicYear,
  date: normaliseDate,
  graduation: normaliseGraduation,
  text: normaliseText,
  location: normaliseLocation,
  department: normaliseLocation,
  room: normaliseRoom,
  section: normaliseSection,
  floor: normaliseFloor,
};

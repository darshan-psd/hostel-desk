import { FIELDS, FIELD_BY_KEY, REQUIRED_FIELDS, ROLL_NUMBER_ALIASES } from './import.fields.js';

/**
 * Automatic column mapping. Deterministic and local: no data leaves the server.
 * Priority: 1 canonical field name → 2 field label → 3 approved alias →
 * 4 similarity *suggestion* (never final until an administrator confirms) → 5 manual.
 * Column order never matters, and nothing is mapped from position alone.
 */

const TOKEN_SYNONYMS = { number: 'no', num: 'no', nbr: 'no', nos: 'no', '#': 'no', mob: 'mobile', ph: 'phone', tel: 'phone', telephone: 'phone', id: 'id' };

/** trim → lower case → punctuation, "_" and "-" to spaces → collapse spaces → token synonyms ("Number" ≡ "No"). */
export function normaliseHeader(header) {
  const text = String(header ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\be[\s_-]+mail\b/g, 'email')
    .replace(/#/g, ' # ')
    .replace(/[_\-./\\:;,()[\]{}'"`|*?!]+/g, ' ')
    .replace(/[^\p{L}\p{N}#&\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.split(' ').map((t) => TOKEN_SYNONYMS[t] ?? t).join(' ');
}

const key = (text) => normaliseHeader(text);

/** Build the alias dictionary (normalised alias → field). */
export function aliasDictionary({ rollNumberIsRegisterNumber = true } = {}) {
  const dict = new Map();
  for (const field of FIELDS) for (const alias of field.aliases) dict.set(key(alias), field.key);
  if (rollNumberIsRegisterNumber) for (const alias of ROLL_NUMBER_ALIASES) dict.set(key(alias), 'register_number');
  return dict;
}

/** Sørensen–Dice similarity on character bigrams (0–1). */
export function similarity(a, b) {
  const grams = (s) => {
    const t = s.replace(/\s+/g, '');
    const out = new Map();
    for (let i = 0; i < t.length - 1; i += 1) out.set(t.slice(i, i + 2), (out.get(t.slice(i, i + 2)) ?? 0) + 1);
    return out;
  };
  if (!a || !b) return 0;
  if (a === b) return 1;
  const ga = grams(a);
  const gb = grams(b);
  let overlap = 0;
  for (const [g, n] of ga) overlap += Math.min(n, gb.get(g) ?? 0);
  const total = [...ga.values(), ...gb.values()].reduce((s, n) => s + n, 0);
  return total ? (2 * overlap) / total : 0;
}

const SUGGEST_THRESHOLD = 0.8;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Check that sample values look like the field. A mismatch never maps silently:
 * the column is downgraded to a suggestion with a warning.
 */
export function sampleWarnings(field, samples) {
  const values = samples.map((s) => String(s ?? '').trim()).filter(Boolean).slice(0, 25);
  if (!values.length) return [];
  const share = (test) => values.filter(test).length / values.length;
  const digits = (v) => v.replace(/[\s+()-]/g, '');
  const warnings = [];
  if (field === 'email' && share((v) => EMAIL_RE.test(v)) < 0.6) warnings.push('Most values are not email addresses.');
  if (['mobile', 'alternate_mobile'].includes(field)) {
    if (share((v) => v.includes('@')) > 0) warnings.push('Some values look like email addresses, not phone numbers.');
    else if (share((v) => /^\d{8,15}$/.test(digits(v))) < 0.6) warnings.push('Most values are not phone numbers.');
  }
  if (field === 'register_number') {
    if (share((v) => v.includes('@')) > 0) warnings.push('Some values look like email addresses.');
    else if (share((v) => /^(\+?91|0)?[6-9]\d{9}$/.test(digits(v))) >= 0.6) warnings.push('Most values look like phone numbers, not register numbers.');
    else if (share((v) => v.length <= 4) >= 0.6) warnings.push('Most values are very short; check this is not a room number.');
  }
  if (field === 'room_number' && share((v) => v.length > 8) >= 0.6) warnings.push('Most values are long; check this is not a register number.');
  if (field === 'full_name' && share((v) => /^[\d\s+()-]+$/.test(v) || v.includes('@')) >= 0.5) warnings.push('Most values are not names.');
  return warnings;
}

/**
 * @param {Array<{ index: number, header: string, samples?: unknown[] }>} columns
 * @param {{ rollNumberIsRegisterNumber?: boolean, extraChecks?: (field, samples) => string[] }} options
 * @returns {Array<{ index, header, normalized, field, method, confidence, status, confirmed, warnings, suggestion? }>}
 */
export function autoMap(columns, options = {}) {
  const dict = aliasDictionary(options);
  const rollKeys = new Set(ROLL_NUMBER_ALIASES.map(key));
  const counts = new Map();
  for (const c of columns) {
    const n = key(c.header);
    if (n) counts.set(n, (counts.get(n) ?? 0) + 1);
  }

  const mapped = columns.map((column) => {
    const normalized = key(column.header);
    const base = { index: column.index, header: String(column.header ?? ''), normalized, field: null, method: null, confidence: 0, status: 'unmapped', confirmed: false, warnings: [] };
    if (!normalized) return { ...base, warnings: ['Column has no header.'] };
    if (counts.get(normalized) > 1) {
      return { ...base, status: 'conflict', warnings: ['Duplicate column header: choose which column to use and ignore the others.'] };
    }
    let field = null;
    let method = null;
    const rawHeader = String(column.header).trim().toLowerCase();
    if (FIELD_BY_KEY[rawHeader]) [field, method] = [rawHeader, 'canonical'];
    else if (FIELD_BY_KEY[normalized.replace(/ /g, '_')]) [field, method] = [normalized.replace(/ /g, '_'), 'canonical'];
    else {
      const byLabel = FIELDS.find((f) => key(f.label) === normalized);
      if (byLabel) [field, method] = [byLabel.key, 'label'];
      else if (dict.has(normalized)) [field, method] = [dict.get(normalized), 'alias'];
    }
    if (field) {
      const warnings = [...sampleWarnings(field, column.samples ?? []), ...(options.extraChecks?.(field, column.samples ?? []) ?? [])];
      if (warnings.length) return { ...base, field, method: 'suggestion', confidence: 0.6, status: 'suggested', warnings };
      return { ...base, field, method, confidence: 1, status: 'mapped', confirmed: true };
    }
    if (rollKeys.has(normalized)) {
      return { ...base, warnings: ['Roll number is not configured as the register number. Map it manually or ignore it.'] };
    }
    // Priority 4: similarity suggestion only.
    let best = { field: null, score: 0 };
    for (const [alias, f] of dict) {
      const score = similarity(normalized, alias);
      if (score > best.score) best = { field: f, score };
    }
    if (best.score >= SUGGEST_THRESHOLD) {
      return { ...base, field: best.field, method: 'suggestion', confidence: Number(best.score.toFixed(2)), status: 'suggested',
        warnings: [`Possible match for ${FIELD_BY_KEY[best.field].label}; confirm before importing.`] };
    }
    return base;
  });

  // Two columns resolving to one field is a conflict until an administrator chooses.
  const byField = new Map();
  for (const m of mapped) if (m.field) byField.set(m.field, [...(byField.get(m.field) ?? []), m]);
  for (const [field, list] of byField) {
    if (list.length < 2) continue;
    for (const m of list) {
      m.status = 'conflict';
      m.confirmed = false;
      m.warnings.push(`${list.length} columns map to ${FIELD_BY_KEY[field].label}: ${list.map((x) => `"${x.header}"`).join(', ')}. Keep one.`);
    }
  }
  return mapped;
}

/**
 * Apply administrator choices: [{ index, field|null, ignore? }]. A manual choice is final and confirmed.
 * Returns a fresh mapping array; conflicts are recomputed.
 */
export function applyManualMapping(current, choices, headers = [], options = {}) {
  const byIndex = new Map(choices.map((c) => [c.index, c]));
  const next = current.map((m) => {
    const choice = byIndex.get(m.index);
    if (!choice) return { ...m, warnings: [...m.warnings] };
    if (choice.ignore || !choice.field) {
      return { ...m, field: null, method: choice.ignore ? 'ignored' : null, confidence: 0,
        status: choice.ignore ? 'ignored' : 'unmapped', confirmed: Boolean(choice.ignore), warnings: [], manual: true };
    }
    if (!FIELD_BY_KEY[choice.field]) throw new Error(`Unknown field ${choice.field}`);
    return { ...m, field: choice.field, method: m.field === choice.field && m.method !== 'suggestion' ? m.method : 'manual',
      confidence: 1, status: 'mapped', confirmed: true, warnings: [], manual: true };
  });
  // A duplicate header whose twins were all ignored/remapped is mapped again on its own.
  for (const m of next) {
    if (m.status !== 'conflict' || m.field || byIndex.has(m.index)) continue;
    const twins = next.filter((x) => x !== m && x.normalized === m.normalized && x.status !== 'ignored' && !(x.manual && x.field));
    if (twins.length) continue;
    const samples = headers.find((h) => h.index === m.index)?.samples ?? [];
    Object.assign(m, autoMap([{ index: m.index, header: m.header, samples }], options)[0]);
  }
  // Recompute field conflicts. A column left alone after its conflict partner was
  // removed is only *suggested* again: it is never finalised without a choice.
  const byField = new Map();
  for (const m of next) if (m.field) byField.set(m.field, [...(byField.get(m.field) ?? []), m]);
  for (const [field, list] of byField) {
    if (list.length > 1) {
      for (const m of list) {
        m.status = 'conflict';
        m.confirmed = false;
        m.warnings = [`${list.length} columns map to ${FIELD_BY_KEY[field].label}: ${list.map((x) => `"${x.header}"`).join(', ')}. Keep one.`];
      }
    } else if (list[0].status === 'conflict') {
      // The other column was explicitly removed: an exact/alias match stands; anything weaker needs confirmation.
      const exact = ['canonical', 'label', 'alias', 'manual'].includes(list[0].method);
      Object.assign(list[0], exact
        ? { status: 'mapped', confirmed: true, warnings: [] }
        : { status: 'suggested', method: 'suggestion', confirmed: false, warnings: ['Confirm this mapping.'] });
    }
  }
  return next;
}

/**
 * Is the mapping safe to use? Errors block validation and import.
 * @returns {{ ok: boolean, errors: Array<{code, message, field?, columns?}>, warnings: Array<{code, message, columns?}> }}
 */
export function checkMapping(mapping, populatedIndexes = null) {
  const errors = [];
  const warnings = [];
  const final = mapping.filter((m) => m.field && m.status === 'mapped' && m.confirmed);
  for (const m of mapping.filter((x) => x.status === 'conflict')) {
    errors.push({ code: 'mapping_conflict', message: `Column "${m.header || `#${m.index + 1}`}": ${m.warnings.at(-1) ?? 'conflicting mapping'}`, columns: [m.index] });
  }
  for (const field of REQUIRED_FIELDS) {
    if (final.some((m) => m.field === field)) continue;
    const suggested = mapping.find((m) => m.field === field && m.status === 'suggested');
    errors.push(suggested
      ? { code: 'unconfirmed_suggestion', field, message: `Confirm that "${suggested.header}" is ${FIELD_BY_KEY[field].label}.`, columns: [suggested.index] }
      : { code: 'required_unmapped', field, message: `No column is mapped to ${FIELD_BY_KEY[field].label} (required).` });
  }
  for (const m of mapping.filter((x) => x.status === 'suggested' && !REQUIRED_FIELDS.includes(x.field))) {
    warnings.push({ code: 'unconfirmed_suggestion', message: `"${m.header}" may be ${FIELD_BY_KEY[m.field].label}; it is ignored until confirmed.`, columns: [m.index] });
  }
  for (const m of mapping.filter((x) => x.status === 'unmapped')) {
    if (populatedIndexes && !populatedIndexes.has(m.index)) continue;
    warnings.push({ code: 'unmapped_column', message: `Column "${m.header || `#${m.index + 1}`}" is not mapped and will not be imported.`, columns: [m.index] });
  }
  const locationFields = ['hostel', 'block', 'room_number'].filter((f) => final.some((m) => m.field === f));
  if (locationFields.length && !locationFields.includes('room_number')) {
    warnings.push({ code: 'partial_location', message: 'Hostel or block is mapped without Room number; rooms will not be allocated.' });
  }
  return { ok: errors.length === 0, errors, warnings };
}

/** field → column index, for confirmed mappings only. */
export function finalFieldColumns(mapping) {
  return Object.fromEntries(mapping.filter((m) => m.field && m.status === 'mapped' && m.confirmed).map((m) => [m.field, m.index]));
}

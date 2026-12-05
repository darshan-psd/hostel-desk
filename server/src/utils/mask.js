/** "priya.sharma@example.com" → "pr••••••••a@example.com" */
export function maskEmail(email) {
  if (!email || !email.includes('@')) return email ?? '';
  const [local, domain] = email.split('@');
  if (local.length <= 2) return `${local[0]}•@${domain}`;
  const hidden = Math.min(Math.max(local.length - 3, 1), 8);
  return `${local.slice(0, 2)}${'•'.repeat(hidden)}${local.slice(-1)}@${domain}`;
}

/** Normalise a person's name for comparison: case, accents, punctuation and spacing. */
export function normalizeName(name = '') {
  return name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

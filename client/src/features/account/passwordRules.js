// Client-side mirror of the server password policy (server/src/utils/validators.js).

export const PASSWORD_RULES = [
  { id: 'length', label: 'At least 8 characters', test: (value) => value.length >= 8 },
  { id: 'letter', label: 'Includes a letter', test: (value) => /[A-Za-z]/.test(value) },
  { id: 'number', label: 'Includes a number', test: (value) => /\d/.test(value) },
];

const MAX_BYTES = 72;

/** First failing rule as a message, or null if the password is acceptable. */
export function passwordError(value) {
  if (!value) return 'Enter a new password';
  if (new TextEncoder().encode(value).length > MAX_BYTES) return 'Password must be at most 72 characters';
  const failed = PASSWORD_RULES.find((rule) => !rule.test(value));
  return failed ? `Password must meet all requirements (${failed.label.toLowerCase()})` : null;
}

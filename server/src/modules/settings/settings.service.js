import { pool } from '../../config/db.js';

const CACHE_MS = 60_000;
const cache = new Map();

const DEFAULTS = {
  'complaints.sla_hours': { emergency: 4, high: 24, medium: 72, low: 168 },
  'complaints.max_images': 5,
};

/** Read a system setting (cached for a minute), falling back to the built-in default. */
export async function getSetting(key) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const { rows } = await pool.query('SELECT value FROM system_settings WHERE key = $1', [key]);
  const value = rows[0]?.value ?? DEFAULTS[key];
  cache.set(key, { value, expires: Date.now() + CACHE_MS });
  return value;
}

export function clearSettingsCache() {
  cache.clear();
}

export async function getSlaHours() {
  return { ...DEFAULTS['complaints.sla_hours'], ...(await getSetting('complaints.sla_hours')) };
}

export async function getMaxComplaintImages() {
  const value = Number(await getSetting('complaints.max_images'));
  return Number.isInteger(value) && value >= 0 && value <= 10 ? value : DEFAULTS['complaints.max_images'];
}

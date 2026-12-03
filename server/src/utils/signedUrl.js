import crypto from 'node:crypto';
import { env } from '../config/env.js';

const sign = (payload) => crypto.createHmac('sha256', env.fileUrlSecret).update(payload).digest('base64url');

/**
 * Short-lived URL for a protected file. The API only issues one after checking
 * the requester may see the file; the signature then lets an <img> tag load it
 * without an Authorization header.
 * @param {string} kind  e.g. 'complaint-images'
 * @param {number} id
 */
export function signFileUrl(kind, id, ttlMinutes = env.SIGNED_URL_TTL_MINUTES) {
  const exp = Math.floor(Date.now() / 1000) + ttlMinutes * 60;
  return `/api/files/${kind}/${id}?exp=${exp}&sig=${sign(`${kind}:${id}:${exp}`)}`;
}

/** @returns {'ok' | 'expired' | 'invalid'} */
export function verifyFileSignature(kind, id, exp, sig) {
  if (typeof exp !== 'string' || typeof sig !== 'string' || !/^\d{1,12}$/.test(exp)) return 'invalid';
  const expected = Buffer.from(sign(`${kind}:${id}:${exp}`));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) return 'invalid';
  if (Number(exp) < Math.floor(Date.now() / 1000)) return 'expired';
  return 'ok';
}

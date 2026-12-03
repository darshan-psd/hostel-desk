import bcrypt from 'bcryptjs';
import { env } from '../config/env.js';

export function hashPassword(plain) {
  return bcrypt.hash(plain, env.BCRYPT_ROUNDS);
}

export function verifyPassword(plain, hash) {
  return bcrypt.compare(plain, hash);
}

let dummyHashPromise;

/**
 * Spend the same time as a real password check when the account doesn't
 * exist, so response timing doesn't reveal which identifiers are registered.
 */
export async function equaliseLoginTiming(plain) {
  dummyHashPromise ??= bcrypt.hash('timing-equaliser-not-a-real-password', env.BCRYPT_ROUNDS);
  await bcrypt.compare(plain, await dummyHashPromise);
}

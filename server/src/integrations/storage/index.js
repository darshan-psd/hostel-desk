import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';

/**
 * Private file storage on local disk, outside any publicly served folder.
 * Files are only reachable through the signed /api/files routes.
 * The interface (save / open / remove) is small so an object store such as S3
 * can replace it later without touching callers.
 */

function absolutePath(key) {
  const root = path.resolve(env.uploadDir);
  const full = path.resolve(root, key);
  // Defence in depth: keys are generated server-side, but never allow traversal.
  if (!full.startsWith(root + path.sep)) throw new Error('Invalid storage key');
  return full;
}

/**
 * @param {Buffer} buffer
 * @param {{ prefix: string, ext: string }} options
 * @returns {Promise<string>} storage key, e.g. complaints/2026/11/<uuid>.jpg
 */
export async function saveFile(buffer, { prefix, ext }) {
  const now = new Date();
  const key = [
    prefix,
    String(now.getFullYear()),
    String(now.getMonth() + 1).padStart(2, '0'),
    `${crypto.randomUUID()}.${ext}`,
  ].join('/');
  const target = absolutePath(key);
  await fsp.mkdir(path.dirname(target), { recursive: true });
  await fsp.writeFile(target, buffer, { flag: 'wx', mode: 0o640 });
  return key;
}

export async function fileExists(key) {
  try {
    await fsp.access(absolutePath(key));
    return true;
  } catch {
    return false;
  }
}

export function openReadStream(key) {
  return fs.createReadStream(absolutePath(key));
}

export async function removeFile(key) {
  try {
    await fsp.unlink(absolutePath(key));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

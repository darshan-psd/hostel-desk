import fs from 'node:fs/promises';
import path from 'node:path';
import { closePool, pool } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { databaseNameFrom, dropAllTables } from '../src/db/admin.js';
import { runMigrations } from '../src/db/migrator.js';
import { runSeeds } from '../src/db/seeds/index.js';
import { printAccounts } from './print-accounts.js';

if (env.isProd) {
  console.error('✖  db:reset is disabled when NODE_ENV=production.');
  process.exit(1);
}

const withDemo = !process.argv.includes('--no-demo');

/** Uploaded files belong to the rows being deleted, so clear them too (keeps .gitkeep). */
async function clearUploads() {
  const entries = await fs.readdir(env.uploadDir).catch(() => []);
  await Promise.all(
    entries
      .filter((name) => name !== '.gitkeep')
      .map((name) => fs.rm(path.join(env.uploadDir, name), { recursive: true, force: true })),
  );
}

try {
  console.log(`⚠  Resetting database "${databaseNameFrom(env.DATABASE_URL)}" — all data and uploaded files will be deleted.`);
  await dropAllTables(pool);
  await clearUploads();
  await runMigrations();
  const accounts = await runSeeds({ demo: withDemo });
  console.log('✔  Database reset complete');
  printAccounts(accounts);
} catch (err) {
  console.error(`✖  Reset failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await closePool();
}

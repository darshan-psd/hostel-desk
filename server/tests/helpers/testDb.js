import fs from 'node:fs/promises';
import { pool } from '../../src/config/db.js';
import { env } from '../../src/config/env.js';
import { databaseNameFrom, dropAllTables, ensureDatabaseExists } from '../../src/db/admin.js';
import { runMigrations } from '../../src/db/migrator.js';
import { runSeeds } from '../../src/db/seeds/index.js';
import { clearSettingsCache } from '../../src/modules/settings/settings.service.js';

/** Wipe the test database (and test uploads) and rebuild from migrations + core and demo seeds. */
export async function resetTestDatabase() {
  const name = databaseNameFrom(env.DATABASE_URL);
  if (!name.endsWith('_test')) {
    throw new Error(`Refusing to reset "${name}": the test database name must end with _test (TEST_DATABASE_URL).`);
  }
  if (!env.uploadDir.includes('test-uploads')) {
    throw new Error(`Refusing to clear "${env.uploadDir}": tests must use a dedicated upload folder.`);
  }
  await fs.rm(env.uploadDir, { recursive: true, force: true });
  await ensureDatabaseExists(env.DATABASE_URL);
  await dropAllTables(pool);
  await runMigrations({ log: () => {} });
  await runSeeds({ demo: true, log: () => {} });
  clearSettingsCache();
}

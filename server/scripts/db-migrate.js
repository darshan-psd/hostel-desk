import { closePool } from '../src/config/db.js';
import { runMigrations } from '../src/db/migrator.js';

try {
  const applied = await runMigrations();
  console.log(applied.length ? `✔  ${applied.length} migration(s) applied` : '✔  Database is up to date');
} catch (err) {
  console.error(`✖  ${err.message}`);
  process.exitCode = 1;
} finally {
  await closePool();
}

import { env } from '../src/config/env.js';
import { databaseNameFrom, ensureDatabaseExists } from '../src/db/admin.js';

try {
  const created = await ensureDatabaseExists(env.DATABASE_URL);
  const name = databaseNameFrom(env.DATABASE_URL);
  console.log(created ? `✔  Created database "${name}"` : `✔  Database "${name}" already exists`);
} catch (err) {
  console.error(`✖  Could not create the database: ${err.message}`);
  process.exitCode = 1;
}

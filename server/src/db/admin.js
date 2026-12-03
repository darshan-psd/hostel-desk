import pg from 'pg';

/** Database name from a postgres:// connection string. */
export function databaseNameFrom(connectionString) {
  const name = decodeURIComponent(new URL(connectionString).pathname.replace(/^\//, ''));
  if (!name) throw new Error('DATABASE_URL must include a database name');
  return name;
}

/**
 * Create the database named in `connectionString` if it doesn't exist,
 * by connecting to the server's maintenance database ("postgres").
 * @returns {Promise<boolean>} true if it was created
 */
export async function ensureDatabaseExists(connectionString) {
  const name = databaseNameFrom(connectionString);
  const maintenanceUrl = new URL(connectionString);
  maintenanceUrl.pathname = '/postgres';

  const client = new pg.Client({ connectionString: maintenanceUrl.toString() });
  await client.connect();
  try {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (rowCount) return false;
    await client.query(`CREATE DATABASE ${client.escapeIdentifier(name)}`);
    return true;
  } finally {
    await client.end();
  }
}

/** Drop and recreate the public schema — destroys ALL data. */
export async function dropAllTables(db) {
  await db.query('DROP SCHEMA IF EXISTS public CASCADE');
  await db.query('CREATE SCHEMA public');
}

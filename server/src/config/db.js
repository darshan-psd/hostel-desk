import pg from 'pg';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

// node-postgres returns BIGINT (COUNT(*), SUM) and NUMERIC as strings by default.
// Values in this app stay far below 2^53, so plain JS numbers are safe.
pg.types.setTypeParser(20, (value) => Number.parseInt(value, 10)); // int8
pg.types.setTypeParser(1700, (value) => Number.parseFloat(value)); // numeric
// Keep DATE columns as 'YYYY-MM-DD' strings instead of local-midnight Date objects.
pg.types.setTypeParser(1082, (value) => value);

export const pool = new pg.Pool({
  connectionString: env.DATABASE_URL,
  max: env.DB_POOL_MAX,
  ssl: env.DB_SSL ? { rejectUnauthorized: env.DB_SSL_REJECT_UNAUTHORIZED } : false,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 5_000,
});

pool.on('error', (err) => {
  logger.error('Unexpected PostgreSQL pool error', err);
});

/**
 * Run a parameterised query. Always pass user input through `params` —
 * never interpolate it into `text`.
 * @param {string} text
 * @param {unknown[]} [params]
 * @param {pg.Pool | pg.PoolClient} [db]
 */
export function query(text, params, db = pool) {
  return db.query(text, params);
}

/** Run a query and return the first row, or null. */
export async function queryOne(text, params, db = pool) {
  const { rows } = await db.query(text, params);
  return rows[0] ?? null;
}

/**
 * Run `fn` inside a transaction. The callback receives a client that must be
 * used for every query that belongs to the transaction.
 * @template T
 * @param {(client: pg.PoolClient) => Promise<T>} fn
 * @returns {Promise<T>}
 */
export async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackErr) {
      logger.error('Transaction rollback failed', rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
}

export async function closePool() {
  await pool.end();
}

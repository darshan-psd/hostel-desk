import { createApp } from './app.js';
import { closePool, pool } from './config/db.js';
import { env } from './config/env.js';
import { startEmailDeliveryWorker } from './jobs/emailDeliveryWorker.js';
import { startOverdueMonitor } from './jobs/overdueMonitor.js';
import { verifyEmailTransport } from './integrations/email/index.js';
import { logger } from './utils/logger.js';

async function assertDatabaseReady() {
  try {
    const { rows } = await pool.query("SELECT to_regclass('public.schema_migrations') AS table_name");
    if (!rows[0].table_name) {
      logger.error('The database has no schema yet. Run: npm run db:migrate (then npm run db:seed).');
      process.exit(1);
    }
  } catch (err) {
    logger.error(`Cannot connect to PostgreSQL (${err.code ?? err.message}). Check DATABASE_URL in server/.env.`);
    process.exit(1);
  }
}

await assertDatabaseReady();

const app = createApp();
const server = app.listen(env.PORT, () => {
  logger.info(`DSU Help Desk API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
});
const stopOverdueMonitor = startOverdueMonitor();
const stopEmailWorker = startEmailDeliveryWorker();
verifyEmailTransport();

let shuttingDown = false;
async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received — shutting down`);
  stopOverdueMonitor();
  stopEmailWorker();
  server.close(async () => {
    await closePool().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => logger.error('Unhandled promise rejection', reason));

import { withTransaction } from '../config/db.js';
import { sendEmail } from '../integrations/email/index.js';
import { renderNotificationEmail } from '../integrations/email/templates.js';
import { env } from '../config/env.js';
import { logger } from '../utils/logger.js';
import { maskEmail } from '../utils/mask.js';

const POLL_SECONDS = env.EMAIL_POLL_SECONDS;
const MAX_ATTEMPTS = env.EMAIL_MAX_ATTEMPTS;

/**
 * Send queued notification emails. Rows are claimed with SKIP LOCKED so
 * several API processes can run this safely. Failures are retried with a
 * growing delay (1, 2, 3… minutes) and marked "failed" after MAX_ATTEMPTS.
 * @returns {Promise<{ sent: number, skipped: number, failed: number }>}
 */
export async function processEmailDeliveries({ limit = 20 } = {}) {
  return withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT d.id, d.destination, d.attempts, n.type, n.title, n.message, n.link, n.data, u.full_name
         FROM notification_deliveries d
         JOIN notifications n ON n.id = d.notification_id
         JOIN users u ON u.id = n.user_id
        WHERE d.channel = 'email' AND d.status = 'pending'
          AND (d.attempts = 0 OR d.updated_at < now() - make_interval(mins => d.attempts))
        ORDER BY d.id
        LIMIT $1
        FOR UPDATE OF d SKIP LOCKED`,
      [limit],
    );

    const result = { sent: 0, skipped: 0, failed: 0 };
    for (const row of rows) {
      try {
        const outcome = await sendEmail(renderNotificationEmail(row));
        const status = outcome.skipped ? 'skipped' : 'sent';
        await db.query(
          `UPDATE notification_deliveries
              SET status = $2, attempts = attempts + 1, sent_at = CASE WHEN $2 = 'sent' THEN now() END, last_error = NULL
            WHERE id = $1`,
          [row.id, status],
        );
        result[status] += 1;
      } catch (err) {
        const attempts = row.attempts + 1;
        await db.query(
          `UPDATE notification_deliveries
              SET attempts = $2, last_error = $3, status = CASE WHEN $2 >= $4 THEN 'failed' ELSE 'pending' END
            WHERE id = $1`,
          [row.id, attempts, String(err.message).slice(0, 500), MAX_ATTEMPTS],
        );
        result.failed += 1;
        logger.warn(`Email to ${maskEmail(row.destination)} failed (attempt ${attempts}/${MAX_ATTEMPTS}): ${err.message}`);
      }
    }
    return result;
  });
}

export function startEmailDeliveryWorker() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await processEmailDeliveries();
    } catch (err) {
      logger.error('Email delivery worker failed', err);
    } finally {
      running = false;
    }
  };
  const timer = setInterval(run, POLL_SECONDS * 1000);
  timer.unref();
  return () => clearInterval(timer);
}

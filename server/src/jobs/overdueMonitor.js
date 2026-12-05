import { withTransaction } from '../config/db.js';
import { SQL } from '../constants/complaints.js';
import { logger } from '../utils/logger.js';
import * as notifications from '../modules/notifications/notifications.service.js';

const CHECK_EVERY_MINUTES = Number(process.env.OVERDUE_CHECK_MINUTES) || 5;

/**
 * Find open complaints that have passed their target resolution time and alert
 * the admins once per complaint (overdue_notified_at marks it; changing the
 * priority to a later deadline clears it). Safe to run from several processes:
 * rows are claimed with SKIP LOCKED.
 * @returns {Promise<number>} complaints flagged in this run
 */
export async function checkOverdueComplaints() {
  return withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT c.id, c.ticket_id, c.student_id, c.priority, c.custom_problem, c.problem_title
         FROM complaints c
        WHERE c.deleted_at IS NULL
          AND ${SQL.OPEN('c')}
          AND c.due_at < now()
          AND c.overdue_notified_at IS NULL
        ORDER BY c.due_at
        LIMIT 100
        FOR UPDATE SKIP LOCKED`,
    );
    for (const row of rows) {
      await notifications.complaintEvent(db, 'overdue', {
        complaint: {
          id: row.id,
          ticketId: row.ticket_id,
          title: row.custom_problem || row.problem_title,
          studentId: row.student_id,
          priority: row.priority,
        },
      });
      await db.query('UPDATE complaints SET overdue_notified_at = now() WHERE id = $1', [row.id]);
    }
    return rows.length;
  });
}

export function startOverdueMonitor() {
  const run = () =>
    checkOverdueComplaints()
      .then((count) => count && logger.info(`Overdue monitor: flagged ${count} complaint(s)`))
      .catch((err) => logger.error('Overdue monitor failed', err));
  run();
  const timer = setInterval(run, CHECK_EVERY_MINUTES * 60_000);
  timer.unref();
  return () => clearInterval(timer);
}

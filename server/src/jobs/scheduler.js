import { pool } from '../config/db.js';
import { env } from '../config/env.js';
import { processDeliveryQueue, processReportQueue, purgeExpiredReports, runDueSchedules } from '../modules/analytics/analytics.jobs.js';
import { expireOutpasses } from '../modules/outpass/outpass.approvals.js';
import { queueScheduledReports, sendScheduledReports } from '../modules/outpass/outpass.reports.js';
import { maintainImports } from '../modules/student-import/import.service.js';
import { processReportDeliveries, runScheduledReport } from '../modules/monthly-reports/monthlyReports.service.js';
import { runGraduationCheck } from '../modules/students/students.lifecycle.service.js';
import { logger } from '../utils/logger.js';
import { autoCloseComplaints } from './autoClose.js';
import { checkOverdueComplaints } from './overdueMonitor.js';

/**
 * Periodic background jobs (every JOBS_INTERVAL_MINUTES, default 5):
 *   - overdue alerts
 *   - auto-close of verified / long-resolved complaints
 *   - graduation check (alerts; deactivates only if the policy allows)
 *   - scheduled monthly report (previous month, on the configured day/hour)
 *   - report email delivery (PDF + CSV attachments)
 *   - Reports & Analytics: due schedules → report queue → email deliveries → retention
 *   - DSU GatePass: expire past outpasses, queue and send scheduled outpass reports
 *
 * Each job is independently safe to run on several API instances: rows are
 * claimed with SKIP LOCKED / unique keys, and a session advisory lock keeps two
 * instances from running the same tick at once. Set JOBS_ENABLED=false on
 * instances that should not run jobs.
 */
const LOCK_KEY = 74_201_001; // arbitrary, app-specific

export const JOBS = {
  overdue: checkOverdueComplaints,
  autoClose: autoCloseComplaints,
  graduationCheck: runGraduationCheck,
  monthlyReport: runScheduledReport,
  reportDelivery: processReportDeliveries,
  // Reports & Analytics (weekly / monthly / yearly schedules, PDF queue, emails, retention)
  analyticsSchedules: runDueSchedules,
  analyticsReports: processReportQueue,
  analyticsDeliveries: processDeliveryQueue,
  analyticsRetention: purgeExpiredReports,
  studentImports: maintainImports,
  outpassExpiry: expireOutpasses,
  outpassSchedules: () => queueScheduledReports(),
  outpassReports: sendScheduledReports,
};

/** Run every job once (used by the timer and by `npm run jobs:run`). */
export async function runJobsOnce() {
  const client = await pool.connect();
  const results = {};
  try {
    const { rows } = await client.query('SELECT pg_try_advisory_lock($1) AS locked', [LOCK_KEY]);
    if (!rows[0].locked) return { skipped: 'another instance is running jobs' };
    try {
      for (const [name, job] of Object.entries(JOBS)) {
        try {
          results[name] = await job();
        } catch (err) {
          results[name] = { error: err.message };
          logger.error(`Job "${name}" failed`, err);
        }
      }
    } finally {
      await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
    }
  } finally {
    client.release();
  }
  return results;
}

export function startScheduler() {
  if (!env.JOBS_ENABLED) {
    logger.info('Background jobs disabled on this instance (JOBS_ENABLED=false).');
    return () => {};
  }
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runJobsOnce();
    } catch (err) {
      logger.error('Job scheduler tick failed', err);
    } finally {
      running = false;
    }
  };
  const first = setTimeout(tick, 15_000);
  first.unref();
  const timer = setInterval(tick, env.JOBS_INTERVAL_MINUTES * 60_000);
  timer.unref();
  logger.info(`Background jobs every ${env.JOBS_INTERVAL_MINUTES} minute(s).`);
  return () => {
    clearTimeout(first);
    clearInterval(timer);
  };
}

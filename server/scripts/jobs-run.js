import { closePool } from '../src/config/db.js';
import { runJobsOnce } from '../src/jobs/scheduler.js';

// Run every background job once (overdue, auto-close, graduation check,
// scheduled monthly report, report emails) — handy for cron-style hosting
// where the API runs with JOBS_ENABLED=false.
try {
  console.log(JSON.stringify(await runJobsOnce(), null, 2));
} catch (err) {
  console.error(`✖  ${err.message}`);
  process.exitCode = 1;
} finally {
  await closePool();
}

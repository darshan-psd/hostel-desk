import { pool, withTransaction } from '../../config/db.js';
import { env } from '../../config/env.js';
import { sendEmail } from '../../integrations/email/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { rethrowUnique } from '../../utils/dbErrors.js';
import { logger } from '../../utils/logger.js';
import { maskEmail } from '../../utils/mask.js';
import { pageMeta, pagination } from '../../utils/request.js';
import { formatInstitutionDateTime, previousMonthPeriod, zonedParts } from '../../utils/time.js';
import { recordAdminAction } from '../audit/audit.service.js';
import { getReportSchedule } from '../settings/settings.service.js';
import { computeReport } from './reportMetrics.js';
import { periodLabel, reportFileName, reportToCsv, reportToPdf } from './reportExport.js';

/**
 * Monthly reports: generated automatically on the configured day (default the
 * 1st, 06:00 Asia/Kolkata) for the previous month, or manually for any date
 * range. Each report is stored as a JSON snapshot so downloads and emails show
 * exactly what was generated. Email goes to every active admin plus the
 * configured management recipients, through report_deliveries (one row per
 * recipient per batch, retried by the report delivery worker).
 *
 * Duplicate protection: a scheduled report is claimed by inserting its row
 * first; a partial unique index (period_start, period_end WHERE trigger =
 * 'scheduled') makes a second server instance's insert a no-op, and deliveries
 * are unique per (report, batch, recipient).
 */
const STALE_GENERATION_MINUTES = 30;

const reportDto = (row, extra = {}) => ({
  id: row.id,
  periodStart: row.period_start,
  periodEnd: row.period_end,
  periodLabel: periodLabel({ start: row.period_start, end: row.period_end }),
  type: row.report_type,
  trigger: row.trigger,
  hostel: row.hostel_id ? { id: row.hostel_id, name: row.hostel_name } : null,
  status: row.status,
  error: row.error,
  generatedBy: row.generated_by_name ?? (row.trigger === 'scheduled' ? 'Scheduled job' : null),
  generatedAt: row.generated_at,
  summary: row.data?.summary ?? null,
  deliveries: row.delivery_counts ?? undefined,
  downloads: row.download_count ?? undefined,
  ...extra,
});

const SELECT = `
  SELECT m.*, h.name AS hostel_name, gu.full_name AS generated_by_name,
         (SELECT json_build_object('sent', count(*) FILTER (WHERE d.status = 'sent'), 'pending', count(*) FILTER (WHERE d.status = 'pending'),
                                   'failed', count(*) FILTER (WHERE d.status = 'failed'), 'skipped', count(*) FILTER (WHERE d.status = 'skipped'))
            FROM report_deliveries d WHERE d.report_id = m.id) AS delivery_counts,
         (SELECT count(*) FROM report_downloads x WHERE x.report_id = m.id) AS download_count
    FROM monthly_reports m
    LEFT JOIN hostels h ON h.id = m.hostel_id
    LEFT JOIN users gu ON gu.id = m.generated_by`;

const isFullMonth = (start, end) => {
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ey, em, ed] = end.split('-').map(Number);
  return sd === 1 && sy === ey && sm === em && ed === new Date(Date.UTC(ey, em, 0)).getUTCDate();
};

function assertRange(periodStart, periodEnd) {
  if (periodStart > periodEnd) throw ApiError.validation('The start date must be before the end date.', { from: 'Start must be before end' });
  const days = (Date.parse(periodEnd) - Date.parse(periodStart)) / 86_400_000;
  if (days > 366) throw ApiError.validation('Choose a range of at most one year.', { to: 'At most one year' });
}

// ─── Read ───────────────────────────────────────────────────────────────────

export async function listReports(query) {
  const page = pagination(query, 20);
  const { rows } = await pool.query(
    `SELECT *, count(*) OVER () AS total_count FROM (${SELECT}) x
      ORDER BY period_start DESC, id DESC LIMIT $1 OFFSET $2`,
    [page.pageSize, page.offset],
  );
  return { items: rows.map((row) => reportDto(row)), meta: pageMeta(page, rows[0]?.total_count ?? 0) };
}

async function requireReport(id, db = pool) {
  const { rows } = await db.query(`${SELECT} WHERE m.id = $1`, [id]);
  if (!rows[0]) throw ApiError.notFound('Report not found.', 'REPORT_NOT_FOUND');
  return rows[0];
}

export async function getReport(id) {
  const row = await requireReport(id);
  const [deliveries, downloads] = await Promise.all([
    pool.query(
      `SELECT d.id, d.batch, d.recipient_email, d.recipient_name, d.recipient_kind, d.status, d.attempts, d.last_error, d.sent_at, d.created_at,
              u.full_name AS requested_by_name
         FROM report_deliveries d LEFT JOIN users u ON u.id = d.requested_by
        WHERE d.report_id = $1 ORDER BY d.batch DESC, d.id`,
      [id],
    ),
    pool.query(
      `SELECT x.id, x.format, x.created_at, u.full_name FROM report_downloads x LEFT JOIN users u ON u.id = x.user_id
        WHERE x.report_id = $1 ORDER BY x.created_at DESC LIMIT 50`,
      [id],
    ),
  ]);
  return reportDto(row, {
    data: row.status === 'ready' ? row.data : null,
    deliveryHistory: deliveries.rows.map((d) => ({
      id: d.id,
      batch: d.batch,
      recipient: { email: d.recipient_email, name: d.recipient_name, kind: d.recipient_kind },
      status: d.status,
      attempts: d.attempts,
      lastError: d.last_error,
      sentAt: d.sent_at,
      createdAt: d.created_at,
      requestedBy: d.requested_by_name ?? 'Scheduled job',
    })),
    downloadHistory: downloads.rows.map((d) => ({ id: d.id, format: d.format, at: d.created_at, by: d.full_name })),
  });
}

/** Compute a report without storing it (the preview screen). */
export async function previewReport({ from, to, hostelId }) {
  assertRange(from, to);
  return computeReport({ periodStart: from, periodEnd: to, hostelId: hostelId ?? null });
}

// ─── Generate ───────────────────────────────────────────────────────────────

/** Manual generation for any range (admins can generate the same month more than once; each is a snapshot). */
export async function generateManualReport(actor, { from, to, hostelId, sendEmail: shouldEmail = false }) {
  assertRange(from, to);
  const { rows } = await pool.query(
    `INSERT INTO monthly_reports (period_start, period_end, report_type, trigger, hostel_id, status, generated_by)
     VALUES ($1, $2, $3, 'manual', $4, 'generating', $5) RETURNING id`,
    [from, to, isFullMonth(from, to) ? 'monthly' : 'custom', hostelId ?? null, actor.id],
  );
  const id = rows[0].id;
  await fillReport(id, { periodStart: from, periodEnd: to, hostelId: hostelId ?? null });
  await withTransaction((db) =>
    recordAdminAction(db, actor, {
      action: 'report.generated',
      entityType: 'report',
      entityId: id,
      entityLabel: periodLabel({ start: from, end: to }),
      next: { from, to, hostelId: hostelId ?? null },
    }),
  );
  if (shouldEmail) await queueReportEmail(actor, id);
  return getReport(id);
}

async function fillReport(id, params) {
  try {
    const data = await computeReport(params);
    await pool.query(`UPDATE monthly_reports SET status = 'ready', data = $2, error = NULL, generated_at = now() WHERE id = $1`, [id, data]);
  } catch (err) {
    logger.error(`Report ${id} generation failed`, err);
    await pool.query(`UPDATE monthly_reports SET status = 'failed', error = $2 WHERE id = $1`, [id, String(err.message).slice(0, 500)]);
    throw new ApiError(500, 'Report generation failed. Please try again.', 'REPORT_FAILED');
  }
}

/**
 * Scheduled run. Safe to call often and from several instances: only when the
 * schedule is due does it try to claim the previous month, and only one claim
 * can ever succeed. Returns what happened, for logs and tests.
 */
export async function runScheduledReport(now = new Date()) {
  const schedule = await getReportSchedule();
  if (!schedule.enabled) return { status: 'disabled' };
  const timezone = schedule.timezone || env.APP_TIMEZONE;
  const { day, hour } = zonedParts(now, timezone);
  if (day < schedule.dayOfMonth || (day === schedule.dayOfMonth && hour < schedule.hour)) return { status: 'not_due' };

  const period = previousMonthPeriod(now, timezone);
  const { rows } = await pool.query(
    `INSERT INTO monthly_reports (period_start, period_end, report_type, trigger, status)
     VALUES ($1, $2, 'monthly', 'scheduled', 'generating')
     ON CONFLICT (period_start, period_end) WHERE trigger = 'scheduled'
     DO UPDATE SET status = 'generating', error = NULL, generated_at = now()
       WHERE monthly_reports.status = 'failed'
          OR (monthly_reports.status = 'generating' AND monthly_reports.generated_at < now() - make_interval(mins => $3))
     RETURNING id`,
    [period.start, period.end, STALE_GENERATION_MINUTES],
  );
  if (!rows[0]) return { status: 'already_generated', period };
  const id = rows[0].id;
  try {
    await fillReport(id, { periodStart: period.start, periodEnd: period.end, hostelId: null });
  } catch {
    return { status: 'failed', period, reportId: id };
  }
  let queued = 0;
  if (schedule.emailEnabled) queued = (await queueReportEmail(null, id, { batch: 1 })).queued;
  logger.info(`Monthly report for ${period.start}…${period.end} generated (#${id}); ${queued} email(s) queued.`);
  return { status: 'generated', period, reportId: id, queued };
}

// ─── Email ──────────────────────────────────────────────────────────────────

async function reportRecipients(db) {
  const { rows } = await db.query(
    `SELECT u.email, u.full_name, 'admin' AS kind FROM users u JOIN admins a ON a.user_id = u.id
      WHERE u.is_active AND u.deleted_at IS NULL
     UNION
     SELECT r.email, r.full_name, 'management' FROM report_recipients r WHERE r.is_active AND r.deleted_at IS NULL`,
  );
  const seen = new Set();
  return rows.filter((row) => !seen.has(row.email) && seen.add(row.email));
}

/**
 * Queue the report email to every admin + management recipient. `batch` 1 is
 * the first send (idempotent: re-running adds nothing); a manual resend opens
 * the next batch.
 */
export async function queueReportEmail(actor, reportId, { batch } = {}) {
  return withTransaction(async (db) => {
    const { rows } = await db.query('SELECT id, status, period_start, period_end FROM monthly_reports WHERE id = $1 FOR UPDATE', [reportId]);
    const report = rows[0];
    if (!report) throw ApiError.notFound('Report not found.', 'REPORT_NOT_FOUND');
    if (report.status !== 'ready') throw ApiError.conflict('Only a generated report can be emailed.', 'REPORT_NOT_READY');
    const nextBatch =
      batch ?? ((await db.query('SELECT COALESCE(max(batch), 0) + 1 AS next FROM report_deliveries WHERE report_id = $1', [reportId])).rows[0].next);
    const recipients = await reportRecipients(db);
    if (!recipients.length) throw ApiError.conflict('There are no active admins or report recipients to email.', 'NO_RECIPIENTS');
    let queued = 0;
    for (const recipient of recipients) {
      const { rowCount } = await db.query(
        `INSERT INTO report_deliveries (report_id, batch, recipient_email, recipient_name, recipient_kind, requested_by)
         VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (report_id, batch, recipient_email) DO NOTHING`,
        [reportId, nextBatch, recipient.email, recipient.full_name, recipient.kind, actor?.id ?? null],
      );
      queued += rowCount;
    }
    if (actor && queued) {
      await recordAdminAction(db, actor, {
        action: 'report.emailed',
        entityType: 'report',
        entityId: reportId,
        entityLabel: periodLabel({ start: report.period_start, end: report.period_end }),
        next: { batch: nextBatch, recipients: queued },
      });
    }
    return { batch: nextBatch, queued };
  });
}

/** Send pending report emails (PDF + CSV attached). Rows are claimed with SKIP LOCKED. */
export async function processReportDeliveries({ limit = 10 } = {}) {
  return withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT d.id, d.report_id, d.recipient_email, d.recipient_name, d.attempts
         FROM report_deliveries d
        WHERE d.status = 'pending' AND (d.attempts = 0 OR d.updated_at < now() - make_interval(mins => d.attempts * 2))
        ORDER BY d.id LIMIT $1
        FOR UPDATE OF d SKIP LOCKED`,
      [limit],
    );
    const result = { sent: 0, skipped: 0, failed: 0 };
    const cache = new Map();
    for (const row of rows) {
      try {
        if (!cache.has(row.report_id)) {
          const report = (await db.query('SELECT data FROM monthly_reports WHERE id = $1', [row.report_id])).rows[0].data;
          cache.set(row.report_id, { report, pdf: await reportToPdf(report), csv: reportToCsv(report) });
        }
        const { report, pdf, csv } = cache.get(row.report_id);
        const outcome = await sendEmail(renderReportEmail(row, report, pdf, csv));
        const status = outcome.skipped ? 'skipped' : 'sent';
        await db.query(
          `UPDATE report_deliveries SET status = $2, attempts = attempts + 1, last_error = NULL, sent_at = CASE WHEN $2 = 'sent' THEN now() END WHERE id = $1`,
          [row.id, status],
        );
        result[status] += 1;
      } catch (err) {
        const attempts = row.attempts + 1;
        await db.query(
          `UPDATE report_deliveries SET attempts = $2, last_error = $3, status = CASE WHEN $2 >= $4 THEN 'failed' ELSE 'pending' END WHERE id = $1`,
          [row.id, attempts, String(err.message).slice(0, 500), env.EMAIL_MAX_ATTEMPTS],
        );
        result.failed += 1;
        logger.warn(`Report email to ${maskEmail(row.recipient_email)} failed (attempt ${attempts}/${env.EMAIL_MAX_ATTEMPTS}): ${err.message}`);
      }
    }
    return result;
  });
}

function renderReportEmail(row, report, pdf, csv) {
  const s = report.summary;
  const label = periodLabel(report.period);
  const text = [
    `Dear ${row.recipient_name ?? 'Sir/Madam'},`,
    '',
    `Please find attached the hostel complaint report for ${label}.`,
    '',
    `New complaints: ${s.newComplaints}`,
    `Resolved: ${s.resolved}`,
    `Closed: ${s.closed}`,
    `Reopen events: ${s.reopenEvents}`,
    `Open at period end: ${s.openAtEnd} (overdue: ${s.overdueAtEnd})`,
    `Resolution rate: ${s.resolutionRate ?? '—'}%`,
    `Average resolution time: ${s.avgResolutionHours ?? '—'} hours`,
    `Average student rating: ${s.avgRating ?? '—'}`,
    '',
    `Generated: ${formatInstitutionDateTime(report.generatedAt)} (${report.period.timezone})`,
    `Full report: ${env.appPublicUrl}/admin/monthly-reports`,
    '',
    'Regards,',
    'Hostel Help Desk System',
  ].join('\n');
  return {
    to: row.recipient_email,
    subject: `Hostel Complaint Report | ${label}`,
    text,
    html: `<pre style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.6;white-space:pre-wrap">${text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')}</pre>`,
    attachments: [
      { filename: reportFileName(report, 'pdf'), content: pdf, contentType: 'application/pdf' },
      { filename: reportFileName(report, 'csv'), content: csv, contentType: 'text/csv' },
    ],
  };
}

export async function retryReportDelivery(actor, reportId, deliveryId) {
  const { rows } = await pool.query(
    `UPDATE report_deliveries SET status = 'pending', attempts = 0, last_error = NULL
      WHERE id = $1 AND report_id = $2 AND status IN ('failed', 'skipped') RETURNING id`,
    [deliveryId, reportId],
  );
  if (!rows[0]) throw ApiError.conflict('Only failed or skipped deliveries can be retried.', 'NOT_RETRYABLE');
  await withTransaction((db) =>
    recordAdminAction(db, actor, { action: 'report.delivery_retried', entityType: 'report', entityId: reportId, next: { deliveryId } }),
  );
  return { id: deliveryId, status: 'pending' };
}

// ─── Download ───────────────────────────────────────────────────────────────

export async function downloadReport(actor, id, format) {
  const row = await requireReport(id);
  if (row.status !== 'ready') throw ApiError.conflict('This report is not ready yet.', 'REPORT_NOT_READY');
  await pool.query('INSERT INTO report_downloads (report_id, user_id, format) VALUES ($1, $2, $3)', [id, actor.id, format]);
  if (format === 'csv') return { filename: reportFileName(row.data, 'csv'), contentType: 'text/csv; charset=utf-8', body: reportToCsv(row.data) };
  return { filename: reportFileName(row.data, 'pdf'), contentType: 'application/pdf', body: await reportToPdf(row.data) };
}

// ─── Management recipients ─────────────────────────────────────────────────

const recipientDto = (row) => ({
  id: row.id,
  email: row.email,
  fullName: row.full_name,
  designation: row.designation,
  isActive: row.is_active,
  createdAt: row.created_at,
});
const RECIPIENT_UNIQUE = { report_recipients_email_key: ['email', 'This email is already a recipient'] };

export async function listRecipients() {
  const { rows } = await pool.query('SELECT * FROM report_recipients WHERE deleted_at IS NULL ORDER BY is_active DESC, full_name');
  return rows.map(recipientDto);
}

export async function createRecipient(actor, input) {
  return withTransaction(async (db) => {
    try {
      const { rows } = await db.query(
        `INSERT INTO report_recipients (email, full_name, designation, is_active, created_by) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [input.email, input.fullName, input.designation, input.isActive, actor.id],
      );
      await recordAdminAction(db, actor, {
        action: 'report_recipient.created',
        entityType: 'report_recipient',
        entityId: rows[0].id,
        entityLabel: rows[0].full_name,
        next: { email: rows[0].email, designation: rows[0].designation },
      });
      return recipientDto(rows[0]);
    } catch (err) {
      return rethrowUnique(err, RECIPIENT_UNIQUE);
    }
  });
}

export async function updateRecipient(actor, id, input) {
  return withTransaction(async (db) => {
    const before = (await db.query('SELECT * FROM report_recipients WHERE id = $1 AND deleted_at IS NULL', [id])).rows[0];
    if (!before) throw ApiError.notFound('Recipient not found.', 'NOT_FOUND');
    try {
      const { rows } = await db.query(
        `UPDATE report_recipients SET email = COALESCE($2, email), full_name = COALESCE($3, full_name),
                designation = $4, is_active = COALESCE($5, is_active) WHERE id = $1 RETURNING *`,
        [id, input.email ?? null, input.fullName ?? null, input.designation === undefined ? before.designation : input.designation, input.isActive ?? null],
      );
      await recordAdminAction(db, actor, {
        action: 'report_recipient.updated',
        entityType: 'report_recipient',
        entityId: id,
        entityLabel: rows[0].full_name,
        previous: { email: before.email, isActive: before.is_active },
        next: { email: rows[0].email, isActive: rows[0].is_active },
      });
      return recipientDto(rows[0]);
    } catch (err) {
      return rethrowUnique(err, RECIPIENT_UNIQUE);
    }
  });
}

export async function deleteRecipient(actor, id) {
  await withTransaction(async (db) => {
    const { rows } = await db.query('UPDATE report_recipients SET deleted_at = now(), is_active = FALSE WHERE id = $1 AND deleted_at IS NULL RETURNING *', [id]);
    if (!rows[0]) throw ApiError.notFound('Recipient not found.', 'NOT_FOUND');
    await recordAdminAction(db, actor, { action: 'report_recipient.deleted', entityType: 'report_recipient', entityId: id, entityLabel: rows[0].full_name });
  });
}

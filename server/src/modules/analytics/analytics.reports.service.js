import { pool, withTransaction } from '../../config/db.js';
import { env } from '../../config/env.js';
import { sendEmail } from '../../integrations/email/index.js';
import { openReadStream, removeFile } from '../../integrations/storage/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { pageMeta, pagination } from '../../utils/request.js';
import { clearSettingsCache, getAnalyticsSettings, saveSetting } from '../settings/settings.service.js';
import { normalizeFilters } from './analytics.filters.js';
import {
  audit, collectReportData, computeNextRun, kickQueue, listAllowedRecipients, periodFor, renderReportEmail, validateRecipients,
} from './analytics.jobs.js';
import { renderReportPdf, reportFileName, TYPE_TITLES } from './analytics.pdf.js';

/** Report history, downloads, resends, schedules and settings for the Reports & Analytics module. */

const isAdmin = (actor) => actor.role === 'admin';
/** Non-admins only ever see reports they generated themselves. */
const ownerClause = (actor, add) => (isAdmin(actor) ? 'TRUE' : `g.generated_by = ${add(actor.id)}`);

const historyDto = (r) => ({
  id: r.id,
  name: r.title,
  reportType: r.report_type,
  frequency: r.frequency,
  method: r.trigger,
  schedule: r.schedule_id ? { id: r.schedule_id, name: r.schedule_name } : null,
  period: { start: r.period_start, end: r.period_end },
  status: r.status,
  fileName: r.file_name,
  fileSize: r.file_size,
  generatedAt: r.generated_at,
  createdAt: r.created_at,
  generatedBy: r.generated_by_name ?? (r.trigger === 'scheduled' ? 'Automated Reporting System' : null),
  attempts: r.attempts,
  error: r.error_message,
  recipients: r.recipients,
  summary: r.summary_data,
  expiresAt: r.expires_at,
  delivery: r.delivery ?? null,
});

const HISTORY_SELECT = `
  SELECT g.*, u.full_name AS generated_by_name, s.name AS schedule_name,
         (SELECT json_build_object(
                   'total', count(*), 'accepted', count(*) FILTER (WHERE d.delivery_status = 'accepted'),
                   'pending', count(*) FILTER (WHERE d.delivery_status = 'pending'), 'failed', count(*) FILTER (WHERE d.delivery_status = 'failed'),
                   'skipped', count(*) FILTER (WHERE d.delivery_status = 'skipped'), 'attempts', COALESCE(sum(d.attempt_count), 0),
                   'lastAttemptAt', max(d.last_attempt_at),
                   'lastError', (SELECT d2.error_message FROM report_delivery_logs d2 WHERE d2.report_id = g.id AND d2.error_message IS NOT NULL ORDER BY d2.last_attempt_at DESC NULLS LAST LIMIT 1))
            FROM report_delivery_logs d WHERE d.report_id = g.id) AS delivery
    FROM generated_reports g
    LEFT JOIN users u ON u.id = g.generated_by
    LEFT JOIN report_schedules s ON s.id = g.schedule_id`;

export async function listHistory(actor, query) {
  const page = pagination(query, 20);
  const values = [];
  const add = (v) => { values.push(v); return `$${values.length}`; };
  const where = [ownerClause(actor, add)];
  if (query.status) where.push(`g.status = ${add(query.status)}`);
  if (query.reportType) where.push(`g.report_type = ${add(query.reportType)}`);
  if (query.method) where.push(`g.trigger = ${add(query.method)}`);
  const { rows } = await pool.query(
    `SELECT *, count(*) OVER () AS total_count FROM (${HISTORY_SELECT} WHERE ${where.join(' AND ')}) x
      ORDER BY created_at DESC, id DESC LIMIT ${add(page.pageSize)} OFFSET ${add(page.offset)}`,
    values,
  );
  return { items: rows.map(historyDto), meta: pageMeta(page, rows[0]?.total_count ?? 0) };
}

async function requireReport(actor, id, db = pool) {
  const values = [id];
  const add = (v) => { values.push(v); return `$${values.length}`; };
  const { rows } = await db.query(`${HISTORY_SELECT} WHERE g.id = $1 AND ${ownerClause(actor, add)}`, values);
  if (!rows[0]) throw ApiError.notFound('Report not found.', 'REPORT_NOT_FOUND');
  return rows[0];
}

export async function getReport(actor, id) {
  const row = await requireReport(actor, id);
  const logs = isAdmin(actor) ? (await pool.query('SELECT * FROM report_delivery_logs WHERE report_id = $1 ORDER BY batch DESC, id', [id])).rows : [];
  return { ...historyDto(row), filters: row.filters, options: row.options, deliveries: logs.map(deliveryDto) };
}

/** Streams the stored PDF after an ownership/role check; every download is audited. */
export async function openDownload(actor, id) {
  const row = await requireReport(actor, id);
  if (!row.file_path) throw ApiError.conflict('This report has not been generated yet.', 'REPORT_NOT_READY');
  await audit(pool, actor.id, id, 'report.downloaded', { ip: actor.ip ?? null });
  return { stream: openReadStream(row.file_path), fileName: row.file_name, size: row.file_size };
}

/** Email a generated report (again) to validated recipients as a new batch. */
export async function sendReport(actor, id, recipients) {
  const validated = await validateRecipients(recipients);
  if (!Object.values(validated).flat().length) throw ApiError.validation('Add at least one recipient.', { recipients: 'Required' });
  const queued = await withTransaction(async (db) => {
    const { rows } = await db.query('SELECT id, file_path FROM generated_reports WHERE id = $1 FOR UPDATE', [id]);
    if (!rows[0]) throw ApiError.notFound('Report not found.', 'REPORT_NOT_FOUND');
    if (!rows[0].file_path) throw ApiError.conflict('This report has not been generated yet.', 'REPORT_NOT_READY');
    const batch = (await db.query('SELECT COALESCE(max(batch), 0) + 1 AS next FROM report_delivery_logs WHERE report_id = $1', [id])).rows[0].next;
    let count = 0;
    for (const type of ['to', 'cc', 'bcc']) {
      for (const email of validated[type]) {
        count += (await db.query(
          `INSERT INTO report_delivery_logs (report_id, batch, recipient_email, recipient_type, requested_by) VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT DO NOTHING`, [id, batch, email, type, actor.id],
        )).rowCount;
      }
    }
    await db.query(`UPDATE generated_reports SET status = 'sending', error_message = NULL WHERE id = $1`, [id]);
    await audit(db, actor.id, id, 'report.email_requested', { batch, recipients: count });
    return { batch, queued: count };
  });
  kickQueue();
  return queued;
}

/** Retry: regenerate a report whose generation failed, or re-send its failed deliveries. */
export async function retryReport(actor, id) {
  const result = await withTransaction(async (db) => {
    const { rows } = await db.query('SELECT id, status, file_path FROM generated_reports WHERE id = $1 FOR UPDATE', [id]);
    const row = rows[0];
    if (!row) throw ApiError.notFound('Report not found.', 'REPORT_NOT_FOUND');
    if (!row.file_path) {
      if (row.status !== 'failed') throw ApiError.conflict('Only a failed report can be retried.', 'NOT_RETRYABLE');
      await db.query(`UPDATE generated_reports SET status = 'queued', attempts = 0, next_attempt_at = now(), error_message = NULL WHERE id = $1`, [id]);
      await audit(db, actor.id, id, 'report.retry_generation');
      return { retried: 'generation' };
    }
    const { rowCount } = await db.query(
      `UPDATE report_delivery_logs SET delivery_status = 'pending', attempt_count = 0, next_attempt_at = now(), error_message = NULL
        WHERE report_id = $1 AND delivery_status = 'failed'`, [id],
    );
    if (!rowCount) throw ApiError.conflict('There are no failed deliveries to retry.', 'NOT_RETRYABLE');
    await db.query(`UPDATE generated_reports SET status = 'sending', error_message = NULL WHERE id = $1`, [id]);
    await audit(db, actor.id, id, 'report.retry_delivery', { deliveries: rowCount });
    return { retried: 'delivery', deliveries: rowCount };
  });
  kickQueue();
  return result;
}

export async function deleteReport(actor, id) {
  const row = await withTransaction(async (db) => {
    const { rows } = await db.query(`DELETE FROM generated_reports WHERE id = $1 AND status NOT IN ('generating', 'sending') RETURNING id, file_path, title, period_start, period_end`, [id]);
    if (!rows[0]) {
      const exists = (await db.query('SELECT status FROM generated_reports WHERE id = $1', [id])).rows[0];
      if (!exists) throw ApiError.notFound('Report not found.', 'REPORT_NOT_FOUND');
      throw ApiError.conflict('A report cannot be deleted while it is being generated or sent.', 'REPORT_BUSY');
    }
    await audit(db, actor.id, id, 'report.deleted', { title: rows[0].title, period: [rows[0].period_start, rows[0].period_end] });
    return rows[0];
  });
  if (row.file_path) await removeFile(row.file_path).catch(() => {});
}

// ─── Delivery logs ──────────────────────────────────────────────────────────

const deliveryDto = (d) => ({
  id: d.id,
  reportId: d.report_id,
  reportName: d.title,
  batch: d.batch,
  recipient: d.recipient_email,
  recipientType: d.recipient_type,
  status: d.delivery_status,
  attempts: d.attempt_count,
  providerMessageId: d.provider_message_id,
  error: d.error_message,
  lastAttemptAt: d.last_attempt_at,
  sentAt: d.sent_at,
  createdAt: d.created_at,
});

export async function listDeliveryLogs(query) {
  const page = pagination(query, 20);
  const values = [];
  const add = (v) => { values.push(v); return `$${values.length}`; };
  const where = ['TRUE'];
  if (query.reportId) where.push(`d.report_id = ${add(query.reportId)}`);
  if (query.status) where.push(`d.delivery_status = ${add(query.status)}`);
  const { rows } = await pool.query(
    `SELECT d.*, g.title, count(*) OVER () AS total_count FROM report_delivery_logs d JOIN generated_reports g ON g.id = d.report_id
      WHERE ${where.join(' AND ')} ORDER BY d.created_at DESC, d.id DESC LIMIT ${add(page.pageSize)} OFFSET ${add(page.offset)}`,
    values,
  );
  return { items: rows.map(deliveryDto), meta: pageMeta(page, rows[0]?.total_count ?? 0) };
}

// ─── Schedules ──────────────────────────────────────────────────────────────

const scheduleDto = (s) => ({
  id: s.id,
  name: s.name,
  frequency: s.frequency,
  config: s.schedule_config,
  timezone: s.timezone,
  reportType: s.report_type,
  filters: s.filters,
  recipients: s.recipients,
  options: s.options,
  enabled: s.enabled,
  nextRunAt: s.next_run_at,
  lastRunAt: s.last_run_at,
  updatedAt: s.updated_at,
});

export async function listSchedules() {
  const { rows } = await pool.query(`SELECT * FROM report_schedules WHERE deleted_at IS NULL ORDER BY array_position(ARRAY['weekly','monthly','yearly'], frequency), id`);
  return rows.map(scheduleDto);
}

async function requireSchedule(id, db = pool) {
  const { rows } = await db.query('SELECT * FROM report_schedules WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!rows[0]) throw ApiError.notFound('Schedule not found.', 'SCHEDULE_NOT_FOUND');
  return rows[0];
}

function checkTimezone(tz) {
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz });
  } catch {
    throw ApiError.validation('Unknown timezone.', { timezone: 'Use an IANA timezone such as Asia/Kolkata' });
  }
}

export async function saveSchedule(actor, id, input) {
  if (input.timezone) checkTimezone(input.timezone);
  if (input.filters) normalizeFilters(input.filters);
  const recipients = input.recipients ? await validateRecipients(input.recipients) : undefined;
  return withTransaction(async (db) => {
    const before = id ? await requireSchedule(id, db) : null;
    const next = {
      name: input.name ?? before?.name,
      frequency: input.frequency ?? before?.frequency,
      schedule_config: { ...(before?.schedule_config ?? {}), ...(input.config ?? {}) },
      timezone: input.timezone ?? before?.timezone ?? env.APP_TIMEZONE,
      report_type: input.reportType ?? before?.report_type ?? 'management',
      filters: input.filters ?? before?.filters ?? {},
      recipients: recipients ?? before?.recipients ?? { to: [], cc: [], bcc: [] },
      options: { ...(before?.options ?? {}), ...(input.options ?? {}) },
      enabled: input.enabled ?? before?.enabled ?? false,
    };
    if (next.enabled && !next.recipients.to.length) {
      throw ApiError.validation('Add at least one primary recipient before enabling this schedule.', { recipients: 'Required to enable' });
    }
    const nextRun = next.enabled ? computeNextRun(next) : null;
    const cols = [next.name, next.frequency, next.schedule_config, next.timezone, next.report_type, next.filters, next.recipients, next.options, next.enabled, nextRun, actor.id];
    const { rows } = before
      ? await db.query(
        `UPDATE report_schedules SET name = $1, frequency = $2, schedule_config = $3, timezone = $4, report_type = $5, filters = $6,
                recipients = $7, options = $8, enabled = $9, next_run_at = $10, updated_by = $11 WHERE id = $12 RETURNING *`, [...cols, id])
      : await db.query(
        `INSERT INTO report_schedules (name, frequency, schedule_config, timezone, report_type, filters, recipients, options, enabled, next_run_at, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING *`, cols);
    await audit(db, actor.id, null, before ? 'schedule.updated' : 'schedule.created', {
      scheduleId: rows[0].id, enabled: next.enabled, frequency: next.frequency, recipients: Object.values(next.recipients).flat().length,
    });
    return scheduleDto(rows[0]);
  });
}

export async function deleteSchedule(actor, id) {
  await withTransaction(async (db) => {
    await requireSchedule(id, db);
    await db.query('UPDATE report_schedules SET deleted_at = now(), enabled = FALSE, next_run_at = NULL WHERE id = $1', [id]);
    await audit(db, actor.id, null, 'schedule.deleted', { scheduleId: id });
  });
}

/** "Send Report Now": the schedule's latest completed period, generated and emailed to its recipients. */
export async function runScheduleNow(actor, id) {
  const s = await requireSchedule(id);
  const recipients = await validateRecipients(s.recipients);
  if (!recipients.to.length) throw ApiError.validation('Add at least one primary recipient first.', { recipients: 'Required' });
  const period = periodFor(s.frequency, new Date(), s.timezone);
  const { rows } = await withTransaction(async (db) => {
    const res = await db.query(
      `INSERT INTO generated_reports (schedule_id, report_type, frequency, trigger, title, period_start, period_end, filters, scope_key, options, recipients, generated_by)
       VALUES ($1, $2, $3, 'manual', $4, $5, $6, $7, 'all', $8, $9, $10) RETURNING id`,
      [s.id, s.report_type, s.frequency, `${s.frequency[0].toUpperCase()}${s.frequency.slice(1)} Management Report`, period.start, period.end,
        { ...s.filters, preset: 'custom', from: period.start, to: period.end }, s.options, recipients, actor.id],
    );
    await audit(db, actor.id, res.rows[0].id, 'schedule.run_now', { scheduleId: s.id, period });
    return res;
  });
  kickQueue();
  return { reportId: rows[0].id, period };
}

/** Preview / sample: render the schedule's PDF for its latest completed period, without storing or emailing it. */
export async function previewSchedule(actor, id) {
  const s = await requireSchedule(id);
  const period = periodFor(s.frequency, new Date(), s.timezone);
  const filters = { ...s.filters, preset: 'custom', from: period.start, to: period.end };
  const data = await collectReportData(s.report_type, filters, { all: true, role: 'admin' });
  const title = `${s.frequency[0].toUpperCase()}${s.frequency.slice(1)} Management Report (Preview)`;
  const pdf = await renderReportPdf(s.report_type, data, {
    title, period, timezone: s.timezone, generatedAt: new Date().toISOString(), generatedBy: actor.fullName ?? 'Administrator', filterText: 'Preview — not stored or emailed',
  }, s.options);
  await audit(pool, actor.id, null, 'schedule.previewed', { scheduleId: id, period });
  return { pdf, fileName: reportFileName(s.frequency, s.report_type, period).replace('.pdf', '_PREVIEW.pdf') };
}

/** Test email: template + a live summary, to one authorised address, without attachments. */
export async function sendTestEmail(actor, { to, scheduleId }) {
  const valid = await validateRecipients({ to: [to] });
  const s = scheduleId ? await requireSchedule(scheduleId) : null;
  const period = periodFor(s?.frequency ?? 'weekly', new Date(), s?.timezone);
  const data = await collectReportData('dashboard', { ...(s?.filters ?? {}), preset: 'custom', from: period.start, to: period.end }, { all: true, role: 'admin' });
  const message = renderReportEmail({
    summary_data: data.summary, period_start: period.start, period_end: period.end, frequency: s?.frequency ?? 'weekly', title: 'Management Report', options: s?.options ?? {},
  });
  const outcome = await sendEmail({ to: valid.to[0], subject: `[TEST] ${message.subject}`, text: `[This is a test email. The real report has the PDF attached.]\n\n${message.text}`, html: message.html });
  await audit(pool, actor.id, null, 'email.test_sent', { to: valid.to[0], skipped: Boolean(outcome.skipped) });
  return { to: valid.to[0], status: outcome.skipped ? 'skipped' : 'accepted', transport: outcome.transport };
}

// ─── Settings ───────────────────────────────────────────────────────────────

export async function getSettings() {
  const [settings, recipients] = await Promise.all([getAnalyticsSettings(), listAllowedRecipients()]);
  return { settings, allowedRecipients: recipients, emailTransport: env.EMAIL_TRANSPORT, timezone: env.APP_TIMEZONE, reportTypes: TYPE_TITLES };
}

export async function updateSettings(actor, input) {
  const current = await getAnalyticsSettings();
  const next = {
    ...current,
    ...input,
    attention: { ...current.attention, ...(input.attention ?? {}) },
    recurring: { ...current.recurring, ...(input.recurring ?? {}) },
  };
  await withTransaction(async (db) => {
    await saveSetting(db, 'reports.analytics', next, 'Reports & Analytics settings', actor.id);
    await audit(db, actor.id, null, 'settings.updated', { previous: current, next });
  });
  clearSettingsCache();
  return next;
}

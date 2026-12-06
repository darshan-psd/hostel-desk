import { pool, withTransaction } from '../../config/db.js';
import { getStudentAnalytics } from './analytics.students.js';
import { env } from '../../config/env.js';
import { ROLES } from '../../constants/roles.js';
import { sendEmail } from '../../integrations/email/index.js';
import { openReadStream, removeFile, saveFile } from '../../integrations/storage/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import { maskEmail } from '../../utils/mask.js';
import { addDaysIso, isoWeekday, monthPeriod, zonedIsoDate, zonedWallTimeToUtc } from '../../utils/time.js';
import { getAnalyticsSettings } from '../settings/settings.service.js';
import { filtersKey, normalizeFilters } from './analytics.filters.js';
import { findings, periodText, renderReportPdf, reportFileName, TYPE_TITLES } from './analytics.pdf.js';
import {
  getComplaintReport, getDashboard, getFeedbackReport, getHostelReport, getMaintenanceReport, getStaffReport,
} from './analytics.service.js';

/**
 * Automated reporting pipeline (database-backed, restart-safe):
 *
 *   Scheduler tick → runDueSchedules()   enqueue one generated_reports row per due schedule
 *                                         (unique index → never twice for the same period/scope)
 *                  → processReportQueue() claim rows with SKIP LOCKED → aggregate → PDF → private storage
 *                                         → queue one delivery log per recipient
 *                  → processDeliveryQueue() send with retries (exponential backoff) → delivery logs
 *                  → purgeExpiredReports() retention
 *
 * A crashed generation is recovered once its lock is older than jobTimeoutMinutes.
 * A missed schedule (server down) runs on the next tick for the period it was
 * due for, catching up at most a few occurrences.
 */

const MANAGEMENT_ROLES = [ROLES.ADMIN, ROLES.WARDEN, ROLES.ESTATE_MANAGER, ROLES.SUPERVISOR];
export const REPORT_TYPES = Object.keys(TYPE_TITLES);
const FREQ_LABEL = { weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly', custom: '' };

export async function audit(db, userId, reportId, action, metadata = {}) {
  await db.query('INSERT INTO report_audit_logs (user_id, report_id, action, metadata) VALUES ($1, $2, $3, $4)', [userId ?? null, reportId ?? null, action, metadata]);
}

// ─── Recipients: only known, active management addresses ───────────────────

/**
 * Every recipient must be an active management account (admin, warden, estate
 * manager, supervisor) or an active entry in the admin-managed report recipient
 * list. Anything else is rejected, so reports never go to unknown addresses.
 */
export async function validateRecipients(recipients = {}, db = pool) {
  const lists = { to: recipients.to ?? [], cc: recipients.cc ?? [], bcc: recipients.bcc ?? [] };
  const all = [...new Set(Object.values(lists).flat().map((e) => String(e).trim().toLowerCase()))];
  if (!all.length) return { to: [], cc: [], bcc: [] };
  const { rows } = await db.query(
    `SELECT u.email FROM users u WHERE u.email = ANY($1::text[]) AND u.is_active AND u.deleted_at IS NULL AND u.role::text = ANY($2::text[])
     UNION SELECT r.email FROM report_recipients r WHERE r.email = ANY($1::text[]) AND r.is_active AND r.deleted_at IS NULL`,
    [all, MANAGEMENT_ROLES],
  );
  const allowed = new Set(rows.map((r) => r.email));
  const rejected = all.filter((e) => !allowed.has(e));
  if (rejected.length) {
    throw ApiError.validation('Some recipients are not authorised to receive reports.', {
      recipients: `Not an active management user or approved report recipient: ${rejected.join(', ')}`,
    });
  }
  // An address appears once, in its most visible list.
  const seen = new Set();
  const out = {};
  for (const key of ['to', 'cc', 'bcc']) {
    out[key] = [...new Set(lists[key].map((e) => String(e).trim().toLowerCase()))].filter((e) => !seen.has(e) && seen.add(e));
  }
  return out;
}

/** Addresses offered in the settings UI (management users + approved recipients). */
export async function listAllowedRecipients() {
  const { rows } = await pool.query(
    `SELECT u.email, u.full_name AS name, u.role::text AS kind FROM users u
      WHERE u.is_active AND u.deleted_at IS NULL AND u.role::text = ANY($1::text[])
     UNION SELECT r.email, r.full_name, 'recipient' FROM report_recipients r WHERE r.is_active AND r.deleted_at IS NULL
     ORDER BY 2`,
    [MANAGEMENT_ROLES],
  );
  return rows;
}

// ─── Data collection ────────────────────────────────────────────────────────

async function describeFilters(filters) {
  const parts = [];
  const name = async (sql, id) => (id ? (await pool.query(sql, [id])).rows[0]?.name : null);
  const pairs = [
    ['Hostel', await name('SELECT name FROM hostels WHERE id = $1', filters.hostelId)],
    ['Block', await name(`SELECT h.code || ' · ' || b.name AS name FROM blocks b JOIN hostels h ON h.id = b.hostel_id WHERE b.id = $1`, filters.blockId)],
    ['Floor', await name(`SELECT 'Floor ' || floor_number AS name FROM floors WHERE id = $1`, filters.floorId)],
    ['Room', await name('SELECT room_number AS name FROM rooms WHERE id = $1', filters.roomId)],
    ['Category', await name('SELECT name FROM complaint_categories WHERE id = $1', filters.categoryId)],
    ['Staff', await name('SELECT full_name AS name FROM users WHERE id = $1', filters.staffId)],
  ];
  for (const [label, value] of pairs) if (value) parts.push(`${label}: ${value}`);
  if (filters.priority?.length) parts.push(`Priority: ${filters.priority.join(', ')}`);
  if (filters.status?.length) parts.push(`Status: ${filters.status.join(', ')}`);
  return parts.join(' · ') || 'All hostels and categories';
}

/** Everything a report of `type` needs, from the same calculations as the screens. */
export async function collectReportData(type, rawFilters, scope) {
  const f = rawFilters.from && rawFilters.to ? { ...rawFilters, preset: 'custom' } : rawFilters;
  const all = type === 'management';
  const need = (...types) => all || types.includes(type);
  const [dashboard, hostelReport, maintenance, staffReport, feedbackReport, complaints, students] = await Promise.all([
    getDashboard(f, scope, { fresh: true }),
    need('hostels') ? getHostelReport(f, scope) : null,
    need('maintenance') ? getMaintenanceReport(f, scope) : null,
    need('staff', 'maintenance') ? getStaffReport(f, scope) : null,
    need('feedback') ? getFeedbackReport(f, scope) : null,
    need('complaints') ? getComplaintReport({ ...f, sort: 'created', order: 'asc', limit: 2000 }, scope, { all: true }) : null,
    need('students') ? getStudentAnalytics(f, scope) : null,
  ]);
  return { ...dashboard, hostelReport, maintenance, staffReport, feedbackReport, complaints, students };
}

// ─── Enqueue ────────────────────────────────────────────────────────────────

const storedScope = (scope) => (scope?.all ? { all: true } : { role: scope.role, userId: scope.userId, hostels: scope.hostels ?? null, departmentIds: scope.departmentIds ?? null });

/** Manual request from the UI. Generation happens in the background; the row is the job. */
export async function requestReport(actor, scope, { reportType, filters: rawFilters = {}, options = {}, recipients }) {
  const filters = normalizeFilters(rawFilters);
  const period = filters.period;
  const validated = recipients ? await validateRecipients(recipients) : { to: [], cc: [], bcc: [] };
  const stored = { ...rawFilters, from: period.start, to: period.end, preset: 'custom' };
  const report = await withTransaction(async (db) => {
    const { rows } = await db.query(
      `INSERT INTO generated_reports (report_type, frequency, trigger, title, period_start, period_end, filters, scope, scope_key, options, recipients, generated_by)
       VALUES ($1, 'custom', 'manual', $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [reportType, TYPE_TITLES[reportType], period.start, period.end, stored, storedScope(scope), filtersKey(filters), options, validated, actor.id],
    );
    await audit(db, actor.id, rows[0].id, 'report.requested', { reportType, period, recipients: Object.values(validated).flat().length });
    return rows[0];
  });
  kickQueue();
  return report;
}

/** Run the queue soon in this process (the scheduler tick is the safety net after a restart). */
let kicking = false;
export function kickQueue() {
  if (env.isTest || kicking) return;
  kicking = true;
  setImmediate(async () => {
    try {
      await processReportQueue();
      await processDeliveryQueue();
    } catch (err) {
      logger.error('Report queue run failed', err);
    } finally {
      kicking = false;
    }
  });
}

// ─── Schedules ──────────────────────────────────────────────────────────────

/** The completed period a run at `at` reports on (previous Mon–Sun week, month or year). */
export function periodFor(frequency, at, timeZone = env.APP_TIMEZONE) {
  const today = zonedIsoDate(at, timeZone);
  const [y, m] = today.split('-').map(Number);
  if (frequency === 'weekly') {
    const monday = addDaysIso(today, 1 - isoWeekday(today));
    return { start: addDaysIso(monday, -7), end: addDaysIso(monday, -1) };
  }
  if (frequency === 'monthly') return m === 1 ? monthPeriod(y - 1, 12) : monthPeriod(y, m - 1);
  return { start: `${y - 1}-01-01`, end: `${y - 1}-12-31` };
}

/** The first run strictly after `after`, in the schedule's timezone. */
export function computeNextRun({ frequency, schedule_config: cfg = {}, timezone }, after = new Date()) {
  const tz = timezone || env.APP_TIMEZONE;
  const hour = cfg.hour ?? 8;
  const minute = cfg.minute ?? 0;
  const today = zonedIsoDate(after, tz);
  const at = (iso) => {
    const [y, m, d] = iso.split('-').map(Number);
    return zonedWallTimeToUtc(y, m, d, hour, minute, tz);
  };
  const [y, m] = today.split('-').map(Number);
  const candidates = [];
  if (frequency === 'weekly') {
    for (let i = 0; i <= 7; i += 1) {
      const d = addDaysIso(today, i);
      if (isoWeekday(d) === (cfg.dayOfWeek ?? 1)) candidates.push(at(d));
    }
  } else if (frequency === 'monthly') {
    for (let i = 0; i <= 2; i += 1) {
      const mm = ((m - 1 + i) % 12) + 1;
      const yy = y + Math.floor((m - 1 + i) / 12);
      candidates.push(at(`${yy}-${String(mm).padStart(2, '0')}-${String(cfg.dayOfMonth ?? 1).padStart(2, '0')}`));
    }
  } else {
    for (let i = 0; i <= 1; i += 1) {
      candidates.push(at(`${y + i}-${String(cfg.month ?? 1).padStart(2, '0')}-${String(cfg.dayOfMonth ?? 1).padStart(2, '0')}`));
    }
  }
  return candidates.find((c) => c > after);
}

/** Enqueue every due schedule. Idempotent: the unique index makes a repeat a no-op. */
export async function runDueSchedules(now = new Date()) {
  return withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT * FROM report_schedules WHERE enabled AND deleted_at IS NULL AND next_run_at <= $1 ORDER BY id FOR UPDATE SKIP LOCKED`,
      [now],
    );
    const result = { queued: 0, duplicates: 0 };
    for (const schedule of rows) {
      let due = new Date(schedule.next_run_at);
      // Catch up missed occurrences (e.g. the server was down), a few at most.
      for (let i = 0; i < 3 && due <= now; i += 1) {
        const period = periodFor(schedule.frequency, due, schedule.timezone);
        let recipients = { to: [], cc: [], bcc: [] };
        try {
          recipients = await validateRecipients(schedule.recipients, db);
        } catch (err) {
          // A recipient lost access since the schedule was saved: send to the rest, record who was dropped.
          const allowed = new Set((await listAllowedRecipients()).map((r) => r.email));
          for (const key of ['to', 'cc', 'bcc']) recipients[key] = (schedule.recipients[key] ?? []).filter((e) => allowed.has(e));
          await audit(db, null, null, 'schedule.recipients_dropped', { scheduleId: schedule.id, reason: err.details?.fields ?? err.message });
        }
        const filters = { ...schedule.filters, from: period.start, to: period.end, preset: 'custom' };
        const { rows: inserted } = await db.query(
          `INSERT INTO generated_reports (schedule_id, report_type, frequency, trigger, title, period_start, period_end, filters, scope_key, options, recipients)
           VALUES ($1, $2, $3, 'scheduled', $4, $5, $6, $7, $8, $9, $10)
           ON CONFLICT (schedule_id, report_type, period_start, period_end, scope_key) WHERE trigger = 'scheduled' DO NOTHING RETURNING id`,
          [schedule.id, schedule.report_type, schedule.frequency, `${FREQ_LABEL[schedule.frequency]} Management Report`, period.start, period.end,
            filters, filtersKey(normalizeFilters(filters)), schedule.options, recipients],
        );
        if (inserted[0]) {
          result.queued += 1;
          await audit(db, null, inserted[0].id, 'report.scheduled', { scheduleId: schedule.id, period });
        } else result.duplicates += 1;
        due = computeNextRun(schedule, due);
      }
      if (due <= now) due = computeNextRun(schedule, now);
      await db.query('UPDATE report_schedules SET next_run_at = $2, last_run_at = $3 WHERE id = $1', [schedule.id, due, now]);
    }
    return result;
  });
}

// ─── Generation ─────────────────────────────────────────────────────────────

const backoffMinutes = (attempt) => Math.min(2 ** attempt, 240);

export async function processReportQueue({ limit = 2 } = {}) {
  const settings = await getAnalyticsSettings();
  const { rows } = await pool.query(
    `UPDATE generated_reports g SET status = 'generating', locked_at = now(), attempts = g.attempts + 1, error_message = NULL
      WHERE g.id IN (
        SELECT id FROM generated_reports
         WHERE (status = 'queued' AND next_attempt_at <= now())
            OR (status = 'failed' AND file_path IS NULL AND attempts < $2 AND next_attempt_at <= now())
            OR (status = 'generating' AND locked_at < now() - make_interval(mins => $3))
         ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED)
      RETURNING g.*`,
    [limit, settings.maxAttempts, settings.jobTimeoutMinutes],
  );
  const result = { generated: 0, failed: 0 };
  for (const row of rows) {
    try {
      await withTimeout(generate(row, settings), settings.jobTimeoutMinutes * 60_000);
      result.generated += 1;
    } catch (err) {
      result.failed += 1;
      logger.error(`Report #${row.id} generation failed (attempt ${row.attempts})`, err);
      await pool.query(
        `UPDATE generated_reports SET status = 'failed', locked_at = NULL, error_message = $2,
                next_attempt_at = now() + make_interval(mins => $3) WHERE id = $1`,
        [row.id, `Generation failed: ${String(err.message).slice(0, 400)}`, backoffMinutes(row.attempts)],
      );
      await audit(pool, null, row.id, 'report.failed', { attempt: row.attempts, error: String(err.message).slice(0, 300) });
    }
  }
  return result;
}

function withTimeout(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Report generation timed out')), ms); })])
    .finally(() => clearTimeout(timer));
}

async function generate(row, settings) {
  const scope = row.scope?.all ? { all: true, role: 'admin' } : row.scope;
  const filters = normalizeFilters(row.filters);
  const data = await collectReportData(row.report_type, row.filters, scope);
  const generatedBy = row.generated_by
    ? (await pool.query('SELECT full_name FROM users WHERE id = $1', [row.generated_by])).rows[0]?.full_name ?? 'Unknown user'
    : 'Automated Reporting System';
  const generatedAt = new Date().toISOString();
  const meta = { title: row.title, period: filters.period, timezone: env.APP_TIMEZONE, generatedAt, generatedBy, filterText: await describeFilters(filters) };
  const pdf = await renderReportPdf(row.report_type, data, meta, row.options);
  const key = await saveFile(pdf, { prefix: 'reports', ext: 'pdf' });
  const summary = { ...data.summary, kpis: data.kpis.map(({ key: k, label, value, previous, change, unit }) => ({ key: k, label, value, previous, change, unit })), findings: findings(data) };
  const recipients = Object.values(row.recipients ?? {}).flat().length;
  await withTransaction(async (db) => {
    // If a stale-lock recovery already finished this report, keep the first file.
    const { rowCount } = await db.query(
      `UPDATE generated_reports SET status = $2, file_path = $3, file_name = $4, file_size = $5, summary_data = $6, generated_at = $7,
              expires_at = now() + make_interval(days => $8), locked_at = NULL, error_message = NULL
        WHERE id = $1 AND file_path IS NULL`,
      [row.id, recipients ? 'sending' : 'generated', key, reportFileName(row.frequency, row.report_type, filters.period), pdf.length, summary, generatedAt, settings.retentionDays],
    );
    if (!rowCount) {
      await removeFile(key).catch(() => {});
      return;
    }
    if (recipients) await queueDeliveries(db, row.id, row.recipients, null, 1);
    await audit(db, null, row.id, 'report.generated', { size: pdf.length, recipients });
  });
}

// ─── Delivery ───────────────────────────────────────────────────────────────

async function queueDeliveries(db, reportId, recipients, actorId, batch) {
  let queued = 0;
  for (const type of ['to', 'cc', 'bcc']) {
    for (const email of recipients[type] ?? []) {
      const { rowCount } = await db.query(
        `INSERT INTO report_delivery_logs (report_id, batch, recipient_email, recipient_type, requested_by) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (report_id, batch, recipient_email) DO NOTHING`,
        [reportId, batch, email, type, actorId],
      );
      queued += rowCount;
    }
  }
  return queued;
}

async function readStored(key) {
  const chunks = [];
  for await (const chunk of openReadStream(key)) chunks.push(chunk);
  return Buffer.concat(chunks);
}

export function renderReportEmail(report) {
  const s = report.summary_data ?? {};
  const label = periodText({ start: toIso(report.period_start), end: toIso(report.period_end) });
  const kind = FREQ_LABEL[report.frequency] ? `${FREQ_LABEL[report.frequency]} Management Report` : report.title;
  const subject = (report.options?.subject?.trim() || 'DSU Hostel Help Desk | {report} | {period}').replace('{report}', kind).replace('{period}', label);
  const intro = report.options?.message?.trim() || 'Please find attached the hostel maintenance and complaint management report for the specified reporting period.';
  const hours = (v) => (v === null || v === undefined ? 'Not available' : `${v} hours`);
  const lines = [
    ['Total complaints', s.total ?? 0],
    ['Resolved complaints', s.resolved ?? 0],
    ['Pending complaints', s.open ?? 0],
    ['Critical complaints', s.critical ?? 0],
    ['Overdue complaints', s.overdue ?? 0],
    ['Resolution rate', s.resolution_rate === null || s.resolution_rate === undefined ? 'Not available' : `${s.resolution_rate}%`],
    ['Average resolution time', hours(s.avg_resolution_hours)],
  ];
  const text = [
    'Dear Management Team,', '', intro, '', `Reporting period: ${label}`, '', 'Report Summary:', '',
    ...lines.map(([k, v]) => `- ${k}: ${v}`), '',
    'The attached PDF contains detailed graphical analytics, hostel performance, maintenance statistics, and operational insights.', '',
    'Regards,', 'DSU Hostel Help Desk', 'Automated Reporting System',
  ].join('\n');
  const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const html = `<!doctype html><html><body style="margin:0;background:#f4f5f9;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#191919">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden">
<tr><td style="background:#3538cd;color:#ffffff;padding:20px 24px"><div style="font-size:12px;opacity:.85">Dhanalakshmi Srinivasan University</div>
<div style="font-size:18px;font-weight:700;margin-top:4px">${esc(kind)}</div><div style="font-size:13px;margin-top:2px">${esc(label)}</div></td></tr>
<tr><td style="padding:24px;font-size:14px;line-height:1.6"><p style="margin:0 0 12px">Dear Management Team,</p><p style="margin:0 0 16px">${esc(intro)}</p>
<p style="margin:0 0 8px;font-weight:700">Report Summary</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">
${lines.map(([k, v]) => `<tr><td style="padding:8px 0;border-bottom:1px solid #eceef3;color:#666666">${esc(k)}</td><td align="right" style="padding:8px 0;border-bottom:1px solid #eceef3;font-weight:700">${esc(v)}</td></tr>`).join('')}
</table>
<p style="margin:16px 0">The attached PDF contains detailed graphical analytics, hostel performance, maintenance statistics, and operational insights.</p>
<p style="margin:0">Regards,<br>DSU Hostel Help Desk<br>Automated Reporting System</p></td></tr>
<tr><td style="padding:12px 24px;background:#f7f7f9;font-size:11px;color:#666666">Confidential: intended only for authorised university staff.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject, text, html };
}

const toIso = (d) => (d instanceof Date ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : String(d).slice(0, 10));

/**
 * Send pending deliveries. "accepted" means the mail server accepted the message
 * (we cannot confirm inbox delivery); "skipped" means a placeholder address was
 * not sent. Failures back off exponentially up to the attempt limit.
 */
export async function processDeliveryQueue({ limit = 10 } = {}) {
  const settings = await getAnalyticsSettings();
  const touched = new Set();
  const result = await withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT d.*, g.file_path, g.file_name FROM report_delivery_logs d JOIN generated_reports g ON g.id = d.report_id
        WHERE d.delivery_status = 'pending' AND d.next_attempt_at <= now() AND g.file_path IS NOT NULL
        ORDER BY d.id LIMIT $1 FOR UPDATE OF d SKIP LOCKED`,
      [limit],
    );
    const out = { accepted: 0, skipped: 0, failed: 0, retrying: 0 };
    const files = new Map();
    for (const row of rows) {
      touched.add(row.report_id);
      try {
        if (!files.has(row.report_id)) {
          const report = (await db.query('SELECT * FROM generated_reports WHERE id = $1', [row.report_id])).rows[0];
          files.set(row.report_id, { report, pdf: await readStored(row.file_path) });
        }
        const { report, pdf } = files.get(row.report_id);
        const message = renderReportEmail(report);
        const outcome = await sendEmail({ to: row.recipient_email, ...message, attachments: [{ filename: row.file_name, content: pdf, contentType: 'application/pdf' }] });
        const status = outcome.skipped ? 'skipped' : 'accepted';
        await db.query(
          `UPDATE report_delivery_logs SET delivery_status = $2, attempt_count = attempt_count + 1, last_attempt_at = now(), error_message = $3,
                  provider_message_id = $4, sent_at = CASE WHEN $2 = 'accepted' THEN now() END WHERE id = $1`,
          [row.id, status, status === 'skipped' ? 'Placeholder address: not sent' : null, outcome.messageId ?? null],
        );
        out[status] += 1;
      } catch (err) {
        const attempts = row.attempt_count + 1;
        const final = attempts >= settings.maxAttempts;
        await db.query(
          `UPDATE report_delivery_logs SET attempt_count = $2, last_attempt_at = now(), error_message = $3,
                  delivery_status = $4, next_attempt_at = now() + make_interval(mins => $5) WHERE id = $1`,
          [row.id, attempts, String(err.message).slice(0, 500), final ? 'failed' : 'pending', backoffMinutes(attempts)],
        );
        out[final ? 'failed' : 'retrying'] += 1;
        logger.warn(`Report email to ${maskEmail(row.recipient_email)} failed (attempt ${attempts}/${settings.maxAttempts}): ${err.message}`);
      }
    }
    return out;
  });
  for (const id of touched) await refreshReportStatus(id);
  return result;
}

/** Report status from its latest batch: sending while any are pending; failed if any failed; otherwise sent. */
async function refreshReportStatus(reportId) {
  await pool.query(
    `WITH latest AS (
       SELECT delivery_status FROM report_delivery_logs WHERE report_id = $1 AND batch = (SELECT max(batch) FROM report_delivery_logs WHERE report_id = $1)
     )
     UPDATE generated_reports SET
       status = CASE WHEN EXISTS (SELECT 1 FROM latest WHERE delivery_status = 'pending') THEN 'sending'
                     WHEN EXISTS (SELECT 1 FROM latest WHERE delivery_status = 'failed') THEN 'failed'
                     ELSE 'sent' END,
       error_message = CASE WHEN EXISTS (SELECT 1 FROM latest WHERE delivery_status = 'failed')
                            THEN (SELECT count(*) FROM latest WHERE delivery_status = 'failed') || ' of ' || (SELECT count(*) FROM latest) || ' email deliveries failed.'
                            ELSE NULL END
     WHERE id = $1 AND file_path IS NOT NULL`,
    [reportId],
  );
}

// ─── Retention ──────────────────────────────────────────────────────────────

export async function purgeExpiredReports({ limit = 50 } = {}) {
  const { rows } = await pool.query(
    `DELETE FROM generated_reports WHERE id IN (
       SELECT id FROM generated_reports WHERE expires_at < now() AND status NOT IN ('queued', 'generating', 'sending') ORDER BY expires_at LIMIT $1)
     RETURNING id, file_path`,
    [limit],
  );
  for (const row of rows) {
    if (row.file_path) await removeFile(row.file_path).catch((err) => logger.warn(`Could not remove ${row.file_path}: ${err.message}`));
    await audit(pool, null, row.id, 'report.expired');
  }
  return { purged: rows.length };
}


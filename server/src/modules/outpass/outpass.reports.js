import * as XLSX from 'xlsx';
import PDFDocument from 'pdfkit';
import { pool, withTransaction } from '../../config/db.js';
import { ROLES, ROLE_LABELS } from '../../constants/roles.js';
import { sendEmail } from '../../integrations/email/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { toCsv } from '../../utils/csv.js';
import { logger } from '../../utils/logger.js';
import { addDaysIso, formatInstitutionDate, formatInstitutionDateTime, isoWeekday, todayIso, zonedIsoDate, zonedWallTimeToUtc } from '../../utils/time.js';
import { computeNextRun, periodFor } from '../analytics/analytics.jobs.js';
import { SERIES, hbars, heading, table } from '../analytics/analytics.pdf.js';
import { IS_WARDEN_NOTICE, WARDEN_JOINS, WARDEN_STATUS_SQL, loadViewer } from './outpass.access.js';
import { audit, auditConfig } from './outpass.audit.js';
import { LEVELS, STATUS_LABELS } from './outpass.constants.js';
import { analytics, filterOptions } from './outpass.insights.js';
import { scopedQuery } from './outpass.query.js';

/** Outpass reports: on screen, as PDF / Excel / CSV, and by scheduled email. */
const { ADMIN, MENTOR, HOD, AD, DEAN, WARDEN } = ROLES;
const EVERYONE = [ADMIN, MENTOR, HOD, AD, DEAN, WARDEN];
export const MAX_ROWS = 10_000;
const PDF_ROWS = 1_000;

// `view` narrows the records, `group` adds a breakdown, `level` lists approval decisions.
export const REPORTS = Object.freeze({
  daily: { title: 'Daily Outpass Report', roles: EVERYONE, period: 'daily', group: 'byDepartment' },
  weekly: { title: 'Weekly Outpass Report', roles: EVERYONE, period: 'weekly', group: 'byDepartment' },
  monthly: { title: 'Monthly Outpass Report', roles: EVERYONE, period: 'monthly', group: 'byDepartment' },
  yearly: { title: 'Yearly Outpass Report', roles: EVERYONE, period: 'yearly', group: 'monthly' },
  student_history: { title: 'Student Outpass History', roles: EVERYONE, group: 'byType' },
  department: { title: 'Department-wise Outpass Report', roles: [ADMIN, HOD, DEAN], group: 'byDepartment' },
  school: { title: 'School-wise Outpass Report', roles: [ADMIN, DEAN], group: 'bySchool' },
  hostel: { title: 'Hostel-wise Outpass Report', roles: [ADMIN, DEAN, WARDEN], group: 'byHostel' },
  mentor_approvals: { title: 'Mentor Approval Report', roles: [ADMIN, MENTOR], level: 1 },
  hod_approvals: { title: 'HOD Approval Report', roles: [ADMIN, HOD], level: 2 },
  ad_approvals: { title: 'AD Approval Report', roles: [ADMIN, AD], level: 3 },
  dean_approvals: { title: 'Dean Approval Report', roles: [ADMIN, DEAN], level: 4 },
  warden_approvals: { title: 'Warden Approval Report', roles: [ADMIN, WARDEN], level: 5 },
  warden_notifications: { title: 'Warden Notification Report', roles: [ADMIN, WARDEN], warden: true },
  pending: { title: 'Pending Applications Report', roles: [ADMIN, MENTOR, HOD, AD, DEAN], view: 'pending', group: 'byDepartment' },
  rejected: { title: 'Rejected Applications Report', roles: [ADMIN, MENTOR, HOD, AD, DEAN], view: 'rejected', group: 'byDepartment' },
  generated: { title: 'Generated Outpass Report', roles: [ADMIN, DEAN, WARDEN], document: 'GENERATED', group: 'byHostel' },
  processing_time: { title: 'Processing Time Report', roles: [ADMIN, MENTOR, HOD, AD, DEAN], processing: true, group: 'byDepartment' },
});
export const reportTypesFor = (role) => Object.entries(REPORTS).filter(([, r]) => r.roles.includes(role)).map(([type, r]) => ({ type, title: r.title, period: r.period ?? null }));

/** The current day / week / month / year up to today. */
function currentPeriod(period) {
  const today = todayIso();
  return { daily: today, weekly: addDaysIso(today, 1 - isoWeekday(today)), monthly: `${today.slice(0, 7)}-01`, yearly: `${today.slice(0, 4)}-01-01` }[period];
}

const when = (value) => (value ? formatInstitutionDateTime(value) : '');
const spent = (from, to) => (from && to ? Math.round(((new Date(to) - new Date(from)) / 3_600_000) * 10) / 10 : '');
const BREAKDOWN = ['Name', 'Applications', 'Approved', 'Rejected', 'Pending', 'Approval rate %', 'Average hours'];
const breakdownRow = (r) => [r.name ?? '', r.total, r.approved, r.rejected, r.pending, r.approvalRate ?? '', r.avgHours ?? ''];

async function records(viewer, def, query, limit) {
  const params = [];
  const add = (value) => `$${params.push(value)}`;
  const { from, where } = scopedQuery(viewer, query, add);
  const s = (key) => `o.snapshot->>'${key}'`;
  const student = `o.outpass_number, ${s('studentName')} AS student, ${s('registerNumber')} AS roll, ${s('department')} AS department`;
  const select = async (columns, join, order, extra = '') =>
    (await pool.query(`SELECT ${columns}, count(*) OVER () AS total_count FROM ${from} ${join} ${where}${extra ? `${where ? ' AND' : 'WHERE'} ${extra}` : ''} ORDER BY ${order} LIMIT ${add(limit)}`, params)).rows;

  if (def.level) {
    const rows = await select(`${student}, a.approver_name, a.status, a.received_at, a.action_at, a.remarks`, `JOIN outpass_approvals a ON a.outpass_id = o.id AND a.approval_level = ${def.level}`, 'a.received_at DESC, o.id DESC', 'a.received_at IS NOT NULL');
    return {
      headers: ['Outpass No.', 'Student', 'Roll No.', 'Department', LEVELS[def.level - 1].label, 'Decision', 'Received', 'Decided', 'Hours', 'Remarks'],
      rows: rows.map((r) => [r.outpass_number, r.student, r.roll, r.department, r.approver_name, r.status, when(r.received_at), when(r.action_at), spent(r.received_at, r.action_at), r.remarks ?? '']),
      total: rows[0]?.total_count ?? 0,
    };
  }
  if (def.warden) {
    const own = viewer.role === WARDEN ? `AND x.recipient_id = ${add(viewer.id)}` : '';
    const rows = await select(
      `${student}, ${s('hostelName')} AS hostel, ${s('roomNumber')} AS room, u.full_name AS warden, x.created_at AS notified, n.read_at, x.acknowledged_at, ${WARDEN_STATUS_SQL} AS notice_status, COALESCE(d.status::text, 'not queued') AS email`,
      `JOIN outpass_notifications x ON x.outpass_id = o.id AND ${IS_WARDEN_NOTICE} ${own} ${WARDEN_JOINS} JOIN users u ON u.id = x.recipient_id`, 'x.created_at DESC, x.id DESC',
    );
    return {
      headers: ['Outpass No.', 'Student', 'Roll No.', 'Department', 'Hostel', 'Room', 'Warden', 'Notified', 'Read', 'Acknowledged', 'Status', 'Email'],
      rows: rows.map((r) => [r.outpass_number, r.student, r.roll, r.department, r.hostel, r.room, r.warden, when(r.notified), when(r.read_at), when(r.acknowledged_at), r.notice_status, r.email]),
      total: rows[0]?.total_count ?? 0,
    };
  }
  const decision = (level) => `(SELECT a.action_at FROM outpass_approvals a WHERE a.outpass_id = o.id AND a.approval_level = ${level})`;
  const received = (level) => `(SELECT a.received_at FROM outpass_approvals a WHERE a.outpass_id = o.id AND a.approval_level = ${level})`;
  const rows = await select(
    `${student}, ${s('academicYear')} AS year, ${s('hostelName')} AS hostel, ${s('roomNumber')} AS room, t.name AS type, o.destination, o.requested_exit_at, o.requested_return_at, o.status, o.submitted_at, o.final_approved_at,
     ${[1, 2, 3].map((l) => `${decision(l)} AS a${l}, ${received(l)} AS r${l}`).join(', ')}`,
    '', 'o.submitted_at DESC, o.id DESC',
  );
  const total = rows[0]?.total_count ?? 0;
  if (def.processing) {
    return {
      headers: ['Outpass No.', 'Student', 'Roll No.', 'Department', 'Status', 'Submitted', 'Mentor hours', 'HOD hours', 'Dean hours', 'Total hours'],
      rows: rows.map((r) => [r.outpass_number, r.student, r.roll, r.department, STATUS_LABELS[r.status], when(r.submitted_at), spent(r.r1, r.a1), spent(r.r2, r.a2), spent(r.r3, r.a3), spent(r.submitted_at, r.final_approved_at)]),
      total,
    };
  }
  return {
    headers: ['Outpass No.', 'Student', 'Roll No.', 'Department', 'Year', 'Hostel', 'Room', 'Type', 'Destination', 'Exit', 'Return', 'Submitted', 'Status'],
    rows: rows.map((r) => [r.outpass_number, r.student, r.roll, r.department, r.year ?? '', r.hostel, r.room, r.type, r.destination, when(r.requested_exit_at), when(r.requested_return_at), when(r.submitted_at), STATUS_LABELS[r.status]]),
    total,
  };
}

async function describeFilters(viewer, query) {
  const options = await filterOptions(viewer);
  const named = { typeId: ['Type', 'types'], departmentId: ['Department', 'departments'], schoolId: ['School', 'schools'], hostelId: ['Hostel', 'hostels'], mentorId: ['Mentor', 'mentors'], hodId: ['HOD', 'hods'], deanId: ['Dean', 'deans'], wardenId: ['Warden', 'wardens'] };
  const parts = [];
  for (const [key, [label, list]] of Object.entries(named)) if (query[key]) parts.push(`${label}: ${options[list].find((o) => o.id === query[key])?.name ?? `#${query[key]}`}`);
  if (query.academicYear) parts.push(`Year: ${query.academicYear}`);
  if (query.section) parts.push(`Section: ${query.section}`);
  if (query.room) parts.push(`Room: ${query.room}`);
  if (query.status?.length) parts.push(`Status: ${query.status.map((v) => STATUS_LABELS[v]).join(', ')}`);
  if (query.search) parts.push(`Search: "${query.search}"`);
  return parts.join(' · ') || 'None';
}

const LABELS = {
  total: 'Applications', approved: 'Approved', rejected: 'Rejected', pending: 'Pending', generated: 'Documents generated', cancelled: 'Cancelled', expired: 'Expired', avgHours: 'Average approval time (hours)',
};

/** @returns the report as plain data; every format is rendered from it */
export async function buildReport(viewer, type, rawQuery, { limit = MAX_ROWS } = {}) {
  const def = REPORTS[type];
  if (!def?.roles.includes(viewer.role)) throw ApiError.forbidden('This report is not available to you.', 'REPORT_NOT_ALLOWED');
  const { view: _view, page: _page, pageSize: _size, ...query } = rawQuery;
  if (def.period && !query.from && !query.to) Object.assign(query, { from: currentPeriod(def.period), to: todayIso() });
  if (def.view) query.view = def.view;
  if (def.document) query.documentStatus = def.document;
  const [data, list, filterText] = await Promise.all([analytics(viewer, query), records(viewer, def, query, limit), describeFilters(viewer, query)]);
  const byLevel = def.level && viewer.role === ADMIN ? data.approvers.filter((a) => a.level === LEVELS[def.level - 1].label) : null;
  const breakdown = byLevel ?? (def.warden ? null : data[def.group ?? 'byDepartment']);
  const chartItems = def.warden
    ? data.wardenNotifications.map((r) => ({ label: r.status, value: r.total }))
    : def.processing ? data.stages.map((r) => ({ label: r.level, value: r.avgHours ?? 0 })) : breakdown.map((r) => ({ label: r.name ?? '-', value: r.total }));
  return {
    type,
    title: def.title,
    scope: viewer.role === ADMIN ? 'University-wide' : `${ROLE_LABELS[viewer.role]}: own records`,
    period: query.from || query.to ? `${query.from ? formatInstitutionDate(query.from) : 'Beginning'} to ${query.to ? formatInstitutionDate(query.to) : 'today'}` : 'All dates',
    from: query.from ?? null,
    to: query.to ?? null,
    filterText,
    generatedAt: new Date().toISOString(),
    summary: Object.entries(LABELS).map(([key, label]) => ({ key, label, value: data.summary[key] })),
    chart: { title: def.warden ? 'Notifications by status' : def.processing ? 'Average hours per stage' : 'Applications', items: chartItems },
    breakdown: breakdown ? { headers: BREAKDOWN, rows: breakdown.map(breakdownRow) } : null,
    ...list,
  };
}

// ─── Formats ────────────────────────────────────────────────────────────────

const latin = (value) => String(value ?? '').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
const headLines = (r) => [['Report', r.title], ['Scope', r.scope], ['Submitted between', r.period], ['Filters', r.filterText], ['Generated', formatInstitutionDateTime(r.generatedAt)], ['Records', r.total]];

function toXlsx(r) {
  const sheet = (rows) => {
    const ws = XLSX.utils.aoa_to_sheet(rows.map((row) => row.map((v) => (typeof v === 'number' ? v : String(v ?? '')))));
    // Text stays text: no cell can become a formula.
    for (const [ref, cell] of Object.entries(ws)) if (!ref.startsWith('!') && cell.t !== 'n') { cell.t = 's'; delete cell.f; }
    const widest = rows.reduce((max, row) => row.map((v, i) => Math.max(max[i] ?? 0, String(v ?? '').length)), []);
    ws['!cols'] = widest.map((n) => ({ wch: Math.min(40, n + 2) }));
    return ws;
  };
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet([...headLines(r), [], ...r.summary.map((s) => [s.label, s.value ?? '']), ...(r.breakdown ? [[], r.breakdown.headers, ...r.breakdown.rows] : [])]), 'Summary');
  XLSX.utils.book_append_sheet(wb, sheet([r.headers, ...r.rows]), 'Records');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
}

/** The detail table on landscape pages: wrapped cells, and columns wide enough that no word (or number) is cut. */
function recordPages(doc, r) {
  const X = 36;
  const addPage = () => doc.addPage({ size: 'A4', layout: 'landscape', margin: X });
  addPage();
  const W = doc.page.width - X * 2;
  const rows = r.rows.slice(0, PDF_ROWS).map((row) => row.map(latin));
  const SIZE = 7;
  doc.font('Helvetica-Bold').fontSize(SIZE);
  const sample = [r.headers, ...rows.slice(0, 300)];
  const longestWord = r.headers.map((_, i) => Math.min(110, Math.max(...sample.map((row) => Math.max(...String(row[i]).split(' ').map((word) => doc.widthOfString(word)))))) + 9);
  const ideal = r.headers.map((_, i) => Math.min(150, Math.max(...sample.map((row) => doc.widthOfString(String(row[i]))))) + 9);
  const base = longestWord.reduce((a, b) => a + b, 0);
  const wanted = ideal.map((w, i) => Math.max(0, w - longestWord[i]));
  const extra = wanted.reduce((a, b) => a + b, 0) || 1;
  const widths = longestWord.map((w, i) => (base >= W ? (w / base) * W : w + (wanted[i] / extra) * (W - base)));
  const draw = (row, font, fill) => {
    doc.font(font).fontSize(SIZE);
    const h = Math.min(60, Math.max(...row.map((value, i) => doc.heightOfString(String(value) || ' ', { width: widths[i] - 8 })))) + 6;
    if (doc.y + h > doc.page.height - 44) {
      addPage();
      if (font !== 'Helvetica-Bold') draw(r.headers, 'Helvetica-Bold', '#eef0fb');
      doc.font(font).fontSize(SIZE);
    }
    const y = doc.y;
    if (fill) doc.rect(X, y, W, h).fill(fill);
    let x = X;
    doc.fillColor('#191919');
    row.forEach((value, i) => {
      doc.text(String(value), x + 4, y + 3, { width: widths[i] - 8, height: h - 4, ellipsis: true });
      x += widths[i];
    });
    doc.y = y + h;
  };
  doc.font('Helvetica-Bold').fontSize(14).fillColor('#191919').text('Records', X, X);
  doc.font('Helvetica').fontSize(8).fillColor('#666666').text(r.total > PDF_ROWS ? `First ${PDF_ROWS} of ${r.total}. Use Excel or CSV for all records.` : `${r.total} record(s)`);
  doc.y += 6;
  draw(r.headers, 'Helvetica-Bold', '#eef0fb');
  rows.forEach((row, i) => draw(row, 'Helvetica', i % 2 ? '#f7f7f9' : null));
  if (!rows.length) doc.font('Helvetica-Oblique').fontSize(9).fillColor('#666666').text('No records match.', X + 4, doc.y + 6);
}

function toPdf(r) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50, bufferPages: true, info: { Title: r.title, Author: 'DSU GatePass' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    heading(doc, r.title, latin(`Dhanalakshmi Srinivasan University - DSU GatePass - generated ${formatInstitutionDateTime(r.generatedAt)}`));
    doc.font('Helvetica').fontSize(9).fillColor('#191919').text(latin(`Scope: ${r.scope}   |  Submitted: ${r.period}  |  Filters: ${r.filterText}`), { width: doc.page.width - 100 });
    doc.y += 10;
    table(doc, [{ label: 'Summary', width: 0.7, get: (s) => s.label }, { label: 'Value', width: 0.3, align: 'right', get: (s) => s.value }], r.summary);
    hbars(doc, r.chart.title, r.chart.items.map((i) => ({ ...i, label: latin(i.label) })), { color: SERIES[0] });
    const columns = (headers, rows) => {
      const weights = headers.map((h, i) => Math.min(24, Math.max(h.length, ...rows.slice(0, 200).map((row) => String(row[i] ?? '').length))));
      const sum = weights.reduce((a, b) => a + b, 0);
      return headers.map((label, i) => ({ label, width: weights[i] / sum, get: (row) => latin(row[i]) }));
    };
    if (r.breakdown) {
      heading(doc, 'Breakdown');
      table(doc, columns(r.breakdown.headers, r.breakdown.rows), r.breakdown.rows, { empty: 'No records match.' });
    }
    recordPages(doc, r);
    const { count } = doc.bufferedPageRange();
    for (let i = 0; i < count; i += 1) {
      doc.switchToPage(i);
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(7.5).fillColor('#666666')
        .text(`DSU GatePass - ${r.title} - Page ${i + 1} of ${count} - Confidential`, 50, doc.page.height - 32, { width: doc.page.width - 100, align: 'center', lineBreak: false });
    }
    doc.end();
  });
}

const FORMATS = {
  csv: { mime: 'text/csv; charset=utf-8', render: (r) => Buffer.from(toCsv(r.headers, r.rows), 'utf8') },
  xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', render: toXlsx },
  pdf: { mime: 'application/pdf', render: toPdf },
};

export async function renderReport(report, format) {
  const stamp = report.from ? `${report.from}_${report.to ?? todayIso()}` : todayIso();
  return { buffer: await FORMATS[format].render(report), contentType: FORMATS[format].mime, fileName: `DSU_Outpass_${report.type}_${stamp}.${format}` };
}

export async function exportReport(actor, viewer, type, format, query) {
  const report = await buildReport(viewer, type, query);
  const file = await renderReport(report, format);
  await audit(pool, actor, 'report.exported', { type, format, records: report.total, filters: report.filterText, period: report.period });
  return file;
}

// ─── Schedules ──────────────────────────────────────────────────────────────

/** Analytics has weekly, monthly and yearly; outpass reports add daily. */
export function nextRun(schedule, after = new Date()) {
  if (schedule.frequency !== 'daily') return computeNextRun(schedule, after);
  const { hour = 8, minute = 0 } = schedule.schedule_config ?? {};
  for (let i = 0; ; i += 1) {
    const [y, m, d] = addDaysIso(zonedIsoDate(after), i).split('-').map(Number);
    const at = zonedWallTimeToUtc(y, m, d, hour, minute);
    if (at > after) return at;
  }
}
export function completedPeriod(frequency, at) {
  if (frequency !== 'daily') return periodFor(frequency, at);
  const yesterday = addDaysIso(zonedIsoDate(at), -1);
  return { start: yesterday, end: yesterday };
}

/** Whose view a recipient gets: faculty and wardens their own, administrators and approved recipients everything. */
async function recipientViewer(email, db = pool) {
  const { rows } = await db.query('SELECT id, role FROM users WHERE email = $1 AND is_active AND deleted_at IS NULL', [email]);
  if (rows[0]) return EVERYONE.includes(rows[0].role) ? loadViewer(rows[0]) : null;
  const { rowCount } = await db.query('SELECT 1 FROM report_recipients WHERE email = $1 AND is_active AND deleted_at IS NULL', [email]);
  return rowCount ? { id: null, role: ADMIN, scope: null } : null;
}

export async function recipientOptions() {
  const { rows } = await pool.query(
    `SELECT email, full_name AS name, role::text AS role FROM users WHERE is_active AND deleted_at IS NULL AND role::text = ANY($1::text[])
     UNION ALL SELECT email, full_name, 'recipient' FROM report_recipients r WHERE is_active AND deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM users u WHERE u.email = r.email) ORDER BY 2`,
    [EVERYONE],
  );
  return rows;
}

const scheduleDto = (r) => ({
  id: r.id, name: r.name, frequency: r.frequency, config: r.schedule_config, reportType: r.report_type, format: r.format, filters: r.filters, recipients: r.recipients,
  enabled: r.enabled, nextRunAt: r.next_run_at, lastRunAt: r.last_run_at,
});

export async function listSchedules() {
  const [{ rows }, { rows: deliveries }] = await Promise.all([
    pool.query('SELECT * FROM outpass_report_schedules WHERE deleted_at IS NULL ORDER BY id'),
    pool.query(`SELECT d.*, s.name FROM outpass_report_deliveries d JOIN outpass_report_schedules s ON s.id = d.schedule_id ORDER BY d.id DESC LIMIT 50`),
  ]);
  return {
    schedules: rows.map(scheduleDto),
    deliveries: deliveries.map((d) => ({
      id: d.id, schedule: d.name, periodStart: d.period_start, periodEnd: d.period_end, recipient: d.recipient_email, format: d.format, status: d.status, attempts: d.attempts, error: d.last_error, sentAt: d.sent_at, createdAt: d.created_at,
    })),
    reportTypes: reportTypesFor(ADMIN),
    recipientOptions: await recipientOptions(),
  };
}

/** Create (no id) or change a schedule. */
export async function saveSchedule(actor, id, input) {
  return withTransaction(async (db) => {
    let before = null;
    if (id) {
      before = (await db.query('SELECT * FROM outpass_report_schedules WHERE id = $1 AND deleted_at IS NULL FOR UPDATE', [id])).rows[0];
      if (!before) throw ApiError.notFound('Schedule not found.', 'SCHEDULE_NOT_FOUND');
    }
    const next = {
      name: input.name ?? before?.name, frequency: input.frequency ?? before?.frequency, schedule_config: input.config ?? before?.schedule_config ?? { hour: 8, minute: 0 },
      report_type: input.reportType ?? before?.report_type, format: input.format ?? before?.format ?? 'pdf', filters: input.filters ?? before?.filters ?? {},
      recipients: [...new Set(input.recipients ?? before?.recipients ?? [])], enabled: input.enabled ?? before?.enabled ?? false,
    };
    for (const email of next.recipients) {
      const viewer = await recipientViewer(email, db);
      if (!viewer) throw ApiError.validation(undefined, { recipients: `${email} is not an active faculty, warden or administrator account or an approved report recipient` });
      if (!REPORTS[next.report_type].roles.includes(viewer.role)) throw ApiError.validation(undefined, { recipients: `${email} (${ROLE_LABELS[viewer.role]}) may not receive this report type` });
    }
    if (next.enabled && !next.recipients.length) throw ApiError.validation(undefined, { recipients: 'Add at least one recipient before enabling the schedule' });
    const values = [next.name, next.frequency, next.schedule_config, next.report_type, next.format, next.filters, next.recipients, next.enabled, next.enabled ? nextRun(next) : null, actor.id];
    const { rows } = id
      ? await db.query(
          `UPDATE outpass_report_schedules SET name = $1, frequency = $2, schedule_config = $3, report_type = $4, format = $5, filters = $6, recipients = $7, enabled = $8, next_run_at = $9, updated_by = $10 WHERE id = $11 RETURNING *`,
          [...values, id])
      : await db.query(
          `INSERT INTO outpass_report_schedules (name, frequency, schedule_config, report_type, format, filters, recipients, enabled, next_run_at, created_by) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
          values);
    await auditConfig(db, actor, id ? 'outpass_schedule.updated' : 'outpass_schedule.created', {
      entityType: 'outpass_schedule', entityId: rows[0].id, entityLabel: rows[0].name, previous: before && scheduleDto(before), next: scheduleDto(rows[0]),
    });
    return scheduleDto(rows[0]);
  });
}

export async function deleteSchedule(actor, id) {
  await withTransaction(async (db) => {
    const { rows } = await db.query('UPDATE outpass_report_schedules SET deleted_at = now(), enabled = FALSE WHERE id = $1 AND deleted_at IS NULL RETURNING id, name', [id]);
    if (!rows[0]) throw ApiError.notFound('Schedule not found.', 'SCHEDULE_NOT_FOUND');
    await auditConfig(db, actor, 'outpass_schedule.deleted', { entityType: 'outpass_schedule', entityId: id, entityLabel: rows[0].name });
  });
}

/** Scheduler: queue one email per recipient for each due schedule. The unique key makes a repeat a no-op. */
export async function queueScheduledReports(now = new Date()) {
  return withTransaction(async (db) => {
    const { rows } = await db.query('SELECT * FROM outpass_report_schedules WHERE enabled AND deleted_at IS NULL AND next_run_at <= $1 ORDER BY id FOR UPDATE SKIP LOCKED', [now]);
    let queued = 0;
    for (const schedule of rows) {
      const period = completedPeriod(schedule.frequency, new Date(schedule.next_run_at));
      for (const email of schedule.recipients) {
        const { rowCount } = await db.query(
          `INSERT INTO outpass_report_deliveries (schedule_id, report_type, format, filters, period_start, period_end, recipient_email) VALUES ($1, $2, $3, $4, $5, $6, $7)
           ON CONFLICT ON CONSTRAINT outpass_report_deliveries_key DO NOTHING`,
          [schedule.id, schedule.report_type, schedule.format, schedule.filters, period.start, period.end, email],
        );
        queued += rowCount;
      }
      await db.query('UPDATE outpass_report_schedules SET last_run_at = $2, next_run_at = $3 WHERE id = $1', [schedule.id, now, nextRun(schedule, now)]);
    }
    return queued;
  });
}

const MAX_ATTEMPTS = 5;

/** Scheduler: send queued report emails, retrying with a growing delay. */
export async function sendScheduledReports({ limit = 10 } = {}) {
  // Claiming pushes next_attempt_at forward, so a second worker skips the row and a crash is retried later.
  const { rows } = await pool.query(
    `UPDATE outpass_report_deliveries SET attempts = attempts + 1, next_attempt_at = now() + make_interval(mins => 10 * (attempts + 1))
      WHERE id IN (SELECT id FROM outpass_report_deliveries WHERE status = 'pending' AND next_attempt_at <= now() ORDER BY id LIMIT $1 FOR UPDATE SKIP LOCKED) RETURNING *`,
    [limit],
  );
  const result = { sent: 0, skipped: 0, failed: 0 };
  for (const row of rows) {
    let status = 'sent';
    let error = null;
    try {
      const viewer = await recipientViewer(row.recipient_email);
      if (!viewer || !REPORTS[row.report_type]?.roles.includes(viewer.role)) {
        status = 'skipped';
        error = 'The recipient may no longer receive this report';
      } else {
        const report = await buildReport(viewer, row.report_type, { ...row.filters, from: row.period_start, to: row.period_end });
        const file = await renderReport(report, row.format);
        const lines = report.summary.filter((s) => s.value !== null).map((s) => `${s.label}: ${s.value}`);
        const outcome = await sendEmail({
          to: row.recipient_email,
          subject: `${report.title}: ${report.period}`,
          text: `${report.title}\nPeriod: ${report.period}\nScope: ${report.scope}\n\n${lines.join('\n')}\n\nThe full report is attached.\n\nDSU GatePass, Dhanalakshmi Srinivasan University`,
          attachments: [{ filename: file.fileName, content: file.buffer, contentType: file.contentType }],
        });
        if (outcome.skipped) status = 'skipped';
      }
    } catch (err) {
      error = String(err.message).slice(0, 1000);
      status = row.attempts >= MAX_ATTEMPTS ? 'failed' : 'pending';
      logger.warn(`Outpass report delivery ${row.id} failed (attempt ${row.attempts}/${MAX_ATTEMPTS}): ${error}`);
    }
    await pool.query(`UPDATE outpass_report_deliveries SET status = $2, last_error = $3, sent_at = CASE WHEN $2 = 'sent' THEN now() END WHERE id = $1`, [row.id, status, error]);
    result[status === 'pending' ? 'failed' : status] += 1;
  }
  return result;
}

/** Administrator: try a failed delivery again. */
export async function retryDelivery(actor, id) {
  const { rowCount } = await pool.query("UPDATE outpass_report_deliveries SET status = 'pending', attempts = 0, next_attempt_at = now(), last_error = NULL WHERE id = $1 AND status = 'failed'", [id]);
  if (!rowCount) throw ApiError.conflict('Only failed deliveries can be retried.', 'INVALID_TRANSITION');
  await audit(pool, actor, 'report.delivery_retried', { deliveryId: id });
}


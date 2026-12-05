import PDFDocument from 'pdfkit';
import { toCsv } from '../../utils/csv.js';
import { formatInstitutionDate, formatInstitutionDateTime } from '../../utils/time.js';

const STATUS_LABELS = {
  submitted: 'Submitted',
  reviewed: 'Under Review',
  assigned: 'Assigned',
  accepted: 'Accepted',
  in_progress: 'In Progress',
  completed: 'Work Completed',
  admin_review: 'Pending Verification',
  resolved: 'Resolved',
  verified: 'Verified',
  closed: 'Closed',
  reopened: 'Reopened',
  rejected: 'Rejected',
  cancelled: 'Cancelled',
};

const fmt = (value, suffix = '') => (value === null || value === undefined ? '—' : `${value}${suffix}`);
export const periodLabel = (period) => `${formatInstitutionDate(period.start)} – ${formatInstitutionDate(period.end)}`;
export const reportFileName = (report, ext) => `hostel-complaints-report-${report.period.start}-to-${report.period.end}.${ext}`;

const SUMMARY_ROWS = [
  ['New complaints (unique tokens)', 'newComplaints'],
  ['Carried over from earlier periods', 'carriedOver'],
  ['Complaints resolved', 'resolved'],
  ['Confirmed by students (verified)', 'verified'],
  ['Complaints closed', 'closed'],
  ['Rejected / cancelled', 'rejectedCancelled'],
  ['Reopen events', 'reopenEvents'],
  ['Complaints reopened', 'reopenedComplaints'],
  ['Escalated', 'escalated'],
  ['Pending at period end', 'pendingAtEnd'],
  ['Assigned at period end', 'assignedAtEnd'],
  ['In progress at period end', 'inProgressAtEnd'],
  ['Awaiting verification at period end', 'awaitingVerificationAtEnd'],
  ['Overdue at period end', 'overdueAtEnd'],
  ['Resolution rate (%)', 'resolutionRate'],
  ['Average resolution time (hours)', 'avgResolutionHours'],
  ['Feedback received', 'feedbackCount'],
  ['Average rating (1–5)', 'avgRating'],
  ['Students at / over complaint limit', 'studentsOverLimit'],
];

/** Flat, multi-section CSV (one header row per section) that opens cleanly in Excel / Sheets. */
export function reportToCsv(report) {
  const rows = [];
  const section = (title, headers, data) => {
    rows.push([]);
    rows.push([title]);
    rows.push(headers);
    if (!data.length) rows.push(['No data for this period']);
    rows.push(...data);
  };
  rows.push(['Reporting period', periodLabel(report.period), `Timezone: ${report.period.timezone}`]);
  rows.push(['Generated at', formatInstitutionDateTime(report.generatedAt)]);
  section('Summary', ['Metric', 'Value', 'Previous period', 'Change'], SUMMARY_ROWS.map(([label, key]) => {
    const cmp = report.comparison?.metrics?.[key];
    return [label, report.summary[key], cmp?.previous ?? '', cmp?.change ?? ''];
  }));
  section('Status at period end', ['Status', 'Complaints'], Object.entries(report.statusAtEnd).map(([status, total]) => [STATUS_LABELS[status] ?? status, total]));
  const groupHeaders = ['Name', 'New complaints', 'Resolved', 'Reopened', 'Avg resolution (h)'];
  const group = (items) => items.map((row) => [row.name, row.total, row.resolved, row.reopened, row.avg_resolution_hours ?? '']);
  section('Hostel-wise', groupHeaders, group(report.byHostel));
  section('Block-wise', groupHeaders, group(report.byBlock));
  section('Category-wise', groupHeaders, group(report.byCategory));
  section('Department-wise', groupHeaders, group(report.byDepartment));
  section('Staff performance', ['Staff', 'Staff ID', 'Department', 'Assigned', 'Completed', 'Avg completion (h)', 'Avg rating', 'Rework'],
    report.staff.map((s) => [s.name, s.staffCode, s.department, s.assigned, s.completed, s.avgCompletionHours ?? '', s.avgRating ?? '', s.rework]));
  section('Supervisor performance', ['Supervisor', 'Work verified', 'Rework requested', 'Assignments made', 'Closed'],
    report.supervisors.map((s) => [s.name, s.verifiedWork, s.reworkRequested, s.assignmentsMade, s.closed]));
  section('Food complaints by regional classification', ['Classification', 'Complaints', 'Resolved'], report.food.map((r) => [r.name, r.total, r.resolved]));
  section('Laundry complaints', ['Issue', 'Complaints', 'Resolved'], report.laundry.map((r) => [r.name, r.total, r.resolved]));
  section('Students at or over the complaint limit', ['Student', 'Register number', 'Hostel', 'Complaints', 'Limit', 'Status'],
    report.complaintLimits.students.map((s) => [s.name, s.registerNumber, s.hostel, s.count, s.limit, s.status]));
  section('Student feedback', ['Rating', 'Responses'], [5, 4, 3, 2, 1].map((r) => [`${r} star`, report.feedback.ratings[r] ?? 0]));
  section('Six-month trend', ['Month', 'Submitted', 'Resolved', 'Reopened', 'Avg resolution (h)'],
    report.trend.map((t) => [t.month, t.submitted, t.resolved, t.reopened, t.avg_resolution_hours ?? '']));
  return toCsv([`Hostel Help Desk — Complaint Report`], rows);
}

/** A4 PDF: summary, comparison, breakdown tables and simple bar charts. */
export function reportToPdf(report, { title = 'Hostel Help Desk — Monthly Complaint Report' } = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: title, Author: 'Hostel Help Desk' } });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const width = doc.page.width - 80;
    const ensure = (height) => {
      if (doc.y + height > doc.page.height - 50) doc.addPage();
    };
    const heading = (text) => {
      ensure(40);
      doc.moveDown(0.8).fillColor('#1e1b4b').font('Helvetica-Bold').fontSize(13).text(text, 40);
      doc.moveTo(40, doc.y + 2).lineTo(40 + width, doc.y + 2).strokeColor('#c7d2fe').lineWidth(1).stroke();
      doc.moveDown(0.4).font('Helvetica').fontSize(9.5).fillColor('#0f172a');
    };
    const table = (headers, rows, widths) => {
      const colX = [];
      let x = 40;
      for (const w of widths) {
        colX.push(x);
        x += w * width;
      }
      const drawRow = (cells, bold = false) => {
        ensure(16);
        const y = doc.y;
        doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(bold ? '#334155' : '#0f172a');
        cells.forEach((cell, i) => doc.text(String(cell ?? '—'), colX[i] + 2, y, { width: widths[i] * width - 4, ellipsis: true, lineBreak: false }));
        doc.y = y + 14;
      };
      drawRow(headers, true);
      if (!rows.length) drawRow(['No data for this period']);
      rows.forEach((row) => drawRow(row));
      doc.x = 40;
    };
    const bars = (items, valueKey = 'total', labelKey = 'name', colour = '#6366f1') => {
      const top = items.slice(0, 8);
      if (!top.length) return;
      const max = Math.max(1, ...top.map((item) => Number(item[valueKey]) || 0));
      for (const item of top) {
        ensure(16);
        const y = doc.y;
        doc.font('Helvetica').fontSize(8.5).fillColor('#334155').text(String(item[labelKey]).slice(0, 34), 40, y, { width: 150, lineBreak: false });
        const barWidth = ((Number(item[valueKey]) || 0) / max) * (width - 200);
        doc.rect(195, y + 1, Math.max(barWidth, 1), 9).fill(colour);
        doc.fillColor('#0f172a').text(String(item[valueKey]), 200 + barWidth, y, { lineBreak: false });
        doc.y = y + 14;
      }
      doc.x = 40;
    };

    // Header
    doc.rect(0, 0, doc.page.width, 78).fill('#312e81');
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(17).text(title, 40, 22, { width });
    doc.font('Helvetica').fontSize(10).fillColor('#e0e7ff')
      .text(`Reporting period: ${periodLabel(report.period)} (${report.period.timezone})   ·   Generated ${formatInstitutionDateTime(report.generatedAt)}`, 40, 48, { width });
    doc.y = 96;
    doc.fillColor('#0f172a');

    const s = report.summary;
    heading('Summary');
    const tiles = [
      ['New complaints', s.newComplaints],
      ['Resolved', s.resolved],
      ['Closed', s.closed],
      ['Reopen events', s.reopenEvents],
      ['Open at end', s.openAtEnd],
      ['Overdue at end', s.overdueAtEnd],
      ['Resolution rate', fmt(s.resolutionRate, '%')],
      ['Avg resolution', fmt(s.avgResolutionHours, ' h')],
    ];
    const tileW = width / 4;
    const tilesTop = doc.y;
    tiles.forEach(([label, value], i) => {
      const x = 40 + (i % 4) * tileW;
      const y = tilesTop + Math.floor(i / 4) * 46;
      doc.roundedRect(x + 2, y, tileW - 6, 40, 6).fill('#eef2ff');
      doc.fillColor('#475569').font('Helvetica').fontSize(8.5).text(label, x + 10, y + 7, { width: tileW - 20 });
      doc.fillColor('#1e1b4b').font('Helvetica-Bold').fontSize(14).text(String(value ?? '—'), x + 10, y + 20, { width: tileW - 20 });
    });
    doc.y = tilesTop + 2 * 46 + 4;
    doc.x = 40;

    if (report.comparison) {
      heading(`Compared with ${periodLabel(report.comparison.previousPeriod)}`);
      const labels = {
        newComplaints: 'New complaints',
        resolved: 'Resolved',
        closed: 'Closed',
        reopenEvents: 'Reopen events',
        openAtEnd: 'Open at end',
        overdueAtEnd: 'Overdue at end',
        resolutionRate: 'Resolution rate (%)',
        avgResolutionHours: 'Avg resolution (h)',
        avgRating: 'Avg rating',
      };
      table(
        ['Metric', 'This period', 'Previous', 'Change'],
        Object.entries(report.comparison.metrics).map(([key, m]) => [
          labels[key] ?? key,
          fmt(m.current),
          fmt(m.previous),
          m.change === null ? '—' : `${m.change > 0 ? '+' : ''}${m.change}${m.percent !== null ? ` (${m.percent > 0 ? '+' : ''}${m.percent}%)` : ''}`,
        ]),
        [0.4, 0.2, 0.2, 0.2],
      );
    }

    heading('Full summary');
    table(['Metric', 'Value'], SUMMARY_ROWS.map(([label, key]) => [label, fmt(s[key])]), [0.7, 0.3]);

    heading('Status at period end');
    table(['Status', 'Complaints'], Object.entries(report.statusAtEnd).map(([k, v]) => [STATUS_LABELS[k] ?? k, v]), [0.7, 0.3]);

    const groupTable = (title, items) => {
      heading(title);
      bars(items);
      doc.moveDown(0.3);
      table(['Name', 'New', 'Resolved', 'Reopened', 'Avg res. (h)'], items.map((r) => [r.name, r.total, r.resolved, r.reopened, fmt(r.avg_resolution_hours)]), [0.44, 0.14, 0.14, 0.14, 0.14]);
    };
    groupTable('Hostel-wise complaints', report.byHostel);
    groupTable('Block-wise complaints', report.byBlock);
    groupTable('Category-wise complaints', report.byCategory);
    groupTable('Department-wise complaints', report.byDepartment);

    heading('Staff performance');
    bars(report.staff, 'completed', 'name', '#0ea5e9');
    doc.moveDown(0.3);
    table(['Staff', 'Department', 'Assigned', 'Completed', 'Avg (h)', 'Rating', 'Rework'],
      report.staff.map((r) => [r.name, r.department, r.assigned, r.completed, fmt(r.avgCompletionHours), fmt(r.avgRating), r.rework]),
      [0.26, 0.22, 0.1, 0.11, 0.1, 0.1, 0.11]);

    heading('Supervisor performance');
    table(['Supervisor', 'Verified', 'Rework', 'Assigned', 'Closed'],
      report.supervisors.map((r) => [r.name, r.verifiedWork, r.reworkRequested, r.assignmentsMade, r.closed]), [0.4, 0.15, 0.15, 0.15, 0.15]);

    heading('Food complaints by regional classification');
    bars(report.food, 'total', 'name', '#f59e0b');
    doc.moveDown(0.3);
    table(['Classification', 'Complaints', 'Resolved'], report.food.map((r) => [r.name, r.total, r.resolved]), [0.6, 0.2, 0.2]);

    heading('Laundry complaints');
    table(['Issue', 'Complaints', 'Resolved'], report.laundry.map((r) => [r.name, r.total, r.resolved]), [0.6, 0.2, 0.2]);

    heading('Students at or over the complaint limit');
    doc.font('Helvetica').fontSize(8.5).fillColor('#64748b').text('Monitoring only — no student is blocked automatically.', 40);
    doc.moveDown(0.3).fillColor('#0f172a');
    table(['Student', 'Register no.', 'Hostel', 'Count', 'Limit', 'Status'],
      report.complaintLimits.students.map((r) => [r.name, r.registerNumber, r.hostel, r.count, r.limit, r.status.replace('_', ' ')]),
      [0.3, 0.2, 0.12, 0.12, 0.12, 0.14]);

    heading('Student satisfaction');
    table(['Rating', 'Responses'], [5, 4, 3, 2, 1].map((r) => [`${r} star`, report.feedback.ratings[r] ?? 0]), [0.7, 0.3]);
    doc.font('Helvetica').fontSize(9).text(`Average rating: ${fmt(report.feedback.avgRating)} from ${report.feedback.count} response(s).`, 40);

    heading('Six-month trend');
    table(['Month', 'Submitted', 'Resolved', 'Reopened', 'Avg resolution (h)'],
      report.trend.map((t) => [t.month, t.submitted, t.resolved, t.reopened, fmt(t.avg_resolution_hours)]), [0.24, 0.19, 0.19, 0.19, 0.19]);

    doc.moveDown(1).font('Helvetica').fontSize(8).fillColor('#94a3b8')
      .text('New complaints count unique tokens created in the period; reopen events are counted separately and never inflate new complaint totals. Status at period end is reconstructed from the complaint history.', 40, doc.y, { width });
    doc.end();
  });
}

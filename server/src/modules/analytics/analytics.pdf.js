import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { PRIORITY_LABELS, STATUS_LABELS } from '../../constants/complaints.js';
import { formatInstitutionDate, formatInstitutionDateTime } from '../../utils/time.js';

/**
 * Professional A4 PDF for every Reports & Analytics report type, rendered on
 * the server (no browser needed). Charts are drawn as vector graphics, so they
 * stay sharp at any zoom and in print. Pages are buffered so the header,
 * footer and "Page X of Y" are stamped after the content is laid out.
 */

// Validated categorical order (dataviz reference palette) + fixed status colours.
export const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'];
const STATUS = { good: '#0aac23', warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d' };
const INK = '#191919';
const MUTED = '#666666';
const GRID = '#e7e7e7';
const AXIS = '#c2c2c2';
const BRAND = '#3538cd';
const M = 50; // page margin
const W = 595.28 - M * 2; // content width on A4

const LOGO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../client/public/dsu-logo.png');

export const TYPE_TITLES = {
  dashboard: 'Analytics Dashboard Report',
  complaints: 'Complaint Report',
  hostels: 'Hostel Performance Report',
  maintenance: 'Maintenance Report',
  staff: 'Staff Performance Report',
  feedback: 'Student Feedback Report',
  students: 'Student Summary Report',
  management: 'Complete Management Report',
};

const n = (v, suffix = '') => (v === null || v === undefined ? '—' : `${v}${suffix}`);
const hours = (v) => (v === null || v === undefined ? '—' : v >= 48 ? `${Math.round((v / 24) * 10) / 10} d` : `${v} h`);
const statusLabel = (s) => STATUS_LABELS[s] ?? s;
export const periodText = (p) => (p.start === p.end ? formatInstitutionDate(p.start) : `${formatInstitutionDate(p.start)} – ${formatInstitutionDate(p.end)}`);

// ─── Layout primitives ──────────────────────────────────────────────────────

function ensure(doc, height) {
  if (doc.y + height > doc.page.height - M - 20) doc.addPage();
}

function heading(doc, text, sub) {
  ensure(doc, 60);
  doc.moveDown(0.4).font('Helvetica-Bold').fontSize(15).fillColor(INK).text(text, M, doc.y, { width: W });
  if (sub) doc.font('Helvetica').fontSize(9).fillColor(MUTED).text(sub, { width: W });
  doc.moveTo(M, doc.y + 4).lineTo(M + W, doc.y + 4).lineWidth(1).strokeColor(BRAND).stroke();
  doc.y += 12;
}

function subheading(doc, text) {
  ensure(doc, 40);
  doc.moveDown(0.3).font('Helvetica-Bold').fontSize(11).fillColor(INK).text(text, M, doc.y, { width: W });
  doc.y += 4;
}

function paragraph(doc, text) {
  doc.font('Helvetica').fontSize(9.5).fillColor(INK).text(text, M, doc.y, { width: W, lineGap: 2 });
  doc.y += 4;
}

function bullets(doc, items) {
  for (const item of items) {
    ensure(doc, 20);
    doc.font('Helvetica').fontSize(9.5).fillColor(INK).text(`•  ${item}`, M + 6, doc.y, { width: W - 6, lineGap: 2 });
    doc.y += 2;
  }
}

/**
 * Table with a header row repeated on every page, zebra rows and clipped cells
 * (text is truncated with an ellipsis, never overflowing into its neighbour).
 * columns: [{ label, width (fraction), align, get(row) }]
 */
function table(doc, columns, rows, { empty = 'No records for this period.', fontSize = 8 } = {}) {
  const widths = columns.map((c) => c.width * W);
  const rowH = fontSize + 9;
  const drawHeader = () => {
    const y = doc.y;
    doc.rect(M, y, W, rowH + 2).fill('#eef0fb');
    let x = M;
    doc.font('Helvetica-Bold').fontSize(fontSize - 0.5).fillColor(INK);
    columns.forEach((c, i) => {
      doc.text(c.label, x + 3, y + 5, { width: widths[i] - 6, align: c.align ?? 'left', lineBreak: false, ellipsis: true, height: rowH });
      x += widths[i];
    });
    doc.y = y + rowH + 2;
  };
  ensure(doc, rowH * 3);
  drawHeader();
  if (!rows.length) {
    doc.font('Helvetica-Oblique').fontSize(fontSize).fillColor(MUTED).text(empty, M + 4, doc.y + 4, { width: W - 8 });
    doc.y += 6;
    return;
  }
  rows.forEach((row, index) => {
    if (doc.y + rowH > doc.page.height - M - 20) {
      doc.addPage();
      drawHeader();
    }
    const y = doc.y;
    if (index % 2) doc.rect(M, y, W, rowH).fill('#f7f7f9');
    let x = M;
    doc.font('Helvetica').fontSize(fontSize).fillColor(INK);
    columns.forEach((c, i) => {
      const value = c.get(row);
      doc.text(value === null || value === undefined || value === '' ? '—' : String(value), x + 4, y + 4.5, {
        width: widths[i] - 8, align: c.align ?? 'left', lineBreak: false, ellipsis: true, height: rowH,
      });
      x += widths[i];
    });
    doc.y = y + rowH;
  });
  doc.moveTo(M, doc.y).lineTo(M + W, doc.y).lineWidth(0.5).strokeColor(AXIS).stroke();
  doc.y += 8;
}

// ─── Charts (vector) ────────────────────────────────────────────────────────

function chartFrame(doc, title, height) {
  ensure(doc, height + 30);
  doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text(title, M, doc.y, { width: W });
  const top = doc.y + 4;
  doc.__chartEnd = top + height + 8;
  return top;
}

/** Wrap a chart so the cursor always ends below its frame (pdfkit text calls move doc.y). */
const chart = (draw) => (doc, ...args) => {
  draw(doc, ...args);
  if (doc.__chartEnd) doc.y = doc.__chartEnd;
  doc.__chartEnd = null;
};

function legend(doc, items, x, y) {
  let cx = x;
  doc.font('Helvetica').fontSize(7.5);
  for (const item of items) {
    doc.rect(cx, y + 1, 8, 8).fill(item.color);
    doc.fillColor(MUTED).text(item.label, cx + 11, y + 1.5, { lineBreak: false });
    cx += 18 + doc.widthOfString(item.label);
  }
}

/** Horizontal bars with direct value labels. items: [{ label, value }] */
const hbars = chart(function hbarsDraw(doc, title, items, { color = SERIES[0], max: maxRows = 10 } = {}) {
  const rows = items.slice(0, maxRows);
  const barH = 12;
  const height = Math.max(rows.length, 1) * (barH + 6);
  const top = chartFrame(doc, title, height);
  if (!rows.length || rows.every((r) => !r.value)) return emptyChart(doc, top, height);
  const labelW = 130;
  const plotW = W - labelW - 40;
  const max = Math.max(...rows.map((r) => r.value), 1);
  rows.forEach((r, i) => {
    const y = top + i * (barH + 6);
    doc.font('Helvetica').fontSize(8).fillColor(INK).text(r.label, M, y + 2, { width: labelW - 6, lineBreak: false, ellipsis: true, height: barH });
    const w = Math.max((r.value / max) * plotW, r.value ? 2 : 0);
    if (w) doc.roundedRect(M + labelW, y, w, barH, 2).fill(r.color ?? color);
    doc.font('Helvetica').fontSize(8).fillColor(INK).text(String(r.value), M + labelW + w + 4, y + 2, { lineBreak: false });
  });
});

/** Grouped vertical bars, e.g. hostel total vs resolved. series: [{ key, label }] */
const groupedBars = chart(function groupedBarsDraw(doc, title, rows, series, { height = 150 } = {}) {
  const top = chartFrame(doc, title, height + 26);
  legend(doc, series.map((s, i) => ({ label: s.label, color: SERIES[i] })), M, top);
  const data = rows.slice(0, 8);
  const plotTop = top + 16;
  const plotH = height - 18;
  if (!data.length) return emptyChart(doc, plotTop, height);
  const max = Math.max(...data.flatMap((r) => series.map((s) => r[s.key] ?? 0)), 1);
  axis(doc, plotTop, plotH, max);
  const groupW = (W - 30) / data.length;
  const barW = Math.min(18, (groupW - 10) / series.length - 2);
  data.forEach((row, gi) => {
    const gx = M + 30 + gi * groupW + (groupW - series.length * (barW + 2)) / 2;
    series.forEach((s, si) => {
      const v = row[s.key] ?? 0;
      const h = (v / max) * plotH;
      const x = gx + si * (barW + 2);
      if (h) doc.rect(x, plotTop + plotH - h, barW, h).fill(SERIES[si]);
      doc.font('Helvetica').fontSize(6.5).fillColor(INK).text(String(v), x - 4, plotTop + plotH - h - 9, { width: barW + 8, align: 'center', lineBreak: false });
    });
    doc.font('Helvetica').fontSize(7).fillColor(MUTED)
      .text(row.name, M + 30 + gi * groupW, plotTop + plotH + 4, { width: groupW, align: 'center', lineBreak: false, ellipsis: true, height: 10 });
  });
});

function axis(doc, top, height, max) {
  doc.font('Helvetica').fontSize(6.5).fillColor(MUTED);
  for (let i = 0; i <= 4; i += 1) {
    const y = top + height - (height * i) / 4;
    doc.moveTo(M + 30, y).lineTo(M + W, y).lineWidth(0.5).strokeColor(i ? GRID : AXIS).stroke();
    doc.fillColor(MUTED).text(String(Math.round((max * i) / 4)), M, y - 3, { width: 26, align: 'right', lineBreak: false });
  }
}

/** Line chart (one shared y-axis). series: [{ key, label }] */
const lineChart = chart(function lineChartDraw(doc, title, points, series, { height = 150, labelKey = 'bucket', format = (v) => v } = {}) {
  const top = chartFrame(doc, title, height + 26);
  legend(doc, series.map((s, i) => ({ label: s.label, color: SERIES[i === 1 ? 5 : i] })), M, top);
  const plotTop = top + 16;
  const plotH = height - 18;
  if (!points.length || points.every((p) => series.every((s) => !p[s.key]))) return emptyChart(doc, plotTop, height);
  const max = Math.max(...points.flatMap((p) => series.map((s) => p[s.key] ?? 0)), 1);
  axis(doc, plotTop, plotH, max);
  const step = points.length > 1 ? (W - 40) / (points.length - 1) : 0;
  series.forEach((s, si) => {
    const color = SERIES[si === 1 ? 5 : si];
    let started = false;
    points.forEach((p, i) => {
      const v = p[s.key];
      if (v === null || v === undefined) { started = false; return; }
      const x = M + 35 + i * step;
      const y = plotTop + plotH - (v / max) * plotH;
      if (started) doc.lineTo(x, y); else doc.moveTo(x, y);
      started = true;
    });
    doc.lineWidth(1.6).strokeColor(color).stroke();
  });
  const every = Math.ceil(points.length / 8);
  doc.font('Helvetica').fontSize(6.5).fillColor(MUTED);
  points.forEach((p, i) => {
    if (i % every) return;
    doc.text(format(p[labelKey]), M + 35 + i * step - 25, plotTop + plotH + 4, { width: 50, align: 'center', lineBreak: false });
  });
});

/** Donut with a legend that carries value and share (identity never by colour alone). */
const donut = chart(function donutDraw(doc, title, items) {
  const height = Math.max(120, items.length * 13 + 10);
  const top = chartFrame(doc, title, height);
  const total = items.reduce((s, i) => s + i.value, 0);
  if (!total) return emptyChart(doc, top, height);
  const cx = M + 65;
  const cy = top + 60;
  const r = 55;
  let angle = -Math.PI / 2;
  items.forEach((item, i) => {
    if (!item.value) return;
    const sweep = (item.value / total) * Math.PI * 2;
    const color = item.color ?? SERIES[i % SERIES.length];
    if (sweep >= Math.PI * 2 - 1e-6) {
      doc.circle(cx, cy, r).fill(color);
    } else {
      const x1 = cx + r * Math.cos(angle);
      const y1 = cy + r * Math.sin(angle);
      const x2 = cx + r * Math.cos(angle + sweep);
      const y2 = cy + r * Math.sin(angle + sweep);
      doc.path(`M ${cx} ${cy} L ${x1} ${y1} A ${r} ${r} 0 ${sweep > Math.PI ? 1 : 0} 1 ${x2} ${y2} Z`).fill(color);
      doc.moveTo(cx, cy).lineTo(x1, y1).lineWidth(1.5).strokeColor('#ffffff').stroke();
    }
    angle += sweep;
  });
  doc.circle(cx, cy, r * 0.58).fill('#ffffff');
  doc.font('Helvetica-Bold').fontSize(13).fillColor(INK).text(String(total), cx - 30, cy - 9, { width: 60, align: 'center' });
  doc.font('Helvetica').fontSize(7).fillColor(MUTED).text('total', cx - 30, cy + 5, { width: 60, align: 'center' });
  items.forEach((item, i) => {
    const y = top + 4 + i * 13;
    doc.rect(M + 150, y, 8, 8).fill(item.color ?? SERIES[i % SERIES.length]);
    doc.font('Helvetica').fontSize(8).fillColor(INK)
      .text(`${item.label}: ${item.value} (${Math.round((item.value / total) * 100)}%)`, M + 163, y, { width: W - 170, lineBreak: false });
  });
});

function emptyChart(doc, top, height) {
  doc.rect(M, top, W, height).lineWidth(0.5).strokeColor(GRID).stroke();
  doc.font('Helvetica-Oblique').fontSize(9).fillColor(MUTED).text('No data for the selected period.', M, top + height / 2 - 5, { width: W, align: 'center' });
}

/** Two-column KPI grid with previous-period comparison. */
function kpiGrid(doc, kpis) {
  const colW = W / 2;
  const boxH = 34;
  kpis.forEach((k, i) => {
    if (i % 2 === 0) {
      ensure(doc, boxH + 4);
      doc.__rowY = doc.y;
    }
    const x = M + (i % 2) * colW;
    const y = doc.__rowY;
    doc.roundedRect(x + 2, y, colW - 4, boxH - 4, 4).lineWidth(0.6).strokeColor(GRID).stroke();
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED).text(k.label, x + 10, y + 5, { width: colW - 20, lineBreak: false });
    doc.font('Helvetica-Bold').fontSize(13).fillColor(INK).text(n(k.value, k.unit), x + 10, y + 16, { lineBreak: false });
    let compare = 'No comparison available';
    if (k.previous !== null && k.previous !== undefined) {
      compare = `Previous: ${n(k.previous, k.unit)}${k.change === null ? ' · change n/a' : ` · ${k.change > 0 ? '+' : ''}${k.change}%`}`;
    }
    doc.font('Helvetica').fontSize(7).fillColor(MUTED).text(compare, x + 100, y + 19, { width: colW - 110, align: 'right', lineBreak: false });
    if (i % 2 === 1 || i === kpis.length - 1) doc.y = y + boxH;
  });
  doc.y += 6;
}

// Also used by the outpass reports.
export { hbars, heading, table };

// ─── Sections ───────────────────────────────────────────────────────────────

function cover(doc, meta) {
  doc.rect(0, 0, doc.page.width, 8).fill(BRAND);
  let y = 120;
  if (fs.existsSync(LOGO)) {
    doc.image(LOGO, (doc.page.width - 90) / 2, y, { width: 90 });
    y += 110;
  }
  doc.font('Helvetica-Bold').fontSize(20).fillColor(INK).text('Dhanalakshmi Srinivasan University', M, y, { width: W, align: 'center' });
  doc.font('Helvetica').fontSize(12).fillColor(MUTED).text('Hostel Help Desk & Maintenance Management System', M, doc.y + 6, { width: W, align: 'center' });
  doc.moveTo(M + 120, doc.y + 24).lineTo(M + W - 120, doc.y + 24).lineWidth(1).strokeColor(BRAND).stroke();
  doc.font('Helvetica-Bold').fontSize(22).fillColor(BRAND).text(meta.title, M, doc.y + 44, { width: W, align: 'center' });
  const rows = [
    ['Reporting period', `${periodText(meta.period)} (${meta.timezone})`],
    ['Generated', formatInstitutionDateTime(meta.generatedAt)],
    ['Generated by', meta.generatedBy],
    ['Scope / filters', meta.filterText],
  ];
  let ry = doc.y + 40;
  for (const [label, value] of rows) {
    doc.font('Helvetica-Bold').fontSize(10).fillColor(MUTED).text(label, M + 60, ry, { width: 130 });
    doc.font('Helvetica').fontSize(10).fillColor(INK).text(value, M + 190, ry, { width: W - 250 });
    ry = Math.max(doc.y, ry + 14) + 6;
  }
  doc.font('Helvetica-Oblique').fontSize(8.5).fillColor(MUTED).text(
    'CONFIDENTIAL — This report contains operational and personal data of Dhanalakshmi Srinivasan University hostels. ' +
      'It is intended only for authorised university staff. Do not forward or publish without permission.',
    M + 30, doc.page.height - 140, { width: W - 60, align: 'center' },
  );
}

function executiveSummary(doc, data) {
  doc.addPage();
  heading(doc, 'Executive Summary', `Complaints raised ${periodText(data.period)} · compared with ${periodText(data.previousPeriod)}`);
  const s = data.summary;
  table(doc, [
    { label: 'Metric', width: 0.6, get: (r) => r[0] },
    { label: 'Value', width: 0.4, align: 'right', get: (r) => r[1] },
  ], [
    ['Total complaints', s.total],
    ['Pending (open, all stages)', s.open],
    ['Resolved', s.resolved],
    ['Critical (emergency priority)', s.critical],
    ['Overdue (open past SLA)', s.overdue],
    ['Resolution rate', n(s.resolution_rate, '%')],
    ['Average resolution time', hours(s.avg_resolution_hours)],
  ]);
  subheading(doc, 'Key indicators');
  kpiGrid(doc, data.kpis);
  subheading(doc, 'Key operational findings');
  bullets(doc, findings(data));
}

/** Data-driven findings: every sentence is derived from the numbers in the report. */
export function findings(data) {
  const s = data.summary;
  const out = [];
  if (!s.total) return ['No complaints were raised in this period for the selected scope.'];
  const k = Object.fromEntries(data.kpis.map((x) => [x.key, x]));
  out.push(`${s.total} complaints were raised${k.total.change === null ? '' : `, ${k.total.change >= 0 ? 'up' : 'down'} ${Math.abs(k.total.change)}% on the previous period`}.`);
  if (s.resolution_rate !== null) out.push(`${s.resolution_rate}% of eligible complaints have been resolved (${s.resolved} of ${s.total - s.rejected_cancelled}).`);
  if (s.overdue) out.push(`${s.overdue} complaint(s) are open past their SLA due time and need follow-up.`);
  if (s.critical) out.push(`${s.critical} emergency-priority complaint(s) were raised.`);
  const topCat = data.categories?.[0];
  if (topCat) out.push(`The most reported category was ${topCat.name} (${topCat.total} complaints, ${Math.round((topCat.total / s.total) * 100)}% of the total).`);
  const topHostel = data.hostels?.[0];
  if (topHostel && data.hostels.length > 1) out.push(`${topHostel.name} reported the most complaints (${topHostel.total}).`);
  if (s.sla_compliance !== null) out.push(`SLA compliance for resolved complaints was ${s.sla_compliance}%.`);
  if (s.satisfaction !== null) out.push(`Average student satisfaction was ${s.satisfaction}/5 from ${s.ratings} rating(s).`);
  return out;
}

function recommendations(data) {
  const s = data.summary;
  const out = [];
  if (s.overdue) out.push(`Review the ${s.overdue} overdue complaint(s) with the responsible supervisors and re-assign where staff are overloaded.`);
  if (s.resolution_rate !== null && s.resolution_rate < 70) out.push('Resolution rate is below 70%: check assignment delays and verification backlogs.');
  if (s.avg_response_hours !== null && s.avg_response_hours > 24) out.push(`First response averages ${hours(s.avg_response_hours)}: consider faster triage of new complaints.`);
  if (s.reopened) out.push(`${s.reopened} complaint(s) were reopened: spot-check completion quality for those categories.`);
  const recurring = data.maintenance?.recurring ?? [];
  if (recurring.length) out.push(`Recurring issues at ${recurring.length} location(s) (e.g. ${recurring[0].category} at ${recurring[0].location}): plan preventive maintenance.`);
  const busiest = [...(data.staffReport?.items ?? [])].sort((a, b) => b.workload - a.workload)[0];
  if (busiest?.workload >= 5) out.push(`${busiest.name} currently holds ${busiest.workload} open assignments: balance the workload.`);
  if (s.satisfaction !== null && s.satisfaction < 3.5) out.push('Satisfaction is below 3.5/5: follow up on negative feedback.');
  return out.length ? out : ['No issues crossed the attention thresholds in this period.'];
}

function chartsSection(doc, data) {
  doc.addPage();
  heading(doc, 'Graphical Analytics', 'Complaints raised in the period (current status), unless stated otherwise');
  const fmt = (b) => (data.trend.granularity === 'month' ? b.slice(0, 7) : b.slice(5));
  lineChart(doc, `Complaint trend (per ${data.trend.granularity}) — raised vs resolved in the period`, data.trend.points,
    [{ key: 'submitted', label: 'Raised' }, { key: 'resolved', label: 'Resolved' }], { format: fmt });
  donut(doc, 'Status distribution', data.status.map((r) => ({ label: statusLabel(r.key), value: r.value })));
  const priorityColor = { emergency: STATUS.critical, high: STATUS.serious, medium: STATUS.warning, low: SERIES[0] };
  hbars(doc, 'Priority distribution', data.priority.map((r) => ({ label: PRIORITY_LABELS[r.key], value: r.value, color: priorityColor[r.key] })));
  hbars(doc, 'Category-wise complaints', data.categories.map((r) => ({ label: r.name, value: r.total })));
}

function hostelSection(doc, data) {
  const rows = data.hostelReport.items;
  doc.addPage();
  heading(doc, 'Hostel Performance', 'Complaints raised in the period, by hostel');
  groupedBars(doc, 'Hostel comparison', rows, [{ key: 'total', label: 'Raised' }, { key: 'resolved', label: 'Resolved' }, { key: 'overdue', label: 'Overdue' }]);
  table(doc, [
    { label: 'Hostel', width: 0.19, get: (r) => r.name },
    { label: 'Total', width: 0.07, align: 'right', get: (r) => r.total },
    { label: 'Open', width: 0.07, align: 'right', get: (r) => r.open },
    { label: 'Resolved', width: 0.09, align: 'right', get: (r) => r.resolved },
    { label: 'Critical', width: 0.08, align: 'right', get: (r) => r.critical },
    { label: 'Overdue', width: 0.09, align: 'right', get: (r) => r.overdue },
    { label: 'Resp.', width: 0.07, align: 'right', get: (r) => hours(r.avg_response_hours) },
    { label: 'Resol.', width: 0.07, align: 'right', get: (r) => hours(r.avg_resolution_hours) },
    { label: 'Rate', width: 0.07, align: 'right', get: (r) => n(r.resolution_rate, '%') },
    { label: 'Per 100', width: 0.08, align: 'right', get: (r) => n(r.per_100_residents) },
    { label: 'Top issue', width: 0.12, get: (r) => r.top_issue },
  ], rows);
  const flagged = rows.filter((r) => r.attention.length);
  subheading(doc, 'Hostels requiring attention');
  bullets(doc, flagged.length ? flagged.map((r) => `${r.name}: ${r.attention.join('; ')}.`) : ['No hostel crossed the attention thresholds.']);
}

function maintenanceStaffSection(doc, data, { includeStaff }) {
  const m = data.maintenance;
  doc.addPage();
  heading(doc, includeStaff ? 'Maintenance and Staff Performance' : 'Maintenance Analytics', 'Category-wise maintenance requests raised in the period');
  table(doc, [
    { label: 'Category', width: 0.24, get: (r) => r.name },
    { label: 'Requests', width: 0.1, align: 'right', get: (r) => r.total },
    { label: 'Completed', width: 0.11, align: 'right', get: (r) => r.resolved },
    { label: 'Pending', width: 0.1, align: 'right', get: (r) => r.open },
    { label: 'Urgent', width: 0.11, align: 'right', get: (r) => r.high_priority },
    { label: 'Recurring', width: 0.12, align: 'right', get: (r) => r.recurring_locations },
    { label: 'Avg time', width: 0.12, align: 'right', get: (r) => hours(r.avg_resolution_hours) },
    { label: 'Rate', width: 0.1, align: 'right', get: (r) => n(r.resolution_rate, '%') },
  ], m.categories);
  lineChart(doc, 'Monthly maintenance trend (12 months)', m.monthly, [{ key: 'submitted', label: 'Requests' }, { key: 'completed', label: 'Completed' }], { labelKey: 'month', format: (v) => v.slice(2) });
  subheading(doc, `Recurring issues (same category at least ${m.criteria.recurring.minCount} times at one ${m.criteria.recurring.level})`);
  table(doc, [
    { label: 'Location', width: 0.4, get: (r) => r.location },
    { label: 'Category', width: 0.25, get: (r) => r.category },
    { label: 'Reports', width: 0.1, align: 'right', get: (r) => r.total },
    { label: 'Open', width: 0.08, align: 'right', get: (r) => r.open },
    { label: 'Last reported', width: 0.17, get: (r) => formatInstitutionDate(r.last_reported) },
  ], m.recurring, { empty: 'No recurring issues found.' });
  subheading(doc, 'Open high-priority and overdue issues');
  table(doc, [
    { label: 'Ticket', width: 0.17, get: (r) => r.ticket_id },
    { label: 'Category', width: 0.17, get: (r) => r.category_name },
    { label: 'Location', width: 0.28, get: (r) => r.location },
    { label: 'Priority', width: 0.11, get: (r) => PRIORITY_LABELS[r.priority] },
    { label: 'Status', width: 0.15, get: (r) => statusLabel(r.status) },
    { label: 'Overdue', width: 0.12, get: (r) => (r.is_overdue ? 'Yes' : 'No') },
  ], m.highPriority, { empty: 'No open high-priority issues.' });
  if (includeStaff) staffSection(doc, data, { newPage: false });
}

function staffSection(doc, data, { newPage = true } = {}) {
  const st = data.staffReport;
  if (newPage) {
    doc.addPage();
    heading(doc, 'Staff Performance', 'Assignments made in the period');
  } else subheading(doc, 'Staff performance (assignments made in the period)');
  paragraph(doc, `Team: ${st.team.assigned} assigned · ${st.team.completed} completed · ${st.team.pending} pending · ${st.team.overdue} overdue · completion ${n(st.team.completion_rate, '%')} · current workload ${st.team.workload}.`);
  hbars(doc, 'Current workload (open assignments)', st.items.map((r) => ({ label: r.name, value: r.workload })), { color: SERIES[6] });
  table(doc, [
    { label: 'Staff', width: 0.18, get: (r) => `${r.name}` },
    { label: 'Asg.', width: 0.06, align: 'right', get: (r) => r.assigned },
    { label: 'Done', width: 0.07, align: 'right', get: (r) => r.completed },
    { label: 'Pend.', width: 0.07, align: 'right', get: (r) => r.pending },
    { label: 'Overdue', width: 0.08, align: 'right', get: (r) => r.overdue },
    { label: 'Resp.', width: 0.08, align: 'right', get: (r) => hours(r.avg_response_hours) },
    { label: 'Resol.', width: 0.08, align: 'right', get: (r) => hours(r.avg_resolution_hours) },
    { label: 'Compl.', width: 0.08, align: 'right', get: (r) => n(r.completion_rate, '%') },
    { label: 'SLA', width: 0.07, align: 'right', get: (r) => n(r.sla_compliance, '%') },
    { label: 'Reopen', width: 0.07, align: 'right', get: (r) => r.reopened },
    { label: 'Rating', width: 0.07, align: 'right', get: (r) => n(r.satisfaction) },
    { label: 'Load', width: 0.09, align: 'right', get: (r) => r.workload },
  ], st.items, { empty: 'No assignments in this period.' });
}

function feedbackSection(doc, data) {
  const f = data.feedbackReport;
  doc.addPage();
  heading(doc, 'Student Feedback', 'Feedback submitted in the period. Student identities are not shown.');
  paragraph(doc, `Average rating ${n(f.summary.avg_rating, '/5')} from ${f.summary.total} response(s) · positive (4-5 stars) ${f.summary.positive} · neutral ${f.summary.neutral} · negative (1-2 stars) ${f.summary.negative} · response rate ${n(f.summary.response_rate, '%')} of complaints resolved in the period.`);
  hbars(doc, 'Rating distribution', f.ratings.map((r) => ({ label: `${r.rating} star`, value: r.value })), { color: SERIES[3] });
  const groupCols = (label) => [
    { label, width: 0.4, get: (r) => r.name },
    { label: 'Responses', width: 0.15, align: 'right', get: (r) => r.total },
    { label: 'Avg rating', width: 0.15, align: 'right', get: (r) => n(r.avg_rating) },
    { label: 'Positive', width: 0.15, align: 'right', get: (r) => r.positive },
    { label: 'Negative', width: 0.15, align: 'right', get: (r) => r.negative },
  ];
  subheading(doc, 'Hostel-wise satisfaction');
  table(doc, groupCols('Hostel'), f.byHostel);
  subheading(doc, 'Staff-wise satisfaction');
  table(doc, groupCols('Staff'), f.byStaff);
  subheading(doc, 'Category-wise satisfaction');
  table(doc, groupCols('Category'), f.byCategory);
  subheading(doc, 'Recent comments');
  table(doc, [
    { label: 'Ticket', width: 0.16, get: (r) => r.ticket_id },
    { label: 'Hostel', width: 0.16, get: (r) => r.hostel_name },
    { label: 'Rating', width: 0.08, align: 'right', get: (r) => r.rating },
    { label: 'Comment', width: 0.6, get: (r) => r.comments },
  ], f.comments, { empty: 'No written comments.' });
}

function detailSection(doc, data) {
  const rows = data.complaints.items;
  doc.addPage();
  heading(doc, 'Detailed Complaint Records', `${data.complaints.meta.total} complaint(s) raised in the period${data.complaints.meta.total > rows.length ? ` — first ${rows.length} shown` : ''}`);
  table(doc, [
    { label: 'Ticket', width: 0.14, get: (r) => r.ticket_id },
    { label: 'Created', width: 0.1, get: (r) => formatInstitutionDate(r.created_at) },
    { label: 'Location', width: 0.17, get: (r) => `${r.hostel_name} · ${r.block_name} · ${r.room_number}` },
    { label: 'Category', width: 0.13, get: (r) => r.category_name },
    { label: 'Priority', width: 0.08, get: (r) => PRIORITY_LABELS[r.priority] },
    { label: 'Status', width: 0.13, get: (r) => statusLabel(r.status) },
    { label: 'Staff', width: 0.12, get: (r) => r.staff_name },
    { label: 'Resol.', width: 0.07, align: 'right', get: (r) => hours(r.resolution_hours) },
    { label: 'Rating', width: 0.06, align: 'right', get: (r) => r.rating },
  ], rows, { fontSize: 7 });
  const escalated = rows.filter((r) => r.escalation_level > 0 || r.escalated_at);
  subheading(doc, 'Escalated complaints');
  table(doc, [
    { label: 'Ticket', width: 0.18, get: (r) => r.ticket_id },
    { label: 'Category', width: 0.2, get: (r) => r.category_name },
    { label: 'Location', width: 0.26, get: (r) => `${r.hostel_name} · ${r.room_number}` },
    { label: 'Level', width: 0.08, align: 'right', get: (r) => r.escalation_level },
    { label: 'Status', width: 0.16, get: (r) => statusLabel(r.status) },
    { label: 'Overdue', width: 0.12, get: (r) => (r.is_overdue ? 'Yes' : 'No') },
  ], escalated, { empty: 'No escalated complaints.' });
}

/** Student summary: counts only (no names, emails or phone numbers), safe for scheduled emails. */
function studentSection(doc, data) {
  const s = data.students;
  if (!s) return;
  doc.addPage();
  heading(doc, 'Student Summary', 'Current student counts; new students and complaints are for the reporting period');
  kpiGrid(doc, s.kpis.map((k) => ({ ...k, value: k.value, unit: k.unit, change: k.change ?? null, better: k.key === 'complaints' ? 'lower' : 'higher' })));
  hbars(doc, 'Students by hostel', s.hostels.map((h) => ({ label: h.label, value: h.value })));
  hbars(doc, 'Students by department', s.departments.slice(0, 10).map((d) => ({ label: d.label, value: d.value })), { color: SERIES[2] });
  lineChart(doc, 'Registrations', s.registrations.points, [{ key: 'registered', label: 'Registered (QR)' }, { key: 'added', label: 'Added (manual / import)' }]);
  subheading(doc, 'Hostel occupancy');
  table(doc, [
    { label: 'Hostel', width: 0.34, get: (r) => `${r.code} · ${r.name}` },
    { label: 'Beds', width: 0.12, align: 'right', get: (r) => r.beds },
    { label: 'Occupied', width: 0.14, align: 'right', get: (r) => r.occupied },
    { label: 'Reserved', width: 0.14, align: 'right', get: (r) => r.reserved },
    { label: 'Free', width: 0.12, align: 'right', get: (r) => r.free },
    { label: 'Occupancy', width: 0.14, align: 'right', get: (r) => n(r.rate, '%') },
  ], s.occupancy, { empty: 'No hostel rooms are set up.' });
  subheading(doc, 'Academic year and registration source');
  table(doc, [
    { label: 'Academic year', width: 0.3, get: (r) => `Year ${r.label}` },
    { label: 'Students', width: 0.2, align: 'right', get: (r) => r.value },
    { label: 'Registered', width: 0.25, align: 'right', get: (r) => r.registered },
    { label: 'Awaiting', width: 0.25, align: 'right', get: (r) => r.awaiting },
  ], s.years);
  const source = { qr: 'QR registration', manual: 'Manual', excel: 'Excel import', roster: 'College roster' };
  bullets(doc, s.sources.map((x) => `${source[x.key] ?? x.key}: ${x.value}`));
}

function observations(doc, data) {
  heading(doc, 'Operational Observations and Recommendations');
  subheading(doc, 'Observations');
  bullets(doc, findings(data));
  subheading(doc, 'Recommendations');
  bullets(doc, recommendations(data));
}

// ─── Entry point ────────────────────────────────────────────────────────────

/**
 * @param {object} data  collected report data (see analytics.jobs.js → collectReportData)
 * @param {{ title, period, timezone, generatedAt, generatedBy, filterText }} meta
 * @returns {Promise<Buffer>}
 */
export function renderReportPdf(type, data, meta, options = {}) {
  const opt = { includeCharts: true, includeDetails: true, includeStaff: true, includeFeedback: true, ...options };
  const doc = new PDFDocument({ size: 'A4', margin: M, bufferPages: true, info: { Title: meta.title, Author: 'DSU Hostel Help Desk', Subject: periodText(meta.period) } });
  const chunks = [];
  doc.on('data', (c) => chunks.push(c));
  const done = new Promise((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  cover(doc, meta);
  executiveSummary(doc, data);
  const all = type === 'management';
  if ((all && opt.includeCharts) || type === 'dashboard' || type === 'complaints') chartsSection(doc, data);
  if (all || type === 'hostels') hostelSection(doc, data);
  if (all || type === 'maintenance') maintenanceStaffSection(doc, data, { includeStaff: all && opt.includeStaff });
  if (type === 'staff') staffSection(doc, data);
  if (all || type === 'students') studentSection(doc, data);
  if ((all && opt.includeFeedback) || type === 'feedback') feedbackSection(doc, data);
  if ((all && opt.includeDetails) || type === 'complaints') detailSection(doc, data);
  if (all || type === 'dashboard') {
    doc.addPage();
    observations(doc, data);
  }

  // Header, footer and page numbers on every page except the cover.
  const range = doc.bufferedPageRange();
  for (let i = 1; i < range.count; i += 1) {
    doc.switchToPage(i);
    const bottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7.5).fillColor(MUTED);
    doc.text(`DSU Hostel Help Desk · ${meta.title}`, M, 22, { width: W / 2, lineBreak: false });
    doc.text(periodText(meta.period), M + W / 2, 22, { width: W / 2, align: 'right', lineBreak: false });
    doc.moveTo(M, 34).lineTo(M + W, 34).lineWidth(0.5).strokeColor(GRID).stroke();
    doc.text('Confidential — for authorised university staff only', M, doc.page.height - 32, { width: W / 2, lineBreak: false });
    doc.text(`Page ${i + 1} of ${range.count}`, M + W / 2, doc.page.height - 32, { width: W / 2, align: 'right', lineBreak: false });
    doc.page.margins.bottom = bottom;
  }
  doc.end();
  return done;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** DSU_Weekly_Report_2026-11-23_to_2026-11-29.pdf · DSU_Monthly_Report_November_2026.pdf · DSU_Yearly_Report_2026.pdf */
export function reportFileName(frequency, type, period) {
  const [y, m] = period.start.split('-').map(Number);
  if (frequency === 'monthly') return `DSU_Monthly_Report_${MONTHS[m - 1]}_${y}.pdf`;
  if (frequency === 'yearly') return `DSU_Yearly_Report_${y}.pdf`;
  if (frequency === 'weekly') return `DSU_Weekly_Report_${period.start}_to_${period.end}.pdf`;
  const name = { dashboard: 'Dashboard', complaints: 'Complaint', hostels: 'Hostel_Performance', maintenance: 'Maintenance', staff: 'Staff_Performance', feedback: 'Feedback', students: 'Student_Summary', management: 'Management' }[type];
  return `DSU_${name}_Report_${period.start}_to_${period.end}.pdf`;
}

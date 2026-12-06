import PDFDocument from 'pdfkit';
import * as XLSX from 'xlsx';
import { toCsv } from './csv.js';
import { formatInstitutionDateTime } from './time.js';

/**
 * Export a simple table as CSV, XLSX or PDF.
 * CSV cells that a spreadsheet would run as a formula are neutralised (see csv.js);
 * XLSX cells are always written as text or numbers, never as formulas.
 * @param {'csv'|'xlsx'|'pdf'} format
 * @param {{ title: string, subtitle?: string, headers: string[], rows: unknown[][], fileBase: string }} table
 * @returns {Promise<{ buffer: Buffer, contentType: string, fileName: string }>}
 */
export async function exportTable(format, { title, subtitle, headers, rows, fileBase }) {
  const safeBase = fileBase.replace(/[^\w.-]/g, '_');
  if (format === 'csv') {
    return { buffer: Buffer.from(toCsv(headers, rows), 'utf8'), contentType: 'text/csv; charset=utf-8', fileName: `${safeBase}.csv` };
  }
  if (format === 'xlsx') {
    const data = [headers, ...rows].map((row) => row.map((v) => (v === null || v === undefined ? '' : typeof v === 'number' ? v : String(v))));
    const ws = XLSX.utils.aoa_to_sheet(data);
    // aoa_to_sheet never creates formulas; force every non-numeric cell to text explicitly.
    for (const [ref, cell] of Object.entries(ws)) {
      if (ref.startsWith('!')) continue;
      if (cell.t !== 'n') Object.assign(cell, { t: 's', v: String(cell.v ?? '') });
      delete cell.f;
    }
    ws['!cols'] = headers.map((h, i) => ({ wch: Math.min(40, Math.max(h.length, ...rows.slice(0, 200).map((r) => String(r[i] ?? '').length)) + 2) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, title.slice(0, 31).replace(/[\\/?*[\]:]/g, ' '));
    return { buffer: XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true }), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', fileName: `${safeBase}.xlsx` };
  }
  return { buffer: await tablePdf({ title, subtitle, headers, rows }), contentType: 'application/pdf', fileName: `${safeBase}.pdf` };
}

/** A4 landscape table PDF with repeated headers and page numbers. */
function tablePdf({ title, subtitle, headers, rows }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true, info: { Title: title } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const bottom = doc.page.height - doc.page.margins.bottom - 20;
    // Column widths proportional to content length (bounded).
    const weights = headers.map((h, i) => Math.min(30, Math.max(6, h.length, ...rows.slice(0, 300).map((r) => String(r[i] ?? '').length))));
    const total = weights.reduce((a, b) => a + b, 0);
    const widths = weights.map((w) => (w / total) * width);
    const ascii = (v) => String(v ?? '').replace(/[^\x20-\x7E -ÿ]/g, '?');

    doc.font('Helvetica-Bold').fontSize(15).fillColor('#0f172a').text(ascii(title), left, 36);
    doc.font('Helvetica').fontSize(9).fillColor('#475569')
      .text(ascii(`${subtitle ? `${subtitle} · ` : ''}Generated ${formatInstitutionDateTime(new Date())} · ${rows.length} row(s)`));
    doc.moveDown(0.6);

    const drawHeader = () => {
      let x = left;
      const y = doc.y;
      doc.rect(left, y - 2, width, 16).fill('#e2e8f0');
      doc.font('Helvetica-Bold').fontSize(7.5).fillColor('#0f172a');
      headers.forEach((h, i) => { doc.text(ascii(h), x + 2, y + 2, { width: widths[i] - 4, lineBreak: false, ellipsis: true }); x += widths[i]; });
      doc.y = y + 16;
    };
    drawHeader();
    doc.font('Helvetica').fontSize(7.5).fillColor('#1e293b');
    rows.forEach((row, n) => {
      const heights = row.map((v, i) => doc.heightOfString(ascii(v), { width: widths[i] - 4 }));
      const h = Math.min(40, Math.max(12, ...heights) + 3);
      if (doc.y + h > bottom) {
        doc.addPage();
        doc.y = doc.page.margins.top;
        drawHeader();
        doc.font('Helvetica').fontSize(7.5).fillColor('#1e293b');
      }
      const y = doc.y;
      if (n % 2) doc.rect(left, y - 1, width, h).fill('#f8fafc').fillColor('#1e293b');
      let x = left;
      row.forEach((v, i) => { doc.text(ascii(v), x + 2, y + 1, { width: widths[i] - 4, height: h - 2, ellipsis: true }); x += widths[i]; });
      doc.y = y + h;
    });
    if (!rows.length) doc.font('Helvetica-Oblique').text('No records match the selected filters.', left, doc.y + 6);
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      doc.font('Helvetica').fontSize(7).fillColor('#64748b')
        .text(`DSU Hostel Help Desk · ${ascii(title)} · Page ${i + 1} of ${range.count}`, left, doc.page.height - 30, { width, align: 'center', lineBreak: false });
    }
    doc.end();
  });
}

export function sendExport(res, { buffer, contentType, fileName }) {
  res.set('Content-Type', contentType);
  res.set('Content-Disposition', `attachment; filename="${fileName}"`);
  res.set('Cache-Control', 'no-store');
  res.send(buffer);
}

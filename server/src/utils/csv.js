/**
 * Minimal RFC 4180 CSV writer. Cells that a spreadsheet would treat as a
 * formula (=, +, -, @, tab, CR) are prefixed with an apostrophe to prevent CSV
 * injection when the file is opened in Excel / Sheets.
 */
function cell(value) {
  if (value === null || value === undefined) return '';
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (/^[=+\-@\t\r]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** @param {string[]} headers @param {Array<Array<unknown>>} rows */
export function toCsv(headers, rows) {
  return `﻿${[headers, ...rows].map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

export function sendCsv(res, filename, csv) {
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`);
  res.send(csv);
}

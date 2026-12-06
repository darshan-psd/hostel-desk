const BOM = String.fromCharCode(0xfeff);

/**
 * Download rows as a CSV file (opens fine in Excel / Google Sheets).
 * @param {string} filename
 * @param {Array<{ header: string, value: (row: any) => unknown }>} columns
 * @param {any[]} rows
 */
export function downloadCsv(filename, columns, rows) {
  const escape = (value) => {
    if (value === null || value === undefined) return '';
    const text = String(value);
    return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const lines = [columns.map((column) => escape(column.header)).join(',')];
  for (const row of rows) lines.push(columns.map((column) => escape(column.value(row))).join(','));
  // BOM so Excel detects UTF-8.
  downloadBlob(new Blob([`${BOM}${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' }), filename);
}

/** Save a Blob (e.g. an authenticated download) as a file. */
export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

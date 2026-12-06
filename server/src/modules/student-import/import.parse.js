import * as XLSX from 'xlsx';
import { ApiError } from '../../utils/ApiError.js';
import { cellText } from './import.normalize.js';
import { aliasDictionary, normaliseHeader } from './import.mapping.js';

/**
 * Spreadsheet intake. The file type is decided from its bytes, not its name.
 * Formulas are never evaluated (formula cells are flagged), macros, password
 * protection and external links are refused or ignored, and the decompressed
 * size of .xlsx files is bounded before parsing.
 */

const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const CFB_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const MAX_UNCOMPRESSED = 200 * 1024 * 1024;
const reject = (message, code = 'INVALID_FILE') => new ApiError(422, message, { code, details: { fields: { file: message } } });

/** Read the ZIP central directory (names and uncompressed sizes) without inflating anything. */
function zipEntries(buffer) {
  const min = Math.max(0, buffer.length - 65_557);
  let eocd = -1;
  for (let i = buffer.length - 22; i >= min; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw reject('The file is damaged or is not a valid Excel workbook.', 'CORRUPT_FILE');
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  const entries = [];
  for (let i = 0; i < count; i += 1) {
    if (offset + 46 > buffer.length || buffer.readUInt32LE(offset) !== 0x02014b50) {
      throw reject('The file is damaged or is not a valid Excel workbook.', 'CORRUPT_FILE');
    }
    const size = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extra = buffer.readUInt16LE(offset + 30);
    const comment = buffer.readUInt16LE(offset + 32);
    entries.push({ name: buffer.toString('utf8', offset + 46, offset + 46 + nameLength), size });
    offset += 46 + nameLength + extra + comment;
  }
  return entries;
}

/**
 * @returns {'xlsx'|'xls'|'csv'}
 */
export function detectFileType(buffer, originalName = '') {
  const ext = (/\.([a-z0-9]+)$/i.exec(originalName)?.[1] ?? '').toLowerCase();
  if (!['xlsx', 'xls', 'csv'].includes(ext)) {
    throw reject(ext === 'xlsm' || ext === 'xlsb'
      ? 'Macro-enabled and binary workbooks are not accepted. Save the file as .xlsx.'
      : 'Upload an .xlsx, .xls or .csv file.', 'UNSUPPORTED_FILE');
  }
  if (!buffer?.length) throw reject('The file is empty.', 'EMPTY_FILE');

  if (buffer.subarray(0, 4).equals(ZIP_MAGIC)) {
    if (ext !== 'xlsx') throw reject('The file content does not match its .' + ext + ' extension.', 'TYPE_MISMATCH');
    const entries = zipEntries(buffer);
    const names = new Set(entries.map((e) => e.name.toLowerCase()));
    if (!names.has('[content_types].xml') || !names.has('xl/workbook.xml')) {
      throw reject('The file is not an Excel workbook.', 'TYPE_MISMATCH');
    }
    if ([...names].some((n) => n.endsWith('vbaproject.bin'))) {
      throw reject('The workbook contains macros. Save it as a plain .xlsx workbook without macros.', 'MACRO_FILE');
    }
    const total = entries.reduce((sum, e) => sum + e.size, 0);
    if (total > MAX_UNCOMPRESSED) throw reject('The workbook is too large once uncompressed.', 'FILE_TOO_LARGE');
    return 'xlsx';
  }

  if (buffer.subarray(0, 8).equals(CFB_MAGIC)) {
    let cfb;
    try {
      cfb = XLSX.CFB.read(buffer, { type: 'buffer' });
    } catch {
      throw reject('The file is damaged or is not a valid Excel workbook.', 'CORRUPT_FILE');
    }
    const names = cfb.FullPaths.map((p) => p.toLowerCase());
    if (names.some((p) => p.includes('encryptioninfo') || p.includes('encryptedpackage'))) {
      throw reject('The workbook is password-protected. Remove the password and upload it again.', 'PASSWORD_PROTECTED');
    }
    if (ext !== 'xls') throw reject('The file content does not match its .' + ext + ' extension.', 'TYPE_MISMATCH');
    if (names.some((p) => p.includes('_vba_project') || p.endsWith('/vba/'))) {
      throw reject('The workbook contains macros. Save it without macros.', 'MACRO_FILE');
    }
    if (!names.some((p) => p.endsWith('/workbook') || p.endsWith('/book'))) throw reject('The file is not an Excel workbook.', 'TYPE_MISMATCH');
    return 'xls';
  }

  if (ext !== 'csv') throw reject('The file is damaged or is not a valid Excel workbook.', 'CORRUPT_FILE');
  const head = buffer.subarray(0, 8192);
  if (head.includes(0)) throw reject('The file is not a text CSV file.', 'TYPE_MISMATCH');
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw reject('Save the CSV file with UTF-8 encoding ("CSV UTF-8" in Excel).', 'BAD_ENCODING');
  }
  return 'csv';
}

function toRawCell(cell) {
  if (!cell || cell.t === 'z') return null;
  const raw = { t: cell.t };
  if (cell.v instanceof Date) raw.v = cell.v.toISOString();
  else raw.v = cell.v ?? null;
  if (cell.t !== 's' && cell.w !== undefined) raw.w = String(cell.w);
  if (cell.f) raw.f = String(cell.f).slice(0, 200);
  return raw;
}

/** Parse the workbook. Throws a 422 for unreadable or protected files. */
export function readWorkbook(buffer, fileType, { maxRows }) {
  try {
    const csv = fileType === 'csv';
    return XLSX.read(csv ? buffer.toString('utf8').replace(/^\uFEFF/, '') : buffer, {
      type: csv ? 'string' : 'buffer',
      dense: true,
      cellFormula: true,
      cellDates: true,
      cellText: true,
      cellHTML: false,
      cellNF: false,
      cellStyles: false,
      bookVBA: false,
      bookFiles: false,
      raw: fileType === 'csv', // CSV values stay text: no number or date guessing, leading zeros kept
      sheetRows: maxRows + 51, // header + blank rows; enough to detect "too many rows"
    });
  } catch (err) {
    if (/password|encrypt/i.test(err.message)) throw reject('The workbook is password-protected. Remove the password and upload it again.', 'PASSWORD_PROTECTED');
    throw reject('The file could not be read. It may be damaged or in an unsupported format.', 'CORRUPT_FILE');
  }
}

/** Rows of a sheet as arrays of raw cells, with their 1-based spreadsheet row numbers. */
function sheetRows(sheet) {
  const data = sheet?.['!data'] ?? [];
  const rows = [];
  for (let r = 0; r < data.length; r += 1) {
    const cells = (data[r] ?? []).map(toRawCell);
    if (cells.some((c) => c && !(c.t === 's' && !String(c.v).trim()))) rows.push({ rowNumber: r + 1, cells });
  }
  return rows;
}

export function listSheets(workbook) {
  return workbook.SheetNames.map((name, i) => ({
    name,
    rows: Math.max(0, sheetRows(workbook.Sheets[name]).length - 1),
    hidden: Boolean(workbook.Workbook?.Sheets?.[i]?.Hidden),
  }));
}

/** Pick the sheet to import: "Students" if present, else the first visible sheet with data. */
export function defaultSheet(sheets) {
  return (sheets.find((s) => s.name.trim().toLowerCase() === 'students' && s.rows > 0)
    ?? sheets.find((s) => !s.hidden && s.rows > 0)
    ?? sheets[0])?.name;
}

/** Header row: the first row (within 20) with the most recognised headers; ties go to the earliest. */
function detectHeaderRow(rows, options) {
  const dict = aliasDictionary(options);
  let best = null;
  for (const row of rows.slice(0, 20)) {
    const texts = row.cells.filter((c) => c && c.t === 's' && String(c.v).trim());
    if (texts.length < 2) continue;
    const known = texts.filter((c) => dict.has(normaliseHeader(c.v))).length;
    if (!best || known > best.known) best = { rowNumber: row.rowNumber, known };
  }
  return best?.rowNumber ?? rows[0]?.rowNumber ?? null;
}

/**
 * Extract headers and data rows from one sheet.
 * @returns {{ headerRow, headers: Array<{index, header, samples}>, rows: Array<{ rowNumber, raw }> }}
 */
export function extractSheet(workbook, sheetName, { headerRow, maxRows, rollNumberIsRegisterNumber }) {
  const sheet = workbook.Sheets[sheetName];
  if (!sheet) throw reject('That worksheet does not exist in the file.', 'SHEET_NOT_FOUND');
  const rows = sheetRows(sheet);
  if (!rows.length) throw reject(`The worksheet "${sheetName}" is empty.`, 'EMPTY_SHEET');
  const headerAt = headerRow ?? detectHeaderRow(rows, { rollNumberIsRegisterNumber });
  const header = rows.find((r) => r.rowNumber === headerAt);
  if (!header) throw reject(`Row ${headerAt} is empty; choose the row that holds the column headers.`, 'BAD_HEADER_ROW');
  const data = rows.filter((r) => r.rowNumber > headerAt);
  if (!data.length) throw reject('The worksheet has headers but no student rows.', 'NO_DATA_ROWS');
  if (data.length > maxRows) {
    throw reject(`The worksheet has more than ${maxRows} rows. Split the file or ask an administrator to raise the limit.`, 'TOO_MANY_ROWS');
  }
  const width = Math.max(header.cells.length, ...data.map((r) => r.cells.length));
  const headers = Array.from({ length: width }, (_, index) => ({
    index,
    header: cellText(header.cells[index]).trim(),
    samples: data.map((r) => cellText(r.cells[index]).trim()).filter(Boolean).slice(0, 25),
  })).filter((h) => h.header || h.samples.length);
  return {
    headerRow: headerAt,
    headers,
    rows: data.map((r) => ({
      rowNumber: r.rowNumber,
      raw: Object.fromEntries(r.cells.map((c, i) => [i, c]).filter(([, c]) => c)),
    })),
  };
}

export { XLSX };

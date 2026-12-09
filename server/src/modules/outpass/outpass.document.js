import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import { pool, withTransaction } from '../../config/db.js';
import { ROLES } from '../../constants/roles.js';
import { fileExists, openReadStream, removeFile, saveFile } from '../../integrations/storage/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import { formatInstitutionDateTime } from '../../utils/time.js';
import { lockOutpass, notFound } from './outpass.approvals.js';
import { audit } from './outpass.audit.js';
import { DONE_STAGE, FACULTY_LEVELS, LEVELS, STATUS_LABELS } from './outpass.constants.js';
import * as notify from './outpass.notify.js';
import { requireVisible } from './outpass.query.js';
import { currentPolicy } from './outpass.student.service.js';

const LOGO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../client/public/dsu-logo.png');
const INVALID = ['EXPIRED', 'REVOKED', 'CANCELLED'];
// pdfkit's built-in fonts only cover Latin-1.
const latin = (value) => String(value ?? '-').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '?');
const when = (value) => latin(formatInstitutionDateTime(value));
const fileNameOf = (o) => `DSU_Outpass_${o.snapshot.registerNumber}_${o.outpass_number}.pdf`.replace(/[^\w.-]/g, '_');

/** The official A4 document. `watermark` marks copies that are no longer valid. */
export function renderOutpassPdf(o, approvals, { reference, generatedAt, watermark = null }) {
  return new Promise((resolve, reject) => {
    const s = o.snapshot;
    const doc = new PDFDocument({ size: 'A4', margin: 48, info: { Title: `Outpass ${o.outpass_number}`, Author: 'Dhanalakshmi Srinivasan University', Subject: 'Official Student Hostel Outpass' } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const X = 48;
    const W = doc.page.width - X * 2;
    const INK = '#191919';
    const MUTED = '#5f6368';
    const BRAND = '#3538cd';

    if (fs.existsSync(LOGO)) doc.image(LOGO, X, 42, { width: 56 });
    doc.font('Helvetica-Bold').fontSize(16).fillColor(INK).text('Dhanalakshmi Srinivasan University', X + 70, 46, { width: W - 70 });
    doc.font('Helvetica').fontSize(11).fillColor(MUTED).text('Official Student Hostel Outpass', { width: W - 70 });
    doc.font('Helvetica-Bold').fontSize(10).fillColor(BRAND).text('DSU GatePass', { width: W - 70 });
    doc.moveTo(X, 108).lineTo(X + W, 108).lineWidth(1.5).strokeColor(BRAND).stroke();

    doc.roundedRect(X, 118, W, 40, 4).fill('#eef0fb');
    doc.font('Helvetica').fontSize(8).fillColor(MUTED).text('OUTPASS NUMBER', X + 12, 125);
    doc.font('Helvetica-Bold').fontSize(14).fillColor(INK).text(o.outpass_number, X + 12, 136);
    doc.font('Helvetica').fontSize(8).fillColor(MUTED).text('STATUS', X + W - 160, 125);
    doc.font('Helvetica-Bold').fontSize(14).fillColor(watermark ? '#b42318' : '#067647').text(watermark ?? 'APPROVED', X + W - 160, 136, { width: 150, lineBreak: false });
    doc.y = 170;

    const section = (title) => {
      doc.font('Helvetica-Bold').fontSize(11).fillColor(BRAND).text(title, X, doc.y + 4, { width: W });
      doc.y += 4;
    };
    // Two columns of label / value pairs; `full` spans both and wraps.
    const cell = (label, value, x, y, width, height) => {
      doc.font('Helvetica').fontSize(8).fillColor(MUTED).text(label, x, y, { width });
      doc.font('Helvetica-Bold').fontSize(9.5).fillColor(INK).text(latin(value), x, y + 10, { width, height, ellipsis: true });
    };
    const grid = (pairs) => {
      const colW = W / 2 - 8;
      for (let i = 0; i < pairs.length; i += 2) {
        const y = doc.y;
        const height = Math.max(...pairs.slice(i, i + 2).map(([, v]) => doc.font('Helvetica-Bold').fontSize(9.5).heightOfString(latin(v), { width: colW })));
        const h = Math.min(height, 36);
        pairs.slice(i, i + 2).forEach(([label, value], c) => cell(label, value, X + c * (W / 2), y, colW, h));
        doc.y = y + h + 15;
      }
    };
    const full = (label, value, max) => {
      const y = doc.y;
      const h = Math.min(doc.font('Helvetica-Bold').fontSize(9.5).heightOfString(latin(value), { width: W }), max);
      cell(label, value, X, y, W, h);
      doc.y = y + h + 15;
    };

    section('Student information');
    grid([
      ['Name', s.studentName], ['Roll number', s.registerNumber],
      ['Department', s.department], ['Year / Section', `${s.academicYear ?? '-'} / ${s.section ?? '-'}`],
      ['Hostel', `${s.hostelName}, ${s.blockName}`], ['Room', s.roomNumber],
      ['Phone', s.mobile], ['Emergency contact', o.emergency_contact],
    ]);
    section('Outpass details');
    grid([
      ['Type', s.typeName], ['Destination', o.destination],
      ['Authorized exit', when(o.requested_exit_at)], ['Expected return', when(o.requested_return_at)],
      ['Submitted', when(o.submitted_at)], ['Final approval', when(o.final_approved_at)],
      ['Request type', o.request_type === 'EMERGENCY' ? 'Emergency (high priority)' : 'Normal'], ['Day type', o.day_type === 'HOLIDAY' ? 'Holiday' : 'Working day'],
    ]);
    full('Reason', o.reason, 48);

    section('Approvals');
    const cols = [0, 0.16, 0.52, 0.7].map((f) => X + f * W);
    const line = (cells, y, bold) => cells.forEach((text, i) => doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9).fillColor(INK)
      .text(latin(text), cols[i] + 6, y + 5, { width: (cols[i + 1] ?? X + W) - cols[i] - 10, height: 11, ellipsis: true }));
    let y = doc.y;
    doc.rect(X, y, W, 20).fill('#eef0fb');
    line(['Authority', 'Name', 'Decision', 'Date and time'], y, true);
    for (const a of approvals) {
      y += 20;
      // The actual workflow: a holiday's Dean is "not required", an emergency's other stages "bypassed", never "approved".
      const decision = { APPROVED: 'Approved', SKIPPED_BY_POLICY: 'Not required (holiday)', BYPASSED_WITH_AUTHORIZATION: 'Bypassed (emergency)' }[a.status] ?? a.status;
      line([LEVELS[a.approval_level - 1].label, a.status === 'SKIPPED_BY_POLICY' ? '-' : a.approver_name, decision, a.status === 'SKIPPED_BY_POLICY' ? '-' : when(a.action_at)], y);
      doc.moveTo(X, y + 20).lineTo(X + W, y + 20).lineWidth(0.5).strokeColor('#d0d5dd').stroke();
    }
    doc.y = y + 30;
    // Approved before migration 009: the warden was informed, not asked.
    if (!approvals.some((a) => a.approval_level === 4)) {
      doc.font('Helvetica').fontSize(9).fillColor(INK).text(latin(`Hostel Warden (for information only): ${s.wardenName}, ${s.hostelName}`), X, doc.y, { width: W });
    }

    doc.y += 10;
    doc.font('Helvetica').fontSize(8).fillColor(MUTED)
      .text(`Document reference: ${reference}     Generated: ${when(generatedAt)}`, X, doc.y, { width: W })
      .moveDown(0.5)
      .text(`This is a system-generated document issued by DSU GatePass after approval in the portal by the ${approvals.filter((a) => a.status === 'APPROVED').map((a) => LEVELS[a.approval_level - 1].label).join(', ')} named above. It carries no handwritten or digital signatures. ` +
        'It is valid only for the student and the period stated on it. The current status can be checked in the portal.', { width: W });

    if (watermark) {
      doc.save().rotate(-38, { origin: [doc.page.width / 2, doc.page.height / 2] }).font('Helvetica-Bold').fontSize(64).fillColor('#b42318').fillOpacity(0.18)
        .text(`${watermark} - NOT VALID`, -60, doc.page.height / 2 - 34, { width: doc.page.width + 120, align: 'center', lineBreak: false }).restore();
    }
    doc.end();
  });
}

const approvalRows = async (db, id) => (await db.query('SELECT * FROM outpass_approvals WHERE outpass_id = $1 ORDER BY approval_level', [id])).rows;
const latestDocument = async (db, id) => (await db.query('SELECT * FROM outpass_documents WHERE outpass_id = $1 ORDER BY document_version DESC LIMIT 1', [id])).rows[0] ?? null;

/**
 * Generate the student's official document, or return the existing one. The
 * request row stays locked while rendering, so parallel requests produce one file.
 * @returns {Promise<{ created: boolean }>}
 */
export async function generateDocument(actor, id) {
  let key = null;
  try {
    return await withTransaction(async (db) => {
      const outpass = await lockOutpass(db, id);
      if (outpass.student_id !== actor.id) throw notFound();
      const existing = await latestDocument(db, id);
      if (outpass.status !== 'APPROVED') {
        if (existing) return { created: false };
        throw ApiError.conflict(outpass.status.startsWith('PENDING_') ? `Awaiting final approval (${STATUS_LABELS[outpass.status]}).` : 'Only an approved outpass can be generated.', 'OUTPASS_NOT_APPROVED');
      }
      if (new Date(outpass.requested_return_at) <= new Date()) throw ApiError.conflict('The validity period of this outpass has ended.', 'OUTPASS_EXPIRED');
      const approvals = await approvalRows(db, id);
      // Four approvals; three for outpasses approved before the warden stage existed.
      if (approvals.length < FACULTY_LEVELS.length - 1 || approvals.some((a) => !DONE_STAGE.includes(a.status))
          || (approvals.some((a) => a.approval_level === 5) && approvals.find((a) => a.approval_level === 5).status !== 'APPROVED')) {
        throw ApiError.conflict('The approvals are not complete.', 'OUTPASS_NOT_APPROVED');
      }
      if (existing && (await fileExists(existing.storage_key))) return { created: false };

      const version = (existing?.document_version ?? 0) + 1;
      const reference = `DSU-GP-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
      const generatedAt = new Date();
      const pdf = await renderOutpassPdf(outpass, approvals, { reference, generatedAt });
      key = await saveFile(pdf, { prefix: 'outpass-documents', ext: 'pdf' });
      await db.query(
        `INSERT INTO outpass_documents (outpass_id, document_reference, storage_key, file_name, file_size, document_version, document_hash, generated_by, generated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [id, reference, key, fileNameOf(outpass), pdf.length, version, crypto.createHash('sha256').update(pdf).digest('hex'), actor.id, generatedAt],
      );
      await db.query("UPDATE outpass_requests SET document_status = 'GENERATED' WHERE id = $1", [id]);
      await notify.generated(db, outpass, { informWarden: (await currentPolicy(db)).notify_warden_on_generation });
      await audit(db, actor, 'document.generated', { outpassId: id, reference, version });
      return { created: true };
    });
  } catch (err) {
    if (key) await removeFile(key).catch(() => {});
    if (err instanceof ApiError) throw err;
    logger.error(`Outpass document ${id} failed`, err);
    await pool.query("UPDATE outpass_requests SET document_status = 'FAILED' WHERE id = $1 AND document_status <> 'GENERATED'", [id]);
    throw new ApiError(500, 'The document could not be generated. Please try again.', 'DOCUMENT_FAILED');
  }
}

const readAll = async (key) => {
  const chunks = [];
  for await (const chunk of openReadStream(key)) chunks.push(chunk);
  return Buffer.concat(chunks);
};

/** The generated file for the student, their wardens and administrators. Ended outpasses are watermarked. */
export async function downloadDocument(actor, viewer, id) {
  const outpass = await requireVisible(viewer, id);
  if (![ROLES.STUDENT, ROLES.WARDEN, ROLES.ADMIN].includes(viewer.role)) throw ApiError.forbidden('Only the student, the hostel warden and the administrator can download the outpass.', 'ACTION_NOT_ALLOWED');
  const record = await latestDocument(pool, id);
  if (!record) throw ApiError.conflict(outpass.status.startsWith('PENDING_') ? `Awaiting final approval (${STATUS_LABELS[outpass.status]}).` : 'The student has not generated this outpass yet.', 'DOCUMENT_NOT_GENERATED');
  // An approved outpass past its return time is expired even before the scheduler has marked it.
  const ended = INVALID.includes(outpass.status) ? outpass.status : new Date(outpass.requested_return_at) <= new Date() ? 'EXPIRED' : null;
  let buffer;
  if (ended) {
    buffer = await renderOutpassPdf(outpass, await approvalRows(pool, id), { reference: record.document_reference, generatedAt: record.generated_at, watermark: ended });
  } else {
    if (!(await fileExists(record.storage_key))) throw ApiError.conflict('The stored document is missing. The student can generate it again.', 'DOCUMENT_MISSING');
    buffer = await readAll(record.storage_key);
    if (crypto.createHash('sha256').update(buffer).digest('hex') !== record.document_hash) {
      logger.error(`Outpass document ${record.document_reference} does not match its stored hash`);
      throw new ApiError(500, 'The stored document is damaged. Please contact the administrator.', 'DOCUMENT_DAMAGED');
    }
  }
  await audit(pool, actor, 'document.downloaded', { outpassId: id, reference: record.document_reference, ...(ended ? { copy: ended } : {}) });
  return { buffer, fileName: ended ? record.file_name.replace(/\.pdf$/, `_${ended}.pdf`) : record.file_name };
}

/** A supporting document, for everyone who may see the application. */
export async function openAttachment(viewer, id, attachmentId) {
  await requireVisible(viewer, id);
  const { rows } = await pool.query('SELECT * FROM outpass_attachments WHERE id = $1 AND outpass_id = $2', [attachmentId, id]);
  if (!rows[0] || !(await fileExists(rows[0].storage_key))) throw ApiError.notFound('File not found.', 'FILE_NOT_FOUND');
  return { stream: openReadStream(rows[0].storage_key), mime: rows[0].mime_type, name: rows[0].original_name, size: rows[0].size_bytes };
}

import { env } from '../../config/env.js';
import { pool, withTransaction } from '../../config/db.js';
import { removeFile, saveFile } from '../../integrations/storage/index.js';
import { ApiError } from '../../utils/ApiError.js';
import { detectImageType } from '../../utils/imageTypes.js';
import { formatInstitutionDateTime, todayIso, zonedParts, zonedWallTimeToUtc } from '../../utils/time.js';
import { assignmentProblems, resolveAuthorities } from './outpass.access.js';
import { notFound } from './outpass.approvals.js';
import { audit } from './outpass.audit.js';
import { PENDING_STATUSES, levelForKey } from './outpass.constants.js';
import { DAY_TYPES, buildWorkflow, dayTypeOf, requiredRoles } from './outpass.workflow.js';
import * as notify from './outpass.notify.js';

/** Creating, editing and submitting a student's own application. */

export async function currentPolicy(db = pool) {
  return (await db.query('SELECT * FROM outpass_policies WHERE is_current')).rows[0];
}

const typeDto = (t) => ({
  id: t.id, code: t.code, name: t.name, description: t.description, requiresAttachment: t.requires_attachment,
  requiresEmergencyContact: t.requires_emergency_contact, maxDurationHours: t.max_duration_hours, minNoticeHours: t.min_notice_hours,
});

/** Everything the form shows: the student's details, authorities, types, policy and what blocks them. */
export async function formOptions(studentId) {
  const [a, policy, types] = await Promise.all([
    resolveAuthorities(studentId),
    currentPolicy(),
    pool.query('SELECT * FROM outpass_types WHERE is_active ORDER BY display_order, name'),
  ]);
  return {
    profile: {
      name: a.full_name, registerNumber: a.register_number, department: a.department, school: a.school_name, academicYear: a.academic_year, section: a.section,
      hostel: a.hostel_name, block: a.block_name, room: a.room_number, email: a.email, mobile: a.mobile,
    },
    authorities: { mentor: a.mentor_name, hod: a.hod_name, ad: a.ad_name, dean: a.dean_name, warden: a.warden_name },
    emergencyApprovers: policy.emergency_approver_roles,
    problems: assignmentProblems(a),
    types: types.rows.map(typeDto),
    policy: {
      maxDurationHours: policy.max_duration_hours, minNoticeHours: policy.min_notice_hours, maxAdvanceDays: policy.max_advance_days,
      maxPendingRequests: policy.max_pending_requests, maxAttachments: policy.max_attachments, maxFileMb: Math.floor(env.maxUploadBytes / 1024 / 1024), declaration: policy.declaration,
    },
  };
}

/** "2026-12-11T16:00" is wall-clock time at the university, whatever the browser's timezone. */
export function parseLocal(value) {
  const [, y, m, d, h, min] = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/).map(Number);
  return zonedWallTimeToUtc(y, m, d, h, min);
}

// ─── Attachments ────────────────────────────────────────────────────────────

function fileType(buffer) {
  if (buffer.subarray(0, 5).toString('latin1') === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  return detectImageType(buffer);
}

async function storeFiles(files) {
  const checked = files.map((file) => {
    const type = fileType(file.buffer);
    if (!type) throw ApiError.validation('Unsupported file.', { attachments: `"${file.originalname}" is not a PDF, JPG, PNG or WebP file` });
    return { file, type };
  });
  const stored = [];
  try {
    for (const { file, type } of checked) {
      const key = await saveFile(file.buffer, { prefix: 'outpass-attachments', ext: type.ext });
      stored.push({ key, mime: type.mime, size: file.size, name: file.originalname.replace(/[\p{Cc}/\\]/gu, '_').slice(-255) });
    }
  } catch (err) {
    await discard(stored.map((f) => f.key));
    throw err;
  }
  return stored;
}
const discard = (keys) => Promise.all(keys.map((key) => removeFile(key).catch(() => {})));

// ─── Save / submit ──────────────────────────────────────────────────────────

/**
 * Create an application or change a draft; `input.submit` also sends it to the
 * mentor. Returns the id.
 */
export async function saveApplication(actor, input, files, draftId = null) {
  const exitAt = parseLocal(input.exitAt);
  const returnAt = parseLocal(input.returnAt);
  if (!(returnAt > exitAt)) throw ApiError.validation(undefined, { returnAt: 'The return must be after the exit' });
  const stored = await storeFiles(files);
  let removed = [];
  let blocked = null;
  let id;
  try {
    id = await withTransaction(async (db) => {
      // One submission at a time per student, so the overlap and pending checks can't race.
      await db.query('SELECT 1 FROM students WHERE user_id = $1 FOR UPDATE', [actor.id]);
      const { rows: types } = await db.query('SELECT * FROM outpass_types WHERE id = $1 AND is_active', [input.typeId]);
      if (!types[0]) throw ApiError.validation(undefined, { typeId: 'Choose an outpass type' });
      const policy = await currentPolicy(db);
      if (input.previousOutpassId) {
        const { rowCount } = await db.query("SELECT 1 FROM outpass_requests WHERE id = $1 AND student_id = $2 AND status <> 'DRAFT'", [input.previousOutpassId, actor.id]);
        if (!rowCount) throw ApiError.validation(undefined, { previousOutpassId: 'The earlier application was not found' });
      }

      // Priority follows the request type on the server; the client never sets it.
      const emergency = input.requestType === 'EMERGENCY';
      const values = [input.typeId, input.reason, input.destination, exitAt, returnAt, input.emergencyContact ?? null,
        emergency ? 'EMERGENCY' : 'NORMAL', emergency ? 'HIGH_PRIORITY' : 'NORMAL', emergency ? (input.emergencyReason ?? null) : null];
      let outpassId = draftId;
      if (draftId) {
        const { rows } = await db.query('SELECT status FROM outpass_requests WHERE id = $1 AND student_id = $2 FOR UPDATE', [draftId, actor.id]);
        if (!rows[0]) throw notFound();
        if (rows[0].status !== 'DRAFT') {
          throw ApiError.conflict('A submitted application cannot be changed. Cancel it and apply again, so that every approval is given for the new details.', 'INVALID_TRANSITION');
        }
        await db.query(
          `UPDATE outpass_requests SET outpass_type_id = $2, reason = $3, destination = $4, requested_exit_at = $5, requested_return_at = $6, emergency_contact = $7,
                  request_type = $8, priority = $9, emergency_reason = $10 WHERE id = $1`,
          [draftId, ...values],
        );
        const { rows: gone } = await db.query('DELETE FROM outpass_attachments WHERE outpass_id = $1 AND id = ANY($2::int[]) RETURNING storage_key', [draftId, input.removeAttachmentIds ?? []]);
        removed = gone.map((row) => row.storage_key);
      } else {
        const { rows } = await db.query(
          `INSERT INTO outpass_requests (student_id, previous_outpass_id, outpass_type_id, reason, destination, requested_exit_at, requested_return_at, emergency_contact,
                                         request_type, priority, emergency_reason)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
          [actor.id, input.previousOutpassId ?? null, ...values],
        );
        outpassId = rows[0].id;
      }
      for (const f of stored) {
        await db.query('INSERT INTO outpass_attachments (outpass_id, uploaded_by, storage_key, original_name, mime_type, size_bytes) VALUES ($1, $2, $3, $4, $5, $6)', [outpassId, actor.id, f.key, f.name, f.mime, f.size]);
      }
      const { rows: [{ count: attachments }] } = await db.query('SELECT count(*) FROM outpass_attachments WHERE outpass_id = $1', [outpassId]);
      if (attachments > policy.max_attachments) throw ApiError.validation(undefined, { attachments: `Attach at most ${policy.max_attachments} file(s)` });

      if (input.submit) {
        const authorities = await resolveAuthorities(actor.id, db);
        // The departure date decides the workflow, using the university calendar (Asia/Kolkata wall date).
        const calendar = await dayTypeOf(input.exitAt.slice(0, 10), db);
        const plan = buildWorkflow({ requestType: input.requestType, dayType: calendar.dayType, emergencyRoles: policy.emergency_approver_roles });
        const problems = assignmentProblems(authorities, requiredRoles(plan));
        if (problems.length) {
          blocked = { authorities, problems };
          throw ApiError.conflict(`You can't apply yet. ${problems.map((p) => p.message).join(' ')} The administrator has been informed.`, {
            code: 'OUTPASS_ASSIGNMENT_MISSING', details: { problems },
          });
        }
        await submit(db, actor, outpassId, { input, type: types[0], policy, authorities, exitAt, returnAt, attachments, calendar, plan });
      }
      return outpassId;
    });
  } catch (err) {
    await discard(stored.map((f) => f.key));
    // The submission was rolled back, so the alert needs its own transaction.
    if (blocked) await withTransaction((db) => notify.missingAssignment(db, blocked.authorities, blocked.problems, todayIso()));
    throw err;
  }
  await discard(removed);
  return id;
}

function checkRules({ input, type, policy, authorities: a, exitAt, returnAt, attachments }) {
  if (!a.user_active || a.account_status !== 'active' || a.academic_status !== 'active') {
    throw ApiError.forbidden('Only active hostel students can apply for an outpass.', 'STUDENT_NOT_ELIGIBLE');
  }
  const fields = {};
  const now = Date.now();
  const hour = 3_600_000;
  const notice = type.min_notice_hours ?? policy.min_notice_hours;
  const maxHours = type.max_duration_hours ?? policy.max_duration_hours;
  if (exitAt.getTime() <= now) fields.exitAt = 'The exit must be in the future';
  else if (exitAt.getTime() < now + notice * hour) fields.exitAt = `Apply at least ${notice} hour(s) before the exit`;
  else if (exitAt.getTime() > now + policy.max_advance_days * 24 * hour) fields.exitAt = `You can apply at most ${policy.max_advance_days} days ahead`;
  if (returnAt - exitAt > maxHours * hour) fields.returnAt = `This outpass can last at most ${maxHours >= 48 && maxHours % 24 === 0 ? `${maxHours / 24} days` : `${maxHours} hours`}`;
  if (type.requires_emergency_contact && !input.emergencyContact) fields.emergencyContact = `${type.name} needs an emergency contact number`;
  if (type.requires_attachment && !attachments) fields.attachments = `${type.name} needs a supporting document`;
  if (!input.declaration) fields.declaration = 'Accept the declaration to submit';
  if (input.requestType === 'EMERGENCY') {
    if (!input.emergencyReason || input.emergencyReason.length < 5) fields.emergencyReason = 'Describe the emergency (at least 5 characters)';
    if (!input.emergencyContact) fields.emergencyContact = 'An emergency request needs an emergency contact number';
  }
  if (Object.keys(fields).length) throw ApiError.validation(undefined, fields);
}

async function submit(db, actor, id, ctx) {
  checkRules(ctx);
  const { authorities: a, policy, type, exitAt, returnAt, calendar, plan } = ctx;
  const { rows: open } = await db.query(
    `SELECT outpass_number, status, requested_exit_at, requested_return_at,
            requested_exit_at < $4 AND requested_return_at > $3 AS overlaps
       FROM outpass_requests WHERE student_id = $1 AND id <> $2 AND status::text = ANY($5::text[]) ORDER BY id`,
    [actor.id, id, exitAt, returnAt, [...PENDING_STATUSES, 'APPROVED']],
  );
  const clash = open.find((row) => row.overlaps);
  if (clash) {
    throw ApiError.conflict(
      `These dates overlap with ${clash.outpass_number} (${formatInstitutionDateTime(clash.requested_exit_at)} to ${formatInstitutionDateTime(clash.requested_return_at)}).`,
      'OUTPASS_OVERLAP',
    );
  }
  if (open.filter((row) => row.status !== 'APPROVED').length >= policy.max_pending_requests) {
    throw ApiError.conflict(`You already have ${policy.max_pending_requests} application(s) waiting for approval.`, 'TOO_MANY_PENDING');
  }

  const { year } = zonedParts();
  const { rows: [counter] } = await db.query(
    'INSERT INTO outpass_counters (year, last_value) VALUES ($1, 1) ON CONFLICT (year) DO UPDATE SET last_value = outpass_counters.last_value + 1 RETURNING last_value',
    [year],
  );
  const number = `DSU-OP-${year}-${String(counter.last_value).padStart(6, '0')}`;
  const snapshot = {
    studentName: a.full_name, registerNumber: a.register_number, email: a.email, mobile: a.mobile, department: a.department, schoolName: a.school_name,
    academicYear: a.academic_year, section: a.section, hostelName: a.hostel_name, blockName: a.block_name, roomNumber: a.room_number,
    mentorName: a.mentor_name, hodName: a.hod_name, adName: a.ad_name, deanName: a.dean_name, wardenName: a.warden_name, typeName: type.name, declaration: policy.declaration, policyId: policy.id,
  };
  const pending = [];
  for (const stage of plan.stages) {
    const level = levelForKey(stage.key);
    await db.query(
      `INSERT INTO outpass_approvals (outpass_id, approval_level, approver_role, approver_id, approver_name, status, received_at)
       VALUES ($1, $2, $3, $4, $5, $6::text, CASE WHEN $6::text = 'PENDING' THEN now() END)`,
      [id, level.level, level.key, a[level.column] ?? null, a[`${level.role}_name`] ?? null, stage.initial],
    );
    if (stage.initial === 'PENDING') pending.push([level, a[level.column]]);
  }
  const workflow = { key: plan.key, stages: plan.stages.map((s) => ({ key: s.key, initial: s.initial, ...(s.emergencyApprover ? { emergencyApprover: true } : {}) })) };
  const { rows: [outpass] } = await db.query(
    `UPDATE outpass_requests SET status = $13, current_approval_level = 1, outpass_number = $2, submitted_at = now(), declaration_accepted_at = now(),
            department_id = $3, school_id = $4, hostel_id = $5, block_id = $6, room_id = $7, mentor_id = $8, hod_id = $9, dean_id = $10, warden_id = $11, snapshot = $12,
            ad_id = $14, day_type = $15, calendar_rule = $16, workflow = $17, workflow_version = $18
      WHERE id = $1 RETURNING *`,
    [id, number, a.department_id, a.school_id, a.hostel_id, a.block_id, a.room_id, a.mentor_id, a.hod_id, a.dean_id, a.warden_id, JSON.stringify(snapshot),
      plan.firstStatus, a.ad_id, calendar.dayType, JSON.stringify(calendar.rule), JSON.stringify(workflow), policy.id],
  );
  for (const [level, approverId] of pending) await notify.awaitingApproval(db, outpass, level, approverId);
  await audit(db, actor, 'outpass.submitted', { outpassId: id, number, workflow: plan.key, dayType: calendar.dayType, rule: calendar.rule.name, requestType: outpass.request_type });
}

/** The day type of a departure date and the stages a request would pass, for the form. */
export async function previewWorkflow({ date, requestType }) {
  const [calendar, policy] = await Promise.all([dayTypeOf(date), currentPolicy()]);
  const plan = buildWorkflow({ requestType, dayType: calendar.dayType, emergencyRoles: policy.emergency_approver_roles });
  return {
    date, dayType: calendar.dayType, dayTypeLabel: DAY_TYPES[calendar.dayType], rule: calendar.rule, workflow: plan.key,
    stages: plan.stages.map((s) => ({ key: s.key, label: levelForKey(s.key).label, state: s.initial, emergencyApprover: Boolean(s.emergencyApprover) })),
  };
}

/** Drafts were never sent to anyone, so they can be deleted. */
export async function deleteDraft(actor, id) {
  const keys = await withTransaction(async (db) => {
    const { rows } = await db.query('SELECT status FROM outpass_requests WHERE id = $1 AND student_id = $2 FOR UPDATE', [id, actor.id]);
    if (!rows[0]) throw notFound();
    if (rows[0].status !== 'DRAFT') throw ApiError.conflict('Only drafts can be deleted.', 'INVALID_TRANSITION');
    const { rows: files } = await db.query('DELETE FROM outpass_attachments WHERE outpass_id = $1 RETURNING storage_key', [id]);
    await db.query('DELETE FROM outpass_requests WHERE id = $1', [id]);
    return files.map((row) => row.storage_key);
  });
  await discard(keys);
}

import { pool } from '../../config/db.js';
import { ROLES } from '../../constants/roles.js';
import { likePattern, pageMeta, pagination } from '../../utils/request.js';
import { dayEndSql, dayStartSql } from '../../utils/time.js';
import { IS_WARDEN_NOTICE, WARDEN_JOINS, WARDEN_STATUS_SQL, baseQuery, viewSql } from './outpass.access.js';
import { notFound } from './outpass.approvals.js';
import { LEVELS, STATUS_LABELS, levelForRole } from './outpass.constants.js';

/** Filters shared by lists, dashboards, analytics and reports. Dates refer to the submission date. */
export function filterSql(query, add) {
  const where = [];
  const equals = {
    typeId: 'o.outpass_type_id', departmentId: 'o.department_id', schoolId: 'o.school_id', hostelId: 'o.hostel_id', roomId: 'o.room_id',
    studentId: 'o.student_id', mentorId: 'o.mentor_id', hodId: 'o.hod_id', deanId: 'o.dean_id', wardenId: 'o.warden_id', documentStatus: 'o.document_status',
  };
  for (const [key, column] of Object.entries(equals)) if (query[key]) where.push(`${column} = ${add(query[key])}`);
  if (query.status?.length) where.push(`o.status::text = ANY(${add(query.status)}::text[])`);
  if (query.academicYear) where.push(`(o.snapshot->>'academicYear')::int = ${add(query.academicYear)}`);
  if (query.section) where.push(`o.snapshot->>'section' = ${add(query.section)}`);
  if (query.room) where.push(`o.snapshot->>'roomNumber' ILIKE ${add(likePattern(query.room))}`);
  if (query.from) where.push(`o.submitted_at >= ${dayStartSql(add(query.from))}`);
  if (query.to) where.push(`o.submitted_at < ${dayEndSql(add(query.to))}`);
  if (query.approvedFrom) where.push(`o.final_approved_at >= ${dayStartSql(add(query.approvedFrom))}`);
  if (query.approvedTo) where.push(`o.final_approved_at < ${dayEndSql(add(query.approvedTo))}`);
  if (query.search) {
    const p = add(likePattern(query.search));
    where.push(`(o.outpass_number ILIKE ${p} OR o.snapshot->>'studentName' ILIKE ${p} OR o.snapshot->>'registerNumber' ILIKE ${p} OR o.destination ILIKE ${p})`);
  }
  return where;
}

/** FROM + WHERE for everything `viewer` may see that matches `query`. */
export function scopedQuery(viewer, query, add) {
  const { from, where } = baseQuery(viewer, add);
  const view = query.view && viewSql(viewer, query.view);
  if (view) where.push(view);
  where.push(...filterSql(query, add));
  return { from, where: where.length ? `WHERE ${where.join(' AND ')}` : '' };
}

/** The warden notification shown for a request: the warden's own, otherwise the furthest along. */
function wardenLateral(viewer, add) {
  return `LEFT JOIN LATERAL (
    SELECT x.notification_id, ${WARDEN_STATUS_SQL} AS status, n.read_at, x.acknowledged_at, x.created_at, d.status AS email_status
      FROM outpass_notifications x ${WARDEN_JOINS}
     WHERE x.outpass_id = o.id AND ${IS_WARDEN_NOTICE} ${viewer.role === ROLES.WARDEN ? `AND x.recipient_id = ${add(viewer.id)}` : ''}
     ORDER BY x.acknowledged_at NULLS LAST, n.read_at NULLS LAST, x.id LIMIT 1) wn ON TRUE`;
}

const COLUMNS = `o.*, t.name AS type_name, t.code AS type_code,
  (SELECT json_agg(json_build_object('level', a.approval_level, 'role', a.approver_role, 'approverId', a.approver_id, 'name', a.approver_name, 'status', a.status,
          'remarks', a.remarks, 'receivedAt', a.received_at, 'actionAt', a.action_at, 'reassignedAt', a.reassigned_at) ORDER BY a.approval_level)
     FROM outpass_approvals a WHERE a.outpass_id = o.id) AS approvals,
  wn.notification_id AS warden_notification_id, wn.status AS warden_status, wn.read_at AS warden_read_at,
  wn.acknowledged_at AS warden_acknowledged_at, wn.created_at AS warden_notified_at, wn.email_status AS warden_email_status`;

export function toDto(row, viewer) {
  const s = row.snapshot ?? {};
  const isWarden = viewer.role === ROLES.WARDEN;
  // A stage that was never reached has nothing to show, and wardens don't need the approvers' remarks.
  const approvals = (row.approvals ?? []).map(({ approverId, ...a }) => ({ ...a, remarks: isWarden ? null : a.remarks, isMine: approverId === viewer.id }));
  const level = levelForRole(viewer.role);
  return {
    id: row.id,
    outpassNumber: row.outpass_number,
    previousOutpassId: row.previous_outpass_id,
    status: row.status,
    statusLabel: STATUS_LABELS[row.status],
    documentStatus: row.document_status,
    type: { id: row.outpass_type_id, name: s.typeName ?? row.type_name, code: row.type_code },
    student: {
      id: row.student_id, name: s.studentName ?? null, registerNumber: s.registerNumber ?? null, email: s.email ?? null, mobile: s.mobile ?? null,
      department: s.department ?? null, school: s.schoolName ?? null, academicYear: s.academicYear ?? null, section: s.section ?? null,
      hostel: s.hostelName ?? null, block: s.blockName ?? null, room: s.roomNumber ?? null,
    },
    warden: s.wardenName ?? null,
    reason: row.reason,
    destination: row.destination,
    exitAt: row.requested_exit_at,
    returnAt: row.requested_return_at,
    emergencyContact: row.emergency_contact,
    approvals,
    wardenNotification: row.warden_notification_id
      ? { id: row.warden_notification_id, status: row.warden_status, sentAt: row.warden_notified_at, readAt: row.warden_read_at, acknowledgedAt: row.warden_acknowledged_at, emailStatus: row.warden_email_status }
      : null,
    submittedAt: row.submitted_at,
    finalApprovedAt: row.final_approved_at,
    rejectedAt: row.rejected_at,
    cancelledAt: row.cancelled_at,
    cancelReason: row.cancel_reason,
    expiredAt: row.expired_at,
    revokedAt: row.revoked_at,
    revokeReason: row.revoke_reason,
    createdAt: row.created_at,
    can: {
      decide: Boolean(level && row.status === level.pending && approvals[level.level - 1]?.isMine && approvals[level.level - 1].status === 'PENDING'),
      edit: viewer.role === ROLES.STUDENT && row.status === 'DRAFT',
      cancel: viewer.role === ROLES.STUDENT && row.status.startsWith('PENDING_'),
      generate: viewer.role === ROLES.STUDENT && row.status === 'APPROVED' && row.document_status !== 'GENERATED' && new Date(row.requested_return_at) > new Date(),
      download: row.document_status === 'GENERATED' && ![...LEVELS.map((l) => l.role)].includes(viewer.role),
      revoke: viewer.role === ROLES.ADMIN && row.status === 'APPROVED',
      reassign: viewer.role === ROLES.ADMIN && row.status.startsWith('PENDING_'),
      acknowledge: isWarden && Boolean(row.warden_notification_id) && !row.warden_acknowledged_at,
    },
  };
}

export async function listOutpasses(viewer, query) {
  const page = pagination(query, 20);
  const params = [];
  const add = (value) => `$${params.push(value)}`;
  const { from, where } = scopedQuery(viewer, query, add);
  const warden = wardenLateral(viewer, add);
  const wardenStatus = { UNREAD: 'wn.notification_id IS NOT NULL AND wn.read_at IS NULL', ANY: 'wn.notification_id IS NOT NULL' }[query.wardenStatus];
  const wardenFilter = query.wardenStatus ? `${where ? 'AND' : 'WHERE'} ${wardenStatus ?? `wn.status = ${add(query.wardenStatus)}`}` : '';
  // Approval queues show the longest wait first, everything else the newest first.
  const order = query.view === 'pending' && levelForRole(viewer.role) ? 'mine.received_at, o.id' : 'COALESCE(o.submitted_at, o.created_at) DESC, o.id DESC';
  const { rows } = await pool.query(
    `SELECT ${COLUMNS}, count(*) OVER () AS total_count FROM ${from} ${warden} ${where} ${wardenFilter}
      ORDER BY ${order} LIMIT ${add(page.pageSize)} OFFSET ${add(page.offset)}`,
    params,
  );
  return { items: rows.map((row) => toDto(row, viewer)), meta: pageMeta(page, rows[0]?.total_count ?? 0) };
}

/** The raw row if the viewer may see it, else 404. */
export async function requireVisible(viewer, id, db = pool) {
  const params = [];
  const add = (value) => `$${params.push(value)}`;
  const { from, where } = baseQuery(viewer, add);
  const warden = wardenLateral(viewer, add);
  const { rows } = await db.query(`SELECT ${COLUMNS} FROM ${from} ${warden} WHERE ${[...where, `o.id = ${add(id)}`].join(' AND ')}`, params);
  if (!rows[0]) throw notFound();
  return rows[0];
}

export async function getOutpass(viewer, id) {
  const row = await requireVisible(viewer, id);
  const isWarden = viewer.role === ROLES.WARDEN;
  const [attachments, documents] = await Promise.all([
    // Supporting documents (e.g. medical papers) are for the approvers, not the warden.
    isWarden ? { rows: [] } : pool.query('SELECT id, original_name, mime_type, size_bytes, created_at FROM outpass_attachments WHERE outpass_id = $1 ORDER BY id', [id]),
    pool.query('SELECT document_reference, file_name, file_size, document_version, generated_at FROM outpass_documents WHERE outpass_id = $1 ORDER BY document_version DESC LIMIT 1', [id]),
  ]);
  const doc = documents.rows[0];
  return {
    ...toDto(row, viewer),
    attachments: attachments.rows.map((a) => ({ id: a.id, name: a.original_name, mimeType: a.mime_type, size: a.size_bytes, createdAt: a.created_at })),
    document: doc ? { reference: doc.document_reference, fileName: doc.file_name, size: doc.file_size, version: doc.document_version, generatedAt: doc.generated_at } : null,
    timeline: timelineOf(isWarden ? { ...row, approvals: row.approvals.map((a) => ({ ...a, remarks: null })) } : row, doc),
    history: viewer.role === ROLES.STUDENT ? [] : await previousOutpasses(viewer, row),
  };
}

/** The same student's earlier applications, so an approver can judge the request in context. */
async function previousOutpasses(viewer, row) {
  const params = [row.student_id, row.id];
  const { rows } = await pool.query(
    `SELECT o.id, o.outpass_number, o.status, o.requested_exit_at, o.requested_return_at, t.name AS type_name
       FROM outpass_requests o JOIN outpass_types t ON t.id = o.outpass_type_id
      WHERE o.student_id = $1 AND o.id <> $2 AND o.status <> 'DRAFT' ${viewer.role === ROLES.WARDEN ? 'AND o.final_approved_at IS NOT NULL' : ''}
      ORDER BY o.submitted_at DESC LIMIT 10`,
    params,
  );
  return rows.map((r) => ({
    id: r.id, outpassNumber: r.outpass_number, type: r.type_name, status: r.status, statusLabel: STATUS_LABELS[r.status], exitAt: r.requested_exit_at, returnAt: r.requested_return_at,
  }));
}

/** Submitted → Mentor → HOD → Dean → Warden informed → Outpass generated. */
export function timelineOf(row, doc) {
  const approvals = row.approvals ?? [];
  const final = Boolean(row.final_approved_at);
  const ended = ['CANCELLED', 'REVOKED', 'EXPIRED'].includes(row.status);
  return [
    { key: 'submitted', label: 'Application submitted', state: row.submitted_at ? 'done' : 'current', at: row.submitted_at, name: row.snapshot?.studentName ?? null },
    ...LEVELS.map((level) => {
      const a = approvals[level.level - 1];
      const state = { APPROVED: 'done', REJECTED: 'rejected', PENDING: 'current', CLOSED: 'skipped' }[a?.status] ?? 'waiting';
      return { key: level.role, label: `${level.label} approval`, state, at: a?.action_at ?? a?.actionAt ?? null, name: a?.name ?? null, remarks: a?.remarks ?? null };
    }),
    {
      key: 'warden', label: 'Hostel Warden informed', informational: true,
      state: row.warden_notification_id ? 'done' : final ? 'failed' : row.status.startsWith('PENDING_') || row.status === 'DRAFT' ? 'waiting' : 'skipped',
      at: row.warden_notified_at ?? null, name: row.snapshot?.wardenName ?? null, acknowledgedAt: row.warden_acknowledged_at ?? null,
    },
    {
      key: 'document', label: 'Outpass generated',
      state: doc ? 'done' : row.document_status === 'FAILED' ? 'failed' : row.status === 'APPROVED' ? 'current' : final || ended || row.status.startsWith('REJECTED') ? 'skipped' : 'waiting',
      at: doc?.generated_at ?? null,
    },
    ...(row.status === 'CANCELLED' ? [{ key: 'cancelled', label: 'Cancelled by the student', state: 'rejected', at: row.cancelled_at, remarks: row.cancel_reason }] : []),
    ...(row.status === 'REVOKED' ? [{ key: 'revoked', label: 'Revoked by the administrator', state: 'rejected', at: row.revoked_at, remarks: row.revoke_reason }] : []),
    ...(row.status === 'EXPIRED' ? [{ key: 'expired', label: 'Validity period ended', state: 'done', at: row.expired_at }] : []),
  ];
}

// ─── Students the viewer is responsible for ─────────────────────────────────

/** Students mapped to this mentor / HOD / dean, living in this warden's hostels, or (admin) all. */
export function studentBase(viewer, add, scopeSql) {
  const level = levelForRole(viewer.role);
  if (level) return `v.${level.column} = ${add(viewer.id)}`;
  if (viewer.role === ROLES.ADMIN) return 'TRUE';
  return scopeSql ?? 'FALSE';
}

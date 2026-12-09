import { pool } from '../../config/db.js';
import { complaintCounts } from '../dashboard/manage.dashboard.service.js';
import { ROLES } from '../../constants/roles.js';
import { studentScopeSql } from '../access/scope.js';
import { likePattern, pageMeta, pagination } from '../../utils/request.js';
import { addDaysIso, localSql, todayIso } from '../../utils/time.js';
import { IS_WARDEN_NOTICE, WARDEN_JOINS, WARDEN_STATUS_SQL, WARDEN_VISIBLE_SQL, viewSql } from './outpass.access.js';
import { LEVELS, STATUS_LABELS, levelForRole } from './outpass.constants.js';
import { listOutpasses, scopedQuery, studentBase } from './outpass.query.js';

/** Counts, lists of students and analytics. All built on the same visibility rule as the lists. */

const collector = () => {
  const params = [];
  return { params, add: (value) => `$${params.push(value)}` };
};
const hours = (expression) => `round((avg(EXTRACT(EPOCH FROM (${expression}))) / 3600)::numeric, 1)`;
const PROCESSING = 'o.final_approved_at - o.submitted_at';
const tally = (viewer) => `count(*) AS total, count(*) FILTER (WHERE ${viewSql(viewer, 'approved')}) AS approved,
  count(*) FILTER (WHERE ${viewSql(viewer, 'rejected')}) AS rejected, count(*) FILTER (WHERE ${viewSql(viewer, 'pending')}) AS pending,
  ${hours(PROCESSING)} AS avg_hours`;
const tallyDto = (row) => ({
  name: row.name, id: row.id ?? null, total: row.total, approved: row.approved, rejected: row.rejected, pending: row.pending, avgHours: row.avg_hours,
  approvalRate: row.approved + row.rejected ? Math.round((row.approved / (row.approved + row.rejected)) * 100) : null,
});

/** Headline numbers. `pendingMentor` etc. are statuses; approved/rejected/pending are the viewer's own decisions for approvers. */
export async function summary(viewer, query = {}) {
  const { params, add } = collector();
  const { from, where } = scopedQuery(viewer, query, add);
  const status = (value) => `count(*) FILTER (WHERE o.status = '${value}')`;
  const { rows: [row] } = await pool.query(
    `SELECT ${tally(viewer)}, count(*) FILTER (WHERE o.document_status = 'GENERATED') AS generated,
            ${status('PENDING_MENTOR')} AS pending_mentor, ${status('PENDING_HOD')} AS pending_hod, ${status('PENDING_AD')} AS pending_ad, ${status('PENDING_DEAN')} AS pending_dean, ${status('PENDING_EMERGENCY_APPROVAL')} AS pending_emergency, ${status('PENDING_WARDEN')} AS pending_warden,
            count(*) FILTER (WHERE o.request_type = 'EMERGENCY') AS emergency, count(*) FILTER (WHERE o.day_type = 'HOLIDAY') AS holiday, count(*) FILTER (WHERE o.day_type = 'WORKING_DAY') AS working,
            ${status('CANCELLED')} AS cancelled, ${status('EXPIRED')} AS expired, ${status('REVOKED')} AS revoked,
            count(*) FILTER (WHERE EXISTS (SELECT 1 FROM outpass_notifications x WHERE x.outpass_id = o.id AND ${IS_WARDEN_NOTICE})) AS warden_notified
            ${levelForRole(viewer.role) ? `, count(*) FILTER (WHERE ${viewSql(viewer, 'forwarded')}) AS forwarded, ${hours('mine.action_at - mine.received_at')} AS own_hours` : ''}
       FROM ${from} ${where}`,
    params,
  );
  return {
    total: row.total, pending: row.pending, approved: row.approved, rejected: row.rejected, generated: row.generated,
    pendingMentor: row.pending_mentor, pendingHod: row.pending_hod, pendingAd: row.pending_ad, pendingDean: row.pending_dean, pendingEmergency: row.pending_emergency, pendingWarden: row.pending_warden,
    emergency: row.emergency, holiday: row.holiday, working: row.working,
    cancelled: row.cancelled, expired: row.expired, revoked: row.revoked, wardenNotified: row.warden_notified,
    forwarded: row.forwarded ?? null, avgHours: row.avg_hours, avgDecisionHours: row.own_hours ?? null,
  };
}

const countList = async (viewer, query) => (await listOutpasses(viewer, { ...query, pageSize: 1 })).meta.total;

export async function dashboard(viewer) {
  const today = todayIso();
  const base = { today, summary: await summary(viewer, viewer.role === ROLES.STUDENT ? { view: 'submitted' } : {}) };
  const isLevel = Boolean(levelForRole(viewer.role));
  if (viewer.role !== ROLES.STUDENT) base.students = (await listStudents(viewer, { pageSize: 1 })).meta.total;
  if (viewer.role === ROLES.DEAN) {
    base.departments = (await listDepartments(viewer)).length;
    base.approvedToday = await countList(viewer, { view: 'approved', approvedFrom: today, approvedTo: today });
  }
  if (viewer.role === ROLES.WARDEN) {
    const since = addDaysIso(today, -6);
    base.newSince = since;
    [base.newlyApproved, base.unread, base.acknowledged, base.upcoming, base.validNow] = await Promise.all([
      countList(viewer, { view: 'approved', approvedFrom: since }), countList(viewer, { wardenStatus: 'UNREAD' }),
      countList(viewer, { wardenStatus: 'ACKNOWLEDGED' }), countList(viewer, { view: 'upcoming' }), countList(viewer, { view: 'valid' }),
    ]);
    base.complaints = await complaintCounts(viewer.scope);
  }
  base.recent = (await listOutpasses(viewer, { view: isLevel ? 'pending' : viewer.role === ROLES.STUDENT ? 'submitted' : undefined, pageSize: 5 })).items;
  return base;
}

// ─── Students and departments ───────────────────────────────────────────────

/** Active students the viewer is responsible for, with their approval authorities. */
export async function listStudents(viewer, query) {
  const page = pagination(query, 20);
  const { params, add } = collector();
  const scope = viewer.scope ? studentScopeSql(viewer.scope, add, { hostel: 'v.hostel_id', block: 'v.block_id' }) : null;
  const where = ['v.user_active', studentBase(viewer, add, scope)];
  for (const [key, column] of Object.entries({ departmentId: 'v.department_id', schoolId: 'v.school_id', academicYear: 'v.academic_year', section: 'v.section', hostelId: 'v.hostel_id' })) {
    if (query[key]) where.push(`${column} = ${add(query[key])}`);
  }
  if (query.incomplete) where.push('num_nulls(v.department_id, v.room_id, v.mentor_id, v.hod_id, v.dean_id, v.warden_id) > 0');
  if (query.search) {
    const p = add(likePattern(query.search));
    where.push(`(v.full_name ILIKE ${p} OR v.register_number ILIKE ${p} OR v.room_number ILIKE ${p})`);
  }
  // Wardens only learn about applications that reached their stage.
  const visible = viewer.role === ROLES.WARDEN ? WARDEN_VISIBLE_SQL : "o.status <> 'DRAFT'";
  const { rows } = await pool.query(
    `SELECT v.*, m.full_name AS mentor_name, hd.full_name AS hod_name, dn.full_name AS dean_name, w.full_name AS warden_name, x.applications, x.approved, x.last_exit,
            count(*) OVER () AS total_count
       FROM student_outpass_authorities v
       LEFT JOIN users m ON m.id = v.mentor_id LEFT JOIN users hd ON hd.id = v.hod_id LEFT JOIN users dn ON dn.id = v.dean_id LEFT JOIN users w ON w.id = v.warden_id
       LEFT JOIN LATERAL (SELECT count(*) AS applications, count(*) FILTER (WHERE o.final_approved_at IS NOT NULL) AS approved,
                                 max(o.requested_exit_at) FILTER (WHERE o.final_approved_at IS NOT NULL) AS last_exit
                            FROM outpass_requests o WHERE o.student_id = v.student_id AND ${visible}) x ON TRUE
      WHERE ${where.join(' AND ')} ORDER BY v.full_name, v.student_id LIMIT ${add(page.pageSize)} OFFSET ${add(page.offset)}`,
    params,
  );
  return {
    items: rows.map((r) => ({
      id: r.student_id, name: r.full_name, registerNumber: r.register_number, email: r.email, mobile: r.mobile, department: r.department, school: r.school_name,
      academicYear: r.academic_year, section: r.section, hostel: r.hostel_name, block: r.block_name, room: r.room_number,
      mentor: r.mentor_name, mentorSource: r.mentor_source, hod: r.hod_name, dean: r.dean_name, warden: r.warden_name,
      applications: r.applications, approvedOutpasses: r.approved, lastAuthorizedExit: r.last_exit,
    })),
    meta: pageMeta(page, rows[0]?.total_count ?? 0),
  };
}

/** Departments in a dean's (or, for the administrator, every) academic scope. */
export async function listDepartments(viewer) {
  const { params, add } = collector();
  const dean = 'COALESCE(d1.dean_id, d2.dean_id)';
  const { rows } = await pool.query(
    `SELECT ad.id, ad.name, ad.code, sc.name AS school, hu.full_name AS hod, x.*, (SELECT count(*) FROM student_outpass_authorities v WHERE v.department_id = ad.id AND v.user_active) AS students
       FROM academic_departments ad
       LEFT JOIN schools sc ON sc.id = ad.school_id AND sc.deleted_at IS NULL
       LEFT JOIN dean_assignments d1 ON d1.school_id = sc.id AND d1.ended_at IS NULL
       LEFT JOIN dean_assignments d2 ON d2.school_id IS NULL AND d2.ended_at IS NULL
       LEFT JOIN hod_assignments ha ON ha.department_id = ad.id AND ha.ended_at IS NULL LEFT JOIN users hu ON hu.id = ha.hod_id
       LEFT JOIN LATERAL (
         SELECT count(*) AS total, count(*) FILTER (WHERE a.status = 'PENDING') AS pending, count(*) FILTER (WHERE a.status = 'APPROVED') AS approved,
                count(*) FILTER (WHERE a.status = 'REJECTED') AS rejected
           FROM outpass_requests o JOIN outpass_approvals a ON a.outpass_id = o.id AND a.approval_level = 4 AND a.received_at IS NOT NULL
          WHERE o.department_id = ad.id ${viewer.role === ROLES.DEAN ? `AND a.approver_id = ${add(viewer.id)}` : ''}) x ON TRUE
      WHERE ad.deleted_at IS NULL ${viewer.role === ROLES.DEAN ? `AND ${dean} = ${add(viewer.id)}` : ''} ORDER BY sc.name NULLS LAST, ad.name`,
    params,
  );
  return rows;
}

// ─── Analytics ──────────────────────────────────────────────────────────────

export async function analytics(viewer, query) {
  const run = async (build) => {
    const { params, add } = collector();
    const { from, where } = scopedQuery(viewer, query, add);
    return (await pool.query(build(from, where), params)).rows;
  };
  const grouped = (id, name, join = '') => run((from, where) => `SELECT ${id} AS id, ${name} AS name, ${tally(viewer)} FROM ${from} ${join} ${where} GROUP BY 1, 2 ORDER BY total DESC, name`);
  const and = (where, condition) => `${where ? `${where} AND` : 'WHERE'} ${condition}`;
  const month = `to_char(${localSql('o.submitted_at')}, 'YYYY-MM')`;

  const [totals, byDepartment, bySchool, byHostel, byType, statuses, monthly, stages, approvers, warden, documents] = await Promise.all([
    summary(viewer, query),
    grouped('o.department_id', "o.snapshot->>'department'"),
    grouped('o.school_id', "COALESCE(o.snapshot->>'schoolName', 'No school')"),
    grouped('o.hostel_id', "o.snapshot->>'hostelName'"),
    grouped('o.outpass_type_id', 't.name'),
    run((from, where) => `SELECT o.status, count(*) AS total FROM ${from} ${and(where, "o.status <> 'DRAFT'")} GROUP BY 1 ORDER BY 2 DESC`),
    run((from, where) => `SELECT ${month} AS name, ${tally(viewer)} FROM ${from} ${and(where, 'o.submitted_at IS NOT NULL')} GROUP BY 1 ORDER BY 1`),
    run((from, where) => `SELECT a.approval_level AS level, count(a.action_at) AS decided, count(*) FILTER (WHERE a.status = 'PENDING') AS pending, ${hours('a.action_at - a.received_at')} AS avg_hours
                            FROM ${from} JOIN outpass_approvals a ON a.outpass_id = o.id ${where} GROUP BY 1 ORDER BY 1`),
    viewer.role === ROLES.ADMIN
      ? run((from, where) => `SELECT a.approval_level AS level, a.approver_id AS id, max(a.approver_name) AS name, count(*) AS total, count(*) FILTER (WHERE a.status = 'APPROVED') AS approved,
                                     count(*) FILTER (WHERE a.status = 'REJECTED') AS rejected, count(*) FILTER (WHERE a.status = 'PENDING') AS pending, ${hours('a.action_at - a.received_at')} AS avg_hours
                                FROM ${from} JOIN outpass_approvals a ON a.outpass_id = o.id ${and(where, 'a.received_at IS NOT NULL')} GROUP BY 1, 2 ORDER BY 1, total DESC, name`)
      : [],
    run((from, where) => `SELECT ${WARDEN_STATUS_SQL} AS status, count(*) AS total, ${hours('x.acknowledged_at - x.created_at')} AS ack_hours
                            FROM ${from} JOIN outpass_notifications x ON x.outpass_id = o.id AND ${IS_WARDEN_NOTICE}
                                 ${viewer.role === ROLES.WARDEN ? `AND x.recipient_id = ${Number(viewer.id)}` : ''} ${WARDEN_JOINS} ${where} GROUP BY 1`),
    run((from, where) => `SELECT o.document_status AS status, count(*) AS total FROM ${from} ${and(where, 'o.final_approved_at IS NOT NULL')} GROUP BY 1`),
  ]);
  return {
    summary: totals,
    byDepartment: byDepartment.map(tallyDto),
    bySchool: bySchool.map(tallyDto),
    byHostel: byHostel.map(tallyDto),
    byType: byType.map(tallyDto),
    statuses: statuses.map((r) => ({ status: r.status, label: STATUS_LABELS[r.status], total: r.total })),
    monthly: monthly.map(tallyDto),
    stages: stages.map((r) => ({ level: LEVELS[r.level - 1].label, decided: r.decided, pending: r.pending, avgHours: r.avg_hours })),
    approvers: approvers.map((r) => ({ ...tallyDto(r), level: LEVELS[r.level - 1].label })),
    // Acknowledging is informational; its time is never part of the approval time.
    wardenNotifications: warden.map((r) => ({ status: r.status, total: r.total, avgAcknowledgeHours: r.ack_hours })),
    documents: documents.map((r) => ({ status: r.status, total: r.total })),
  };
}

/** Choices for the filter bar, limited to what the viewer can see. */
export async function filterOptions(viewer) {
  const { params, add } = collector();
  const { from, where } = scopedQuery(viewer, {}, add);
  const pick = (id, name) => `(SELECT COALESCE(json_agg(DISTINCT jsonb_build_object('id', ${id}, 'name', ${name})), '[]') FROM seen WHERE ${id} IS NOT NULL)`;
  const { rows: [row] } = await pool.query(
    `WITH seen AS (SELECT o.*, t.name AS type_name, o.snapshot->>'department' AS d, o.snapshot->>'schoolName' AS sc, o.snapshot->>'hostelName' AS h, o.snapshot->>'section' AS sec,
                          o.snapshot->>'mentorName' AS mn, o.snapshot->>'hodName' AS hn, o.snapshot->>'deanName' AS dn, o.snapshot->>'wardenName' AS wn FROM ${from} ${where})
     SELECT ${pick('department_id', 'd')} AS departments, ${pick('school_id', 'sc')} AS schools, ${pick('hostel_id', 'h')} AS hostels, ${pick('mentor_id', 'mn')} AS mentors,
            ${pick('hod_id', 'hn')} AS hods, ${pick('dean_id', 'dn')} AS deans, ${pick('warden_id', 'wn')} AS wardens,
            (SELECT COALESCE(json_agg(DISTINCT sec), '[]') FROM seen WHERE sec IS NOT NULL) AS sections,
            (SELECT COALESCE(json_agg(json_build_object('id', id, 'name', name) ORDER BY display_order), '[]') FROM outpass_types) AS types`,
    params,
  );
  // A renamed department or person appears once, under one of its names.
  const unique = (items) => [...new Map(items.map((item) => [item.id, item])).values()].sort((a, b) => String(a.name).localeCompare(String(b.name)));
  return { ...Object.fromEntries(['departments', 'schools', 'hostels', 'mentors', 'hods', 'deans', 'wardens'].map((key) => [key, unique(row[key])])), types: row.types, sections: row.sections.sort() };
}

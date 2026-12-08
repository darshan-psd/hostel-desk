import { pool } from '../../config/db.js';
import { FILTER_GROUPS, TERMINAL_STATUSES } from '../../constants/complaints.js';
import { likePattern } from '../../utils/request.js';
import { complaintScopeSql } from '../access/scope.js';
import { dayEndSql, dayStartSql } from '../../utils/time.js';

const SORTS = {
  newest: 'c.created_at DESC, c.id DESC',
  oldest: 'c.created_at ASC, c.id ASC',
  priority: `CASE c.priority WHEN 'emergency' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, c.created_at DESC`,
  due: 'c.due_at ASC NULLS LAST, c.id',
  updated: 'c.status_changed_at DESC, c.id DESC',
  activity: 'c.last_activity_at DESC, c.id DESC',
  escalation: 'c.escalation_level DESC, c.last_activity_at DESC',
};

const TERMINAL_SQL = `(${TERMINAL_STATUSES.map((status) => `'${status}'`).join(', ')})`;

/**
 * One query for every complaint list in the app (admin, student, staff),
 * with the caller's scope always applied server-side.
 *
 * @param {{
 *   scope: { studentId?: number, staffId?: number, staffView?: 'assigned'|'in_progress'|'active'|'completed',
 *            access?: import('../access/scope.js').Scope },
 *   filters: { search?, status?: string[], group?, priority?: string[], categoryId?, problemId?, staffId?,
 *              hostelId?, blockId?, floorId?, roomId?, workedById?, from?, to?, overdue?: boolean, unassigned?: boolean },
 *   sort?: keyof SORTS, limit: number, offset: number
 * }} options
 */
export async function listComplaints({ scope = {}, filters = {}, sort = 'newest', limit, offset }) {
  const where = ['c.deleted_at IS NULL'];
  const params = [];
  const add = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  // ── Scope (who is asking) ──
  let staffParam = null;
  if (scope.studentId) where.push(`c.student_id = ${add(scope.studentId)}`);
  if (scope.staffId) {
    staffParam = add(scope.staffId);
    const views = {
      assigned: `ca.staff_id = ${staffParam} AND c.status IN ('assigned', 'accepted')`,
      in_progress: `ca.staff_id = ${staffParam} AND c.status = 'in_progress'`,
      active: `ca.staff_id = ${staffParam} AND c.status NOT IN ${TERMINAL_SQL}`,
      completed: `EXISTS (SELECT 1 FROM complaint_assignments x
                           WHERE x.complaint_id = c.id AND x.staff_id = ${staffParam} AND x.completed_at IS NOT NULL)`,
    };
    where.push(views[scope.staffView] ?? views.active);
  }

  // Management scope (warden hostels, estate-manager departments, supervisor's complaints).
  const accessSql = complaintScopeSql(scope.access, add);
  if (accessSql) where.push(accessSql);

  // ── Filters ──
  const statuses = new Set(filters.status ?? []);
  if (filters.group && FILTER_GROUPS[filters.group]) {
    const groupStatuses = FILTER_GROUPS[filters.group];
    if (statuses.size) {
      for (const status of [...statuses]) if (!groupStatuses.includes(status)) statuses.delete(status);
      if (!statuses.size) statuses.add('__none__');
    } else {
      groupStatuses.forEach((status) => statuses.add(status));
    }
  }
  if (statuses.size) where.push(`c.status = ANY(${add([...statuses])}::text[])`);
  if (filters.priority?.length) where.push(`c.priority = ANY(${add(filters.priority)}::text[])`);
  if (filters.categoryId) where.push(`c.category_id = ${add(filters.categoryId)}`);
  if (filters.problemId) where.push(`c.problem_id = ${add(filters.problemId)}`);
  if (filters.staffId) where.push(`ca.staff_id = ${add(filters.staffId)}`);
  // Anyone who was ever assigned, as the analytics staff filter counts it (staffId is the current assignee only).
  if (filters.workedById) {
    where.push(`EXISTS (SELECT 1 FROM complaint_assignments wa WHERE wa.complaint_id = c.id AND wa.staff_id = ${add(filters.workedById)})`);
  }
  if (filters.unassigned) where.push('ca.id IS NULL');
  if (filters.hostelId) where.push(`h.id = ${add(filters.hostelId)}`);
  if (filters.blockId) where.push(`b.id = ${add(filters.blockId)}`);
  if (filters.floorId) where.push(`r.floor_id = ${add(filters.floorId)}`);
  if (filters.roomId) where.push(`r.id = ${add(filters.roomId)}`);
  if (filters.departmentId) where.push(`c.department_id = ${add(filters.departmentId)}`);
  if (filters.supervisorId) where.push(`c.supervisor_id = ${add(filters.supervisorId)}`);
  if (filters.stateClassificationId) where.push(`c.state_classification_id = ${add(filters.stateClassificationId)}`);
  if (filters.escalated) where.push('c.escalation_level > 0');
  if (filters.reopened) where.push('c.reopen_count > 0');
  // A deactivated supervisor can't act on the complaint, so it counts as having none.
  if (filters.noSupervisor) where.push('spu.is_active IS NOT TRUE');
  if (filters.maintenanceOnly) where.push('(d.id IS NULL OR d.is_maintenance)');
  if (filters.departmentKind?.length) where.push(`d.kind = ANY(${add(filters.departmentKind)}::text[])`);
  if (filters.from) where.push(`c.created_at >= ${dayStartSql(add(filters.from))}`);
  if (filters.to) where.push(`c.created_at < ${dayEndSql(add(filters.to))}`);
  if (filters.overdue) where.push(`c.due_at < now() AND c.status NOT IN ${TERMINAL_SQL}`);
  if (filters.search) {
    const p = add(likePattern(filters.search));
    where.push(`(c.ticket_id ILIKE ${p} OR su.full_name ILIKE ${p} OR s.register_number ILIKE ${p}
                 OR h.name ILIKE ${p} OR h.code ILIKE ${p} OR b.name ILIKE ${p} OR r.room_number ILIKE ${p}
                 OR c.problem_title ILIKE ${p} OR c.custom_problem ILIKE ${p} OR c.category_name ILIKE ${p})`);
  }

  const myCompleted = staffParam
    ? `, (SELECT max(x.completed_at) FROM complaint_assignments x WHERE x.complaint_id = c.id AND x.staff_id = ${staffParam}) AS my_completed_at`
    : '';

  const { rows } = await pool.query(
    `SELECT c.id, c.ticket_id, c.category_name, cc.icon AS category_icon, c.problem_title, c.custom_problem,
            c.priority, c.status, c.created_at, c.status_changed_at, c.due_at, c.resolved_at, c.reopen_count,
            (c.due_at < now() AND c.status NOT IN ${TERMINAL_SQL}) AS is_overdue,
            su.id AS student_id, su.full_name AS student_name, s.register_number,
            h.id AS hostel_id, h.name AS hostel_name, h.code AS hostel_code,
            b.id AS block_id, b.name AS block_name, b.code AS block_code,
            r.id AS room_id, r.room_number,
            ca.staff_id, stu.full_name AS staff_name, ca.assigned_at,
            c.department_id, d.name AS department_name, c.supervisor_id, spu.full_name AS supervisor_name, spu.is_active AS supervisor_active,
            c.escalation_level, c.last_activity_at, c.last_reopened_at, c.state_classification_name
            ${myCompleted},
            count(*) OVER () AS total_count
       FROM complaints c
       JOIN complaint_categories cc ON cc.id = c.category_id
       JOIN students s ON s.user_id = c.student_id
       JOIN users su   ON su.id = c.student_id
       JOIN rooms r    ON r.id = c.room_id
       JOIN blocks b   ON b.id = r.block_id
       JOIN hostels h  ON h.id = b.hostel_id
       LEFT JOIN complaint_assignments ca ON ca.complaint_id = c.id AND ca.ended_at IS NULL
       LEFT JOIN users stu ON stu.id = ca.staff_id
       LEFT JOIN departments d ON d.id = c.department_id
       LEFT JOIN users spu ON spu.id = c.supervisor_id
      WHERE ${where.join(' AND ')}
      ORDER BY ${SORTS[sort] ?? SORTS.newest}
      LIMIT ${add(limit)} OFFSET ${add(offset)}`,
    params,
  );
  return { rows, total: rows[0]?.total_count ?? 0 };
}

export const LIST_SORTS = Object.keys(SORTS);

import { pool } from '../../config/db.js';
import { studentScopeSql } from '../access/scope.js';
import { ROSTER_UNREGISTERED } from '../student-import/import.validate.js';
import { DIRECTORY_CTE } from '../students/students.directory.service.js';
import { COMPLAINT_FROM, bounds, complaintWhere, normalizeFilters, params } from './analytics.filters.js';

/**
 * Student analytics for the Reports module. Aggregates only: no names, emails
 * or phone numbers leave this function, so it is safe for scheduled emails.
 * Student counts describe the current state (within the location filters);
 * "new students", registrations and complaints are counted in the period.
 */

const granularity = ({ start, end }) => {
  const days = (Date.parse(end) - Date.parse(start)) / 86_400_000 + 1;
  return days <= 31 ? 'day' : days <= 183 ? 'week' : 'month';
};
const num = (row) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v === null ? null : Number.isNaN(Number(v)) ? v : Number(v)]));
const pct = (cur, prev) => (prev ? Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10 : null);

function locationWhere(filters, scope, add) {
  const where = [];
  if (filters.hostelId) where.push(`dir.hostel_id = ${add(filters.hostelId)}`);
  if (filters.blockId) where.push(`dir.block_id = ${add(filters.blockId)}`);
  if (filters.floorId) where.push(`dir.floor_id = ${add(filters.floorId)}`);
  if (filters.roomId) where.push(`dir.room_id = ${add(filters.roomId)}`);
  const scoped = studentScopeSql(scope, add, { hostel: 'dir.hostel_id', block: 'dir.block_id' });
  if (scoped) where.push(scoped);
  return where.length ? `WHERE ${where.join(' AND ')}` : '';
}

const GROUP_LABELS = {
  status: { active: 'Active', inactive: 'Inactive', suspended: 'Suspended', deactivated: 'Deactivated', awaiting_registration: 'Awaiting registration' },
  source: { qr: 'QR registration', excel: 'Excel import', manual: 'Manual', roster: 'College roster' },
};

export async function getStudentAnalytics(rawQuery, scope) {
  const filters = normalizeFilters(rawQuery);
  const { period, previous } = filters;
  const g = granularity(period);

  // Directory-based counts.
  const d = params();
  const dWhere = locationWhere(filters, scope, d.add);
  const db = bounds(period, d.add);
  const dp = bounds(previous, d.add);
  const counts = pool.query(
    `WITH ${DIRECTORY_CTE}, sel AS (SELECT * FROM dir ${dWhere})
     SELECT count(*) AS total,
            count(*) FILTER (WHERE kind = 'account') AS registered,
            count(*) FILTER (WHERE account_status = 'active') AS active,
            count(*) FILTER (WHERE account_status IN ('inactive', 'suspended', 'deactivated')) AS inactive,
            count(*) FILTER (WHERE account_status = 'awaiting_registration') AS awaiting,
            count(*) FILTER (WHERE room_id IS NOT NULL) AS with_room,
            count(*) FILTER (WHERE room_id IS NULL AND account_status IN ('active', 'awaiting_registration')) AS without_room,
            count(*) FILTER (WHERE complaint_restricted) AS restricted,
            count(*) FILTER (WHERE academic_status = 'graduated') AS graduated,
            count(*) FILTER (WHERE source = 'excel') AS excel,
            count(*) FILTER (WHERE source = 'qr') AS qr,
            count(*) FILTER (WHERE source = 'manual') AS manual,
            count(*) FILTER (WHERE source = 'roster') AS roster,
            count(*) FILTER (WHERE created_at >= ${db.t0} AND created_at < ${db.t1}) AS new_in_period,
            count(*) FILTER (WHERE created_at >= ${dp.t0} AND created_at < ${dp.t1}) AS new_previous
       FROM sel`,
    d.values,
  );

  const h = params();
  const hWhere = locationWhere(filters, scope, h.add);
  const byGroup = pool.query(
    `WITH ${DIRECTORY_CTE}, sel AS (SELECT * FROM dir ${hWhere})
     SELECT 'hostel' AS dim, COALESCE(hostel_code, 'No room') AS key, COALESCE(hostel_name, 'No room') AS label,
            count(*) AS value, count(*) FILTER (WHERE kind = 'account') AS registered, count(*) FILTER (WHERE kind = 'roster') AS awaiting
       FROM sel GROUP BY 2, 3
     UNION ALL SELECT 'department', department, department, count(*), count(*) FILTER (WHERE kind = 'account'), count(*) FILTER (WHERE kind = 'roster') FROM sel GROUP BY 2, 3
     UNION ALL SELECT 'year', academic_year::text, academic_year::text, count(*), count(*) FILTER (WHERE kind = 'account'), count(*) FILTER (WHERE kind = 'roster') FROM sel GROUP BY 2, 3
     UNION ALL SELECT 'status', account_status, account_status, count(*), 0, 0 FROM sel GROUP BY 2, 3
     UNION ALL SELECT 'source', source, source, count(*), 0, 0 FROM sel GROUP BY 2, 3`,
    h.values,
  );

  // Registration trend: accounts created (QR registration) and roster entries added (manual / Excel) per bucket.
  const r = params();
  const rWhere = locationWhere(filters, scope, r.add);
  const rb = bounds(period, r.add);
  const registrations = pool.query(
    `WITH ${DIRECTORY_CTE}, sel AS (SELECT * FROM dir ${rWhere}),
       series AS (SELECT generate_series(date_trunc('${g}', ${r.add(period.start)}::date), date_trunc('${g}', ${r.add(period.end)}::date), interval '1 ${g}')::date AS bucket),
       acc AS (SELECT date_trunc('${g}', created_at AT TIME ZONE ${rb.tz})::date AS bucket, count(*) AS n FROM sel
                WHERE kind = 'account' AND created_at >= ${rb.t0} AND created_at < ${rb.t1} GROUP BY 1),
       ros AS (SELECT date_trunc('${g}', sr.created_at AT TIME ZONE ${rb.tz})::date AS bucket, count(*) AS n
                 FROM student_registry sr WHERE sr.source IN ('manual', 'excel') AND sr.created_at >= ${rb.t0} AND sr.created_at < ${rb.t1}
                  AND sr.register_number IN (SELECT register_number FROM sel) GROUP BY 1)
     SELECT to_char(s.bucket, 'YYYY-MM-DD') AS bucket, COALESCE(acc.n, 0)::int AS registered, COALESCE(ros.n, 0)::int AS added
       FROM series s LEFT JOIN acc ON acc.bucket = s.bucket LEFT JOIN ros ON ros.bucket = s.bucket ORDER BY s.bucket`,
    r.values,
  );

  // Occupancy per hostel: beds, occupants, reservations (roster entries with a room).
  const o = params();
  const oConds = ['h.deleted_at IS NULL', 'h.is_active'];
  if (filters.hostelId) oConds.push(`h.id = ${o.add(filters.hostelId)}`);
  if (scope && !scope.all) {
    if (scope.hostels?.length) oConds.push(`h.id = ANY(${o.add(scope.hostels.map((x) => x.hostelId))}::int[])`);
    else if (scope.role === 'warden') oConds.push('FALSE');
  }
  const occupancy = pool.query(
    `SELECT h.code, h.name, COALESCE(sum(r.capacity), 0) AS beds,
            COALESCE(sum((SELECT count(*) FROM room_assignments ra WHERE ra.room_id = r.id AND ra.vacated_at IS NULL)), 0) AS occupied,
            COALESCE(sum((SELECT count(*) FROM student_registry sr WHERE sr.allocated_room_id = r.id AND sr.is_active AND ${ROSTER_UNREGISTERED})), 0) AS reserved
       FROM hostels h
       LEFT JOIN blocks b ON b.hostel_id = h.id AND b.deleted_at IS NULL AND b.is_active
       LEFT JOIN rooms r ON r.block_id = b.id AND r.deleted_at IS NULL AND r.is_active
      WHERE ${oConds.join(' AND ')}
      GROUP BY h.id ORDER BY h.code`,
    o.values,
  );

  // Student complaints in the period (all complaint filters apply), and the previous period.
  const c = params();
  const cb = bounds(period, c.add);
  const cp = bounds(previous, c.add);
  const cWhere = complaintWhere(filters, scope, c.add);
  const complaints = pool.query(
    `WITH series AS (SELECT generate_series(date_trunc('${g}', ${c.add(period.start)}::date), date_trunc('${g}', ${c.add(period.end)}::date), interval '1 ${g}')::date AS bucket),
       cur AS (SELECT date_trunc('${g}', c.created_at AT TIME ZONE ${cb.tz})::date AS bucket, count(*) AS n, count(DISTINCT c.student_id) AS students
                 FROM ${COMPLAINT_FROM} WHERE ${cWhere} AND c.created_at >= ${cb.t0} AND c.created_at < ${cb.t1} GROUP BY 1),
       totals AS (SELECT count(*) FILTER (WHERE c.created_at >= ${cb.t0} AND c.created_at < ${cb.t1}) AS current,
                         count(DISTINCT c.student_id) FILTER (WHERE c.created_at >= ${cb.t0} AND c.created_at < ${cb.t1}) AS students,
                         count(*) FILTER (WHERE c.created_at >= ${cp.t0} AND c.created_at < ${cp.t1}) AS previous
                    FROM ${COMPLAINT_FROM} WHERE ${cWhere})
     SELECT to_char(s.bucket, 'YYYY-MM-DD') AS bucket, COALESCE(cur.n, 0)::int AS complaints, COALESCE(cur.students, 0)::int AS students,
            (SELECT current FROM totals)::int AS total_current, (SELECT students FROM totals)::int AS total_students, (SELECT previous FROM totals)::int AS total_previous
       FROM series s LEFT JOIN cur ON cur.bucket = s.bucket ORDER BY s.bucket`,
    c.values,
  );

  // Bulk imports per month (last 12 months, whole institution; admins only see them in the UI).
  const imports = pool.query(
    `WITH months AS (SELECT generate_series(date_trunc('month', now()) - interval '11 months', date_trunc('month', now()), interval '1 month')::date AS month)
     SELECT to_char(m.month, 'YYYY-MM') AS month, count(s.id)::int AS sessions,
            COALESCE(sum(s.imported_rows), 0)::int AS imported, COALESCE(sum(s.updated_rows), 0)::int AS updated, COALESCE(sum(s.failed_rows), 0)::int AS failed
       FROM months m LEFT JOIN student_import_sessions s ON date_trunc('month', s.finished_at)::date = m.month AND s.status IN ('completed', 'completed_with_errors')
      GROUP BY m.month ORDER BY m.month`,
  );

  const [countsRes, groupsRes, regRes, occRes, compRes, impRes] = await Promise.all([counts, byGroup, registrations, occupancy, complaints, imports]);
  const k = num(countsRes.rows[0]);
  const groups = (dim) => groupsRes.rows.filter((x) => x.dim === dim).map((x) => ({ key: x.key, label: GROUP_LABELS[dim]?.[x.key] ?? x.label, value: Number(x.value), registered: Number(x.registered), awaiting: Number(x.awaiting) }))
    .sort((a, b) => b.value - a.value);
  const occ = occRes.rows.map((x) => {
    const beds = Number(x.beds);
    const used = Number(x.occupied) + Number(x.reserved);
    return { code: x.code, name: x.name, beds, occupied: Number(x.occupied), reserved: Number(x.reserved), free: Math.max(0, beds - used), rate: beds ? Math.round((used / beds) * 1000) / 10 : null };
  });
  const totalBeds = occ.reduce((s, x) => s + x.beds, 0);
  const usedBeds = occ.reduce((s, x) => s + x.occupied + x.reserved, 0);
  const comp = compRes.rows;
  const complaintTotals = { current: comp[0]?.total_current ?? 0, previous: comp[0]?.total_previous ?? 0, students: comp[0]?.total_students ?? 0 };

  const kpi = (key, label, value, extra = {}) => ({ key, label, value, ...extra });
  return {
    period,
    previous,
    kpis: [
      kpi('total', 'Total students', k.total, { info: 'Registered accounts plus students awaiting QR registration' }),
      kpi('active', 'Active students', k.active),
      kpi('inactive', 'Inactive students', k.inactive),
      kpi('awaiting', 'Awaiting registration', k.awaiting, { info: 'Added manually or by import; not yet registered by QR' }),
      kpi('with_room', 'Students with rooms', k.with_room),
      kpi('without_room', 'Students without rooms', k.without_room),
      kpi('new', 'New students', k.new_in_period, { previous: k.new_previous, change: pct(k.new_in_period, k.new_previous), info: 'Accounts registered or roster entries added in the period' }),
      kpi('excel', 'Excel-imported', k.excel),
      kpi('qr', 'QR-registered', k.qr),
      kpi('manual', 'Manually added', k.manual),
      kpi('restricted', 'Restricted', k.restricted),
      kpi('graduated', 'Graduated', k.graduated),
      kpi('occupancy', 'Hostel occupancy', totalBeds ? Math.round((usedBeds / totalBeds) * 1000) / 10 : null, { unit: '%', info: 'Occupied and reserved beds ÷ beds in active rooms' }),
      kpi('complaints', 'Student complaints', complaintTotals.current, { previous: complaintTotals.previous, change: pct(complaintTotals.current, complaintTotals.previous), info: `Raised in the period by ${complaintTotals.students} student(s)` }),
    ],
    hostels: groups('hostel'),
    departments: groups('department'),
    years: groups('year').sort((a, b) => Number(a.key) - Number(b.key)),
    accountStatus: groups('status'),
    sources: groups('source'),
    occupancy: occ,
    registrations: { granularity: g, points: regRes.rows },
    complaints: { granularity: g, points: comp.map(({ bucket, complaints: n, students }) => ({ bucket, complaints: n, students })) },
    imports: impRes.rows,
  };
}

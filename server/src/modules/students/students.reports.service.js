import { pool } from '../../config/db.js';
import { exportTable } from '../../utils/tableExport.js';
import { formatInstitutionDate, formatInstitutionDateTime, todayIso } from '../../utils/time.js';
import { recordAdminAction } from '../audit/audit.service.js';
import { ROSTER_UNREGISTERED } from '../student-import/import.validate.js';
import { listDirectory } from './students.directory.service.js';

/**
 * Student reports for download (CSV, Excel, PDF). Filters and the caller's
 * scope apply to every report; each export is written to the audit log.
 */
export const STUDENT_REPORTS = Object.freeze({
  students: 'Complete Student Report',
  room_allocation: 'Room Allocation Report',
  occupancy: 'Hostel Occupancy Report',
  hostel_summary: 'Hostel-wise Student Report',
  department_summary: 'Department-wise Student Report',
  registrations: 'Student Registration Report',
  imports: 'Bulk Import Report',
  complaints: 'Student Complaint Report',
});

const STATUS = { active: 'Active', inactive: 'Inactive', suspended: 'Suspended', deactivated: 'Deactivated', awaiting_registration: 'Awaiting registration' };
const SOURCE = { qr: 'QR registration', manual: 'Manual', excel: 'Excel import', roster: 'College roster' };
const room = (s) => (s.room ? `${s.room.hostel.code} · ${s.room.block.name} · ${s.room.roomNumber}` : '');
const date = (d) => (d ? formatInstitutionDate(d) : '');

async function occupancyRows(scope) {
  const params = [];
  let scopeSql = '';
  if (scope && !scope.all && scope.hostels) {
    params.push(scope.hostels.map((h) => h.hostelId));
    scopeSql = `AND h.id = ANY($1::int[])`;
  } else if (scope && !scope.all) scopeSql = 'AND FALSE';
  const { rows } = await pool.query(
    `SELECT h.code, h.name, count(r.id) AS rooms, COALESCE(sum(r.capacity), 0) AS beds,
            COALESCE(sum((SELECT count(*) FROM room_assignments ra WHERE ra.room_id = r.id AND ra.vacated_at IS NULL)), 0) AS occupied,
            COALESCE(sum((SELECT count(*) FROM student_registry sr WHERE sr.allocated_room_id = r.id AND sr.is_active AND ${ROSTER_UNREGISTERED})), 0) AS reserved
       FROM hostels h
       LEFT JOIN blocks b ON b.hostel_id = h.id AND b.deleted_at IS NULL AND b.is_active
       LEFT JOIN rooms r ON r.block_id = b.id AND r.deleted_at IS NULL AND r.is_active
      WHERE h.deleted_at IS NULL ${scopeSql}
      GROUP BY h.id ORDER BY h.code`,
    params,
  );
  return rows.map((r) => {
    const beds = Number(r.beds);
    const used = Number(r.occupied) + Number(r.reserved);
    return [r.code, r.name, Number(r.rooms), beds, Number(r.occupied), Number(r.reserved), Math.max(0, beds - used), beds ? `${((used / beds) * 100).toFixed(1)}%` : '—'];
  });
}

function groupCount(items, keyOf, columns) {
  const groups = new Map();
  for (const s of items) {
    const k = keyOf(s) ?? '—';
    const g = groups.get(k) ?? { key: k, total: 0, registered: 0, awaiting: 0, active: 0, inactive: 0, withRoom: 0, years: [0, 0, 0, 0, 0, 0] };
    g.total += 1;
    if (s.registered) g.registered += 1;
    if (s.accountStatus === 'awaiting_registration') g.awaiting += 1;
    if (s.accountStatus === 'active') g.active += 1;
    if (['inactive', 'suspended', 'deactivated'].includes(s.accountStatus)) g.inactive += 1;
    if (s.room) g.withRoom += 1;
    if (s.academicYear >= 1 && s.academicYear <= 6) g.years[s.academicYear - 1] += 1;
    groups.set(k, g);
  }
  return [...groups.values()].sort((a, b) => String(a.key).localeCompare(String(b.key))).map(columns);
}

export async function buildStudentReport(report, query, scope) {
  const q = { ...query, registration: query.registration ?? 'all' };
  const title = STUDENT_REPORTS[report];
  if (report === 'occupancy') {
    return { title, headers: ['Hostel', 'Name', 'Rooms', 'Beds', 'Occupied', 'Reserved (awaiting registration)', 'Free', 'Occupancy'], rows: await occupancyRows(scope) };
  }
  if (report === 'imports') {
    const { rows } = await pool.query(
      `SELECT s.created_at, s.file_name, u.full_name, s.status, s.total_rows, s.imported_rows, s.updated_rows, s.duplicate_rows, s.skipped_rows, s.failed_rows
         FROM student_import_sessions s LEFT JOIN users u ON u.id = s.uploaded_by ORDER BY s.created_at DESC LIMIT 2000`,
    );
    return { title, headers: ['Uploaded', 'File', 'Uploaded by', 'Status', 'Rows', 'Imported', 'Updated', 'Duplicates', 'Skipped', 'Failed'],
      rows: rows.map((r) => [formatInstitutionDateTime(r.created_at), r.file_name, r.full_name, r.status.replace(/_/g, ' '), r.total_rows, r.imported_rows, r.updated_rows, r.duplicate_rows, r.skipped_rows, r.failed_rows]) };
  }
  const { items } = await listDirectory(q, scope, { all: true });
  switch (report) {
    case 'room_allocation': {
      const withRooms = items.filter((s) => s.room).sort((a, b) => room(a).localeCompare(room(b), undefined, { numeric: true }));
      return { title, headers: ['Hostel', 'Block', 'Floor', 'Room', 'Bed', 'Register number', 'Name', 'Department', 'Year', 'Status'],
        rows: withRooms.map((s) => [s.room.hostel.code, s.room.block.name, s.room.floor.number, s.room.roomNumber, s.bedNumber ?? '', s.registerNumber, s.fullName, s.department, s.academicYear, STATUS[s.accountStatus] ?? s.accountStatus]) };
    }
    case 'hostel_summary':
      return { title, headers: ['Hostel', 'Students', 'Registered', 'Awaiting registration', 'Active', 'Inactive', 'With room'],
        rows: groupCount(items, (s) => (s.room ? `${s.room.hostel.code} — ${s.room.hostel.name}` : 'No room'), (g) => [g.key, g.total, g.registered, g.awaiting, g.active, g.inactive, g.withRoom]) };
    case 'department_summary':
      return { title, headers: ['Department', 'Students', 'Registered', 'Awaiting registration', 'Year 1', 'Year 2', 'Year 3', 'Year 4', 'Year 5', 'Year 6'],
        rows: groupCount(items, (s) => s.department, (g) => [g.key, g.total, g.registered, g.awaiting, ...g.years]) };
    case 'registrations': {
      const from = query.from ?? '1900-01-01';
      const to = query.to ?? todayIso();
      const inRange = items.filter((s) => {
        const d = new Date(s.createdAt).toISOString().slice(0, 10);
        return d >= from && d <= to;
      }).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      return { title, subtitle: `${from} to ${to}`, headers: ['Added / registered', 'Register number', 'Name', 'Department', 'Year', 'Source', 'Status', 'Room'],
        rows: inRange.map((s) => [formatInstitutionDateTime(s.createdAt), s.registerNumber, s.fullName, s.department, s.academicYear, SOURCE[s.source] ?? s.source, STATUS[s.accountStatus] ?? s.accountStatus, room(s)]) };
    }
    case 'complaints': {
      const ids = items.filter((s) => s.kind === 'account').map((s) => s.id);
      const { rows } = await pool.query(
        `SELECT student_id, count(*) AS total,
                count(*) FILTER (WHERE status NOT IN ('resolved','verified','closed','rejected','cancelled')) AS pending,
                count(*) FILTER (WHERE status IN ('resolved','verified','closed')) AS resolved,
                count(*) FILTER (WHERE reopen_count > 0) AS reopened, max(created_at) AS last
           FROM complaints WHERE deleted_at IS NULL AND student_id = ANY($1::int[]) GROUP BY student_id`,
        [ids],
      );
      const stats = new Map(rows.map((r) => [r.student_id, r]));
      const list = items.filter((s) => stats.has(s.id) && s.kind === 'account').sort((a, b) => stats.get(b.id).total - stats.get(a.id).total);
      return { title, headers: ['Register number', 'Name', 'Room', 'Complaints', 'Pending', 'Resolved', 'Reopened', 'Last complaint', 'Restricted'],
        rows: list.map((s) => {
          const c = stats.get(s.id);
          return [s.registerNumber, s.fullName, room(s), Number(c.total), Number(c.pending), Number(c.resolved), Number(c.reopened), formatInstitutionDateTime(c.last), s.complaintRestricted ? 'Yes' : 'No'];
        }) };
    }
    default:
      return { title, headers: ['Register number', 'Name', 'Email', 'Phone', 'Alternate phone', 'Department', 'Course', 'Year', 'Batch', 'Hostel', 'Block', 'Floor', 'Room', 'Bed',
        'Account status', 'Academic status', 'Source', 'Admission date', 'Expected graduation', 'Complaints', 'Last sign-in'],
      rows: items.map((s) => [s.registerNumber, s.fullName, s.email, s.mobile, s.alternateMobile ?? '', s.department, s.course ?? '', s.academicYear, s.batch ?? '',
        s.room?.hostel.code ?? '', s.room?.block.name ?? '', s.room?.floor.number ?? '', s.room?.roomNumber ?? '', s.bedNumber ?? '',
        STATUS[s.accountStatus] ?? s.accountStatus, s.academicStatus ?? '', SOURCE[s.source] ?? s.source, date(s.admissionDate), date(s.expectedGraduationDate),
        s.complaintCount, s.lastLoginAt ? formatInstitutionDateTime(s.lastLoginAt) : 'Never']) };
  }
}

export async function exportStudentReport(actor, { format, report, ...query }, scope) {
  const table = await buildStudentReport(report, query, scope);
  const file = await exportTable(format, { ...table, fileBase: `DSU_${table.title.replace(/\s+/g, '_')}_${todayIso()}` });
  await recordAdminAction(pool, actor, {
    action: 'students.exported', entityType: 'student_report', entityLabel: table.title,
    next: { format, rows: table.rows.length, filters: Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined && v !== '')) },
  });
  return file;
}

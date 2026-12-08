import { pool } from '../../config/db.js';
import { ROLE_LABELS } from '../../constants/roles.js';
import { ROLL_NUMBER_ALIASES, TEMPLATE_COLUMNS } from './import.fields.js';
import { XLSX } from './import.parse.js';
import { ROSTER_UNREGISTERED } from './import.validate.js';

const TEXT_FIELDS = new Set(['register_number', 'mobile', 'alternate_mobile', 'room_number', 'block', 'bed_number', 'batch', 'section', 'mentor', 'hod', 'dean', 'warden']);
const SAMPLES = [
  ['Sample Student 1', '26CSE0001', 'student1@example.com', '9876543210', 'Computer Science and Engineering', 1, 'NGH', 'A', '101'],
  ['Sample Student 2', '26IT0002', 'student2@example.com', '9876543211', 'Information Technology', 1, 'ABH', 'A', '102'],
];

function sheetFromRows(rows, widths) {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = widths.map((wch) => ({ wch }));
  return ws;
}

/** Text cells everywhere so Excel keeps leading zeros (formatted as Text, "@"). */
function studentsSheet(withSamples) {
  const header = TEMPLATE_COLUMNS.map(([, label]) => label);
  const rows = [header, ...(withSamples ? SAMPLES : [])];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  const lastRow = 1000;
  TEMPLATE_COLUMNS.forEach(([field], c) => {
    if (!TEXT_FIELDS.has(field)) return;
    for (let r = 1; r <= lastRow; r += 1) {
      const ref = XLSX.utils.encode_cell({ r, c });
      const cell = ws[ref];
      if (cell) {
        cell.t = 's';
        cell.v = String(cell.v);
        cell.z = '@';
      } else ws[ref] = { t: 's', v: '', z: '@' };
    }
  });
  ws['!ref'] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: lastRow, c: TEMPLATE_COLUMNS.length - 1 } });
  ws['!cols'] = TEMPLATE_COLUMNS.map(([field]) => ({ wch: ['full_name', 'department', 'email'].includes(field) ? 32 : 16 }));
  if (withSamples) {
    ws.A2.c = [{ a: 'DSU Hostel Help Desk', t: 'EXAMPLE ROW: delete rows 2–3 before importing. Example rows are rejected by the import.' }];
    ws.A2.c.hidden = false;
  }
  return ws;
}

const INSTRUCTIONS = [
  ['DSU Hostel Help Desk: student import template'],
  [],
  ['Required columns', 'Student Name, Roll Number (the register number), Email, Phone Number, Department, Academic Year'],
  ['Room columns', 'Hostel Name, Block and Room Number together allocate a room. Leave all three empty if the student will choose a room when registering by QR code. Floor is optional and, if given, must match the room.'],
  ['Optional columns', 'Floor, Bed Number, Alternate Phone, Course, Batch, Admission Date, Expected Graduation, Section, School, Mentor, HOD, Dean, Hostel Warden'],
  ['Outpass columns', 'Mentor: employee ID, email or exact name from the "Faculty" sheet; assigned to the student. Leave it empty to use the class mentor. School, HOD, Dean and Hostel Warden come from the assignments in the system; if you fill them in, they are checked and a mismatch is reported.'],
  ['Column order', 'Any order. Column names are recognised automatically (e.g. "Roll No", "Mail ID", "Mobile"). You can map columns manually after uploading.'],
  [],
  ['Roll / register number', `3–30 letters, digits, "/" or "-". Stored in upper case. Keep the column formatted as Text so leading zeros are kept. Headers recognised: Register Number, Reg No, ${ROLL_NUMBER_ALIASES.slice(0, 3).join(', ')}.`],
  ['Email', 'One address per student; it receives the registration code, so it must be the student’s own (college) email. Stored in lower case.'],
  ['Phone', 'Indian mobile: 9876543210, +91 98765 43210 or 09876543210 (stored as 10 digits). Other countries: start with + and the country code.'],
  ['Academic year', '1–6, or forms such as "1st Year", "First Year", "Year 1", "I Year".'],
  ['Dates', 'Use YYYY-MM-DD (e.g. 2026-06-15) or a date-formatted cell. 12/06/2026-style dates are accepted only when unambiguous (day above 12). Expected Graduation may be a year (2029).'],
  ['Department', 'Use a name, code or alias from the "Departments" sheet. Unknown or ambiguous departments are rejected; an administrator can add aliases.'],
  ['Hostel / block / room', 'Use codes or names from the reference sheets. A block is looked up only inside its hostel, and a room only inside its block, so NGH-A-101 and ABH-A-101 are different rooms. Unknown hostels, blocks or rooms are never created.'],
  ['Capacity', 'A room cannot receive more students than its free beds (see the "Rooms" sheet).'],
  [],
  ['Duplicates', 'Rows repeating a roll number in the file are rejected. Students already in the system are skipped by default; administrators can choose "update existing" (changes are previewed and name, email and room changes need approval) or "new students only".'],
  ['Common errors', 'Missing required value · invalid email · phone with too few digits · formula in a cell · room not in that hostel/block · room full · email used by another student.'],
  [],
  ['Procedure', '1. Fill in the Students sheet (delete the example rows). 2. Admin → Students → Bulk import → upload. 3. Check the column mapping. 4. Review and correct rows in the preview. 5. Confirm. 6. Students then register by scanning the hostel QR code and verifying their email.'],
  ['Security', 'Formulas are never calculated and macros are refused. Save as .xlsx, .xls or CSV UTF-8.'],
];

/** Build the downloadable .xlsx template, with reference sheets from the live database. */
export async function buildTemplate({ withSamples }) {
  const [hostels, blocks, rooms, departments, faculty] = await Promise.all([
    pool.query('SELECT code, name, hostel_type FROM hostels WHERE deleted_at IS NULL AND is_active ORDER BY code'),
    pool.query('SELECT h.code AS hostel, b.name, b.code FROM blocks b JOIN hostels h ON h.id = b.hostel_id WHERE b.deleted_at IS NULL AND b.is_active AND h.deleted_at IS NULL AND h.is_active ORDER BY h.code, b.name'),
    pool.query(
      `SELECT h.code AS hostel, b.name AS block, f.floor_number, r.room_number, r.capacity,
              r.capacity - (SELECT count(*) FROM room_assignments ra WHERE ra.room_id = r.id AND ra.vacated_at IS NULL)
                         - (SELECT count(*) FROM student_registry sr WHERE sr.allocated_room_id = r.id AND sr.is_active AND ${ROSTER_UNREGISTERED}) AS free
         FROM rooms r JOIN floors f ON f.id = r.floor_id JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id
        WHERE r.deleted_at IS NULL AND r.is_active AND b.is_active AND h.is_active AND h.deleted_at IS NULL AND b.deleted_at IS NULL
        ORDER BY h.code, b.name, f.floor_number, r.room_number`,
    ),
    pool.query(`SELECT d.name, d.code, d.aliases, s.name AS school FROM academic_departments d LEFT JOIN schools s ON s.id = d.school_id AND s.deleted_at IS NULL
                 WHERE d.deleted_at IS NULL AND d.is_active ORDER BY d.name`),
    pool.query(`SELECT m.role::text AS role, m.employee_code, u.full_name FROM management_staff m JOIN users u ON u.id = m.user_id
                 WHERE m.role::text IN ('mentor', 'hod', 'dean', 'warden') AND u.is_active AND u.deleted_at IS NULL ORDER BY m.role, u.full_name`),
  ]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, studentsSheet(withSamples), 'Students');
  XLSX.utils.book_append_sheet(wb, sheetFromRows(INSTRUCTIONS, [24, 120]), 'Instructions');
  XLSX.utils.book_append_sheet(wb, sheetFromRows([['Hostel code', 'Hostel name', 'Type'], ...hostels.rows.map((h) => [h.code, h.name, h.hostel_type])], [12, 36, 10]), 'Hostels');
  XLSX.utils.book_append_sheet(wb, sheetFromRows([['Hostel code', 'Block name', 'Block code'], ...blocks.rows.map((b) => [b.hostel, b.name, b.code])], [12, 20, 12]), 'Blocks');
  XLSX.utils.book_append_sheet(wb, sheetFromRows([['Hostel code', 'Block', 'Floor', 'Room number', 'Capacity', 'Free beds'],
    ...rooms.rows.map((r) => [r.hostel, r.block, r.floor_number, r.room_number, r.capacity, Math.max(0, Number(r.free))])], [12, 16, 8, 14, 10, 10]), 'Rooms');
  XLSX.utils.book_append_sheet(wb, sheetFromRows([['Department name', 'Code', 'Also accepted', 'School'],
    ...departments.rows.map((d) => [d.name, d.code ?? '', (d.aliases ?? []).join(', '), d.school ?? ''])], [44, 10, 40, 36]), 'Departments');
  XLSX.utils.book_append_sheet(wb, sheetFromRows([['Role', 'Employee ID', 'Name'], ...faculty.rows.map((f) => [ROLE_LABELS[f.role], f.employee_code, f.full_name])], [22, 16, 36]), 'Faculty');
  XLSX.utils.book_append_sheet(wb, sheetFromRows([['Value', 'Accepted forms'],
    ...[1, 2, 3, 4, 5, 6].map((n) => [n, `${n}, ${['1st', '2nd', '3rd', '4th', '5th', '6th'][n - 1]} Year, ${['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth'][n - 1]} Year, Year ${n}, ${['I', 'II', 'III', 'IV', 'V', 'VI'][n - 1]} Year`])], [8, 60]), 'Academic Years');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', compression: true });
}

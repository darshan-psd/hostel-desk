import { pool } from '../../config/db.js';

// ─── College roster (identity verification source) ──────────────────────────

export async function findRegistryEntry(registerNumber, db = pool) {
  const { rows } = await db.query(
    `SELECT id, register_number, full_name, department, academic_year, email, mobile, is_active, allocated_room_id
       FROM student_registry WHERE register_number = $1`,
    [registerNumber],
  );
  return rows[0] ?? null;
}

/** Departments offered on the registration form. */
export async function listRegistryDepartments(db = pool) {
  const { rows } = await db.query(
    'SELECT DISTINCT department FROM student_registry WHERE is_active ORDER BY department',
  );
  return rows.map((row) => row.department);
}

// ─── Students ───────────────────────────────────────────────────────────────

export async function registerNumberTaken(registerNumber, db = pool) {
  const { rowCount } = await db.query('SELECT 1 FROM students WHERE register_number = $1', [registerNumber]);
  return rowCount > 0;
}

export async function createStudent(
  { userId, registerNumber, department, academicYear, registryId, verificationMethod },
  db,
) {
  await db.query(
    `INSERT INTO students (user_id, register_number, department, academic_year, registry_id, verification_method, verified_at)
     VALUES ($1, $2, $3, $4, $5, $6, now())`,
    [userId, registerNumber, department, academicYear, registryId, verificationMethod],
  );
  // Carry over the optional details an administrator entered or imported for this student.
  await db.query(
    `UPDATE students s
        SET course = sr.course, batch = sr.batch, section = sr.section, admission_date = sr.admission_date, bed_number = sr.bed_number,
            alternate_mobile = sr.alternate_mobile, expected_graduation_date = sr.expected_graduation_date,
            admission_year = COALESCE(extract(year from sr.admission_date)::smallint, s.admission_year)
       FROM student_registry sr
      WHERE s.user_id = $1 AND sr.id = $2`,
    [userId, registryId],
  );
}

/** Label of the room the hostel office allocated to a roster entry, if any. */
export async function allocatedRoomLabel(roomId, db = pool) {
  const { rows } = await db.query(
    `SELECT h.code, b.name AS block, r.room_number FROM rooms r JOIN blocks b ON b.id = r.block_id JOIN hostels h ON h.id = b.hostel_id WHERE r.id = $1`,
    [roomId],
  );
  return rows[0] ? `${rows[0].code} · ${rows[0].block} · Room ${rows[0].room_number}` : 'another room';
}

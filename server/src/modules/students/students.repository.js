import { pool } from '../../config/db.js';

// ─── College roster (identity verification source) ──────────────────────────

export async function findRegistryEntry(registerNumber, db = pool) {
  const { rows } = await db.query(
    `SELECT id, register_number, full_name, department, academic_year, email, mobile, is_active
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
}

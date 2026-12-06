import { pool } from '../../config/db.js';

/**
 * Resolve a sign-in identifier: email, student register number, staff ID, admin
 * code or management employee ID (warden / estate manager / supervisor).
 * Email matches take precedence if an identifier is somehow ambiguous.
 */
export async function findLoginCandidate(identifier, db = pool) {
  const { rows } = await db.query(
    `SELECT u.id, u.role, u.full_name, u.email, u.password_hash, u.is_active, u.locked_until,
            (SELECT s.account_status FROM students s WHERE s.user_id = u.id) AS student_account_status
       FROM users u
      WHERE u.deleted_at IS NULL
        AND (
              u.email = lower($1)
           OR u.id = (SELECT s.user_id FROM students s WHERE s.register_number = upper($1))
           OR u.id = (SELECT m.user_id FROM maintenance_staff m WHERE m.staff_code = upper($1))
           OR u.id = (SELECT a.user_id FROM admins a WHERE a.admin_code = upper($1))
           OR u.id = (SELECT m.user_id FROM management_staff m WHERE m.employee_code = upper($1))
        )
      ORDER BY (u.email = lower($1)) DESC
      LIMIT 1`,
    [identifier],
  );
  return rows[0] ?? null;
}

/**
 * Count a failed sign-in. The counter restarts if the previous failure is older
 * than the lock window; reaching `maxAttempts` locks the account for `lockMinutes`.
 */
export async function recordFailedLogin(userId, { maxAttempts, lockMinutes }, db = pool) {
  const { rows } = await db.query(
    `WITH next AS (
       SELECT id,
              CASE WHEN last_failed_login_at IS NULL
                     OR last_failed_login_at < now() - make_interval(mins => $3::int)
                   THEN 1 ELSE failed_login_attempts + 1 END AS attempts
         FROM users WHERE id = $1
     )
     UPDATE users u
        SET failed_login_attempts = CASE WHEN next.attempts >= $2::int THEN 0 ELSE next.attempts END,
            last_failed_login_at  = now(),
            locked_until          = CASE WHEN next.attempts >= $2::int
                                         THEN now() + make_interval(mins => $3::int)
                                         ELSE u.locked_until END
       FROM next
      WHERE u.id = next.id
  RETURNING u.locked_until`,
    [userId, maxAttempts, lockMinutes],
  );
  return rows[0] ?? null;
}

export async function recordSuccessfulLogin(userId, db = pool) {
  await db.query(
    `UPDATE users
        SET failed_login_attempts = 0, last_failed_login_at = NULL, locked_until = NULL, last_login_at = now()
      WHERE id = $1`,
    [userId],
  );
}

export async function emailInUse(email, db = pool) {
  const { rowCount } = await db.query('SELECT 1 FROM users WHERE email = lower($1) AND deleted_at IS NULL', [email]);
  return rowCount > 0;
}

export async function createUser({ role, fullName, email, mobile = null, passwordHash, mustChangePassword = false }, db) {
  const { rows } = await db.query(
    `INSERT INTO users (role, full_name, email, mobile, password_hash, must_change_password, password_changed_at)
     VALUES ($1, $2, lower($3), $4, $5, $6, now())
     RETURNING id, role`,
    [role, fullName, email, mobile, passwordHash, mustChangePassword],
  );
  return rows[0];
}

export async function updateMobile(userId, mobile, db = pool) {
  await db.query('UPDATE users SET mobile = $2 WHERE id = $1 AND deleted_at IS NULL', [userId, mobile]);
}

export async function findAuthState(userId, db = pool) {
  const { rows } = await db.query(
    'SELECT id, role, is_active FROM users WHERE id = $1 AND deleted_at IS NULL',
    [userId],
  );
  return rows[0] ?? null;
}

export async function findPasswordHash(userId, db = pool) {
  const { rows } = await db.query(
    'SELECT password_hash FROM users WHERE id = $1 AND deleted_at IS NULL',
    [userId],
  );
  return rows[0]?.password_hash ?? null;
}

export async function updatePassword(userId, passwordHash, { mustChangePassword = false } = {}, db = pool) {
  await db.query(
    `UPDATE users
        SET password_hash = $2,
            must_change_password = $3,
            password_changed_at = now(),
            failed_login_attempts = 0,
            last_failed_login_at = NULL,
            locked_until = NULL
      WHERE id = $1`,
    [userId, passwordHash, mustChangePassword],
  );
}

/** Everything needed to build the signed-in user's profile, across all roles. */
export async function findProfileById(userId, db = pool) {
  const { rows } = await db.query(
    `SELECT u.id, u.role, u.full_name, u.email, u.mobile, u.is_active, u.must_change_password,
            u.last_login_at, u.created_at,
            -- admin
            a.admin_code, a.designation,
            -- warden / estate manager / supervisor
            mg.employee_code, mg.designation AS management_designation,
            COALESCE((SELECT json_agg(json_build_object('hostelId', hs.hostel_id, 'hostelName', hh.name, 'hostelCode', hh.code,
                                                        'blockId', hs.block_id, 'blockName', hb.name) ORDER BY hh.name, hb.name)
                        FROM management_hostel_scopes hs JOIN hostels hh ON hh.id = hs.hostel_id LEFT JOIN blocks hb ON hb.id = hs.block_id
                       WHERE hs.user_id = u.id), '[]') AS scope_hostels,
            COALESCE((SELECT json_agg(json_build_object('id', dd.id, 'name', dd.name) ORDER BY dd.name)
                        FROM management_department_scopes ds JOIN departments dd ON dd.id = ds.department_id
                       WHERE ds.user_id = u.id), '[]') AS scope_departments,
            -- student lifecycle
            s.account_status, s.academic_status, s.complaint_restricted,
            -- student + current room
            s.register_number, s.department AS student_department, s.academic_year, s.verified_at,
            r.id AS room_id, r.room_number, f.floor_number, f.label AS floor_label,
            b.id AS block_id, b.name AS block_name, b.code AS block_code,
            h.id AS hostel_id, h.name AS hostel_name, h.code AS hostel_code,
            -- maintenance staff
            ms.staff_code, ms.department AS staff_department, ms.availability, ms.specialization,
            md.id AS staff_department_id, md.name AS staff_department_name,
            sc.id AS staff_category_id, sc.name AS staff_category_name,
            sh.id AS staff_hostel_id, sh.name AS staff_hostel_name,
            sb.id AS staff_block_id, sb.name AS staff_block_name
       FROM users u
       LEFT JOIN admins a              ON a.user_id = u.id
       LEFT JOIN management_staff mg   ON mg.user_id = u.id
       LEFT JOIN students s            ON s.user_id = u.id
       LEFT JOIN room_assignments ra   ON ra.student_id = s.user_id AND ra.vacated_at IS NULL
       LEFT JOIN rooms r               ON r.id = ra.room_id
       LEFT JOIN floors f              ON f.id = r.floor_id
       LEFT JOIN blocks b              ON b.id = r.block_id
       LEFT JOIN hostels h             ON h.id = b.hostel_id
       LEFT JOIN maintenance_staff ms  ON ms.user_id = u.id
       LEFT JOIN complaint_categories sc ON sc.id = ms.category_id
       LEFT JOIN departments md        ON md.id = ms.department_id
       LEFT JOIN hostels sh            ON sh.id = ms.hostel_id
       LEFT JOIN blocks sb             ON sb.id = ms.block_id
      WHERE u.id = $1 AND u.deleted_at IS NULL`,
    [userId],
  );
  return rows[0] ?? null;
}

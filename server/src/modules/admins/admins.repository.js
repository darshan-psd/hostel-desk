import { pool } from '../../config/db.js';

export async function listAdmins(db = pool) {
  const { rows } = await db.query(
    `SELECT u.id, u.full_name, u.email, u.mobile, u.is_active, u.last_login_at, u.created_at,
            a.admin_code, a.designation
       FROM admins a
       JOIN users u ON u.id = a.user_id
      WHERE u.deleted_at IS NULL
      ORDER BY a.admin_code`,
  );
  return rows;
}

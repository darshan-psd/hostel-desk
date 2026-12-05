import { hashPassword } from '../../utils/password.js';
import { ADMINS, CATEGORIES, DEPARTMENTS, OTHER_PROBLEM_TITLE, SETTINGS, STATE_CLASSIFICATIONS } from './data/core.data.js';

/** Idempotent: existing rows (matched by natural keys) are left untouched. */
export async function seedCore(client, { log, adminPassword, forcePasswordChange }) {
  for (const setting of SETTINGS) {
    await client.query(
      `INSERT INTO system_settings (key, value, description) VALUES ($1, $2, $3)
       ON CONFLICT (key) DO NOTHING`,
      [setting.key, JSON.stringify(setting.value), setting.description],
    );
  }

  const departmentIds = {};
  let departmentsCreated = 0;
  for (const department of DEPARTMENTS) {
    const { rows, rowCount } = await client.query(
      `INSERT INTO departments (code, name, kind, is_maintenance, description) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT DO NOTHING RETURNING id`,
      [department.code, department.name, department.kind, department.isMaintenance, department.description],
    );
    departmentsCreated += rowCount;
    departmentIds[department.code] =
      rows[0]?.id ?? (await client.query('SELECT id FROM departments WHERE code = $1', [department.code])).rows[0]?.id;
  }

  let statesCreated = 0;
  for (const [index, state] of STATE_CLASSIFICATIONS.entries()) {
    const { rowCount } = await client.query(
      `INSERT INTO state_classifications (code, name, description, display_order) VALUES ($1, $2, $3, $4)
       ON CONFLICT DO NOTHING`,
      [state.code, state.name, state.description, (index + 1) * 10],
    );
    statesCreated += rowCount;
  }
  log(`   departments: ${departmentsCreated} created · state classifications: ${statesCreated} created`);

  let categoriesCreated = 0;
  let problemsCreated = 0;
  for (const [index, category] of CATEGORIES.entries()) {
    const existing = await client.query(
      'SELECT id FROM complaint_categories WHERE lower(name) = lower($1) AND deleted_at IS NULL',
      [category.name],
    );
    let categoryId = existing.rows[0]?.id;
    if (!categoryId) {
      const inserted = await client.query(
        `INSERT INTO complaint_categories (name, description, icon, display_order, department_id, requires_state_classification)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [category.name, category.description, category.icon, (index + 1) * 10, departmentIds[category.department] ?? null, Boolean(category.requiresStateClassification)],
      );
      categoryId = inserted.rows[0].id;
      categoriesCreated += 1;
    } else {
      // Existing installations: map unmapped categories to their department, never overriding an admin's choice.
      await client.query('UPDATE complaint_categories SET department_id = $2 WHERE id = $1 AND department_id IS NULL', [
        categoryId,
        departmentIds[category.department] ?? null,
      ]);
    }

    const problems = [
      ...category.problems.map((title) => ({ title, isOther: false })),
      { title: OTHER_PROBLEM_TITLE, isOther: true },
    ];
    for (const [problemIndex, problem] of problems.entries()) {
      const { rowCount } = await client.query(
        `INSERT INTO predefined_problems (category_id, title, is_other, display_order)
         SELECT $1::int, $2::text, $3::boolean, $4::int
          WHERE NOT EXISTS (
                SELECT 1 FROM predefined_problems
                 WHERE category_id = $1::int AND lower(title) = lower($2::text) AND deleted_at IS NULL)`,
        [categoryId, problem.title, problem.isOther, (problemIndex + 1) * 10],
      );
      problemsCreated += rowCount;
    }
  }
  log(`   categories: ${categoriesCreated} created · problems: ${problemsCreated} created`);

  const accounts = [];
  for (const admin of ADMINS) {
    const existing = await client.query('SELECT user_id FROM admins WHERE admin_code = $1', [admin.code]);
    if (existing.rowCount) continue;
    const passwordHash = await hashPassword(adminPassword);
    const { rows } = await client.query(
      `INSERT INTO users (role, full_name, email, password_hash, must_change_password, password_changed_at)
       VALUES ('admin', $1, $2, $3, $4, now()) RETURNING id`,
      [admin.fullName, admin.email, passwordHash, forcePasswordChange],
    );
    await client.query('INSERT INTO admins (user_id, admin_code, designation) VALUES ($1, $2, $3)', [
      rows[0].id,
      admin.code,
      admin.designation,
    ]);
    accounts.push({ role: 'admin', login: admin.email, password: adminPassword, name: admin.fullName });
  }
  log(`   admins: ${accounts.length} created`);

  return accounts;
}

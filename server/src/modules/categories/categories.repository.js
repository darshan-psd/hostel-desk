import { pool } from '../../config/db.js';

/** Active categories with their active problems, in display order (for the complaint form). */
export async function listActiveCatalogue(db = pool) {
  const { rows } = await db.query(
    `SELECT c.id AS category_id, c.name AS category_name, c.description AS category_description, c.icon,
            p.id AS problem_id, p.title AS problem_title, p.is_other
       FROM complaint_categories c
       JOIN predefined_problems p ON p.category_id = c.id AND p.is_active AND p.deleted_at IS NULL
      WHERE c.is_active AND c.deleted_at IS NULL
      ORDER BY c.display_order, c.id, p.is_other, p.display_order, p.id`,
  );

  const categories = new Map();
  for (const row of rows) {
    if (!categories.has(row.category_id)) {
      categories.set(row.category_id, {
        id: row.category_id,
        name: row.category_name,
        description: row.category_description,
        icon: row.icon,
        problems: [],
      });
    }
    categories.get(row.category_id).problems.push({ id: row.problem_id, title: row.problem_title, isOther: row.is_other });
  }
  return [...categories.values()];
}

export async function findCategory(categoryId, db = pool) {
  const { rows } = await db.query(
    'SELECT id, name, is_active, deleted_at FROM complaint_categories WHERE id = $1',
    [categoryId],
  );
  return rows[0] ?? null;
}

/** The problem, only if it belongs to the given category. */
export async function findProblemInCategory(categoryId, problemId, db = pool) {
  const { rows } = await db.query(
    `SELECT id, category_id, title, is_other, is_active, deleted_at
       FROM predefined_problems WHERE id = $2 AND category_id = $1`,
    [categoryId, problemId],
  );
  return rows[0] ?? null;
}

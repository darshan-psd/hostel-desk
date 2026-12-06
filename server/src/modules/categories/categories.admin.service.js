import { pool, withTransaction } from '../../config/db.js';
import { ApiError } from '../../utils/ApiError.js';
import { rethrowUnique } from '../../utils/dbErrors.js';
import { diff, recordAdminAction } from '../audit/audit.service.js';

const CATEGORY_UNIQUE = { complaint_categories_name_key: ['name', 'A category with this name already exists'] };
const PROBLEM_UNIQUE = { predefined_problems_title_key: ['title', 'This category already has a problem with this title'] };

/** All categories (active and inactive) with problems and usage counts. */
export async function listCatalogue() {
  const [categories, problems] = await Promise.all([
    pool.query(
      `SELECT c.id, c.name, c.description, c.icon, c.display_order, c.is_active, c.created_at,
              c.department_id, d.name AS department_name, c.requires_state_classification,
              (SELECT count(*) FROM complaints x WHERE x.category_id = c.id) AS complaint_count
         FROM complaint_categories c
         LEFT JOIN departments d ON d.id = c.department_id
        WHERE c.deleted_at IS NULL
        ORDER BY c.display_order, c.id`,
    ),
    pool.query(
      `SELECT p.id, p.category_id, p.title, p.description, p.is_other, p.display_order, p.is_active,
              (SELECT count(*) FROM complaints x WHERE x.problem_id = p.id) AS complaint_count
         FROM predefined_problems p
        WHERE p.deleted_at IS NULL
        ORDER BY p.display_order, p.id`,
    ),
  ]);
  return categories.rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    icon: row.icon,
    displayOrder: row.display_order,
    isActive: row.is_active,
    complaintCount: row.complaint_count,
    department: row.department_id ? { id: row.department_id, name: row.department_name } : null,
    requiresStateClassification: row.requires_state_classification,
    problems: problems.rows
      .filter((problem) => problem.category_id === row.id)
      .map((problem) => ({
        id: problem.id,
        title: problem.title,
        description: problem.description,
        isOther: problem.is_other,
        displayOrder: problem.display_order,
        isActive: problem.is_active,
        complaintCount: problem.complaint_count,
      })),
  }));
}

async function requireCategory(id, db = pool) {
  const { rows } = await db.query('SELECT * FROM complaint_categories WHERE id = $1 AND deleted_at IS NULL', [id]);
  if (!rows[0]) throw ApiError.notFound('Category not found.', 'CATEGORY_NOT_FOUND');
  return rows[0];
}

async function requireProblem(id, db = pool) {
  const { rows } = await db.query(
    `SELECT p.*, c.name AS category_name FROM predefined_problems p
       JOIN complaint_categories c ON c.id = p.category_id
      WHERE p.id = $1 AND p.deleted_at IS NULL`,
    [id],
  );
  if (!rows[0]) throw ApiError.notFound('Problem not found.', 'PROBLEM_NOT_FOUND');
  return rows[0];
}

const categoryView = (row) => ({
  name: row.name,
  description: row.description,
  icon: row.icon,
  isActive: row.is_active,
  departmentId: row.department_id ?? null,
  requiresStateClassification: row.requires_state_classification ?? false,
});

async function assertDepartment(departmentId, db) {
  if (!departmentId) return;
  const { rowCount } = await db.query('SELECT 1 FROM departments WHERE id = $1 AND deleted_at IS NULL', [departmentId]);
  if (!rowCount) throw ApiError.validation('Choose a department.', { departmentId: 'Choose an existing department' });
}
const problemView = (row) => ({ title: row.title, description: row.description, isOther: row.is_other, isActive: row.is_active });

// ─── Categories ─────────────────────────────────────────────────────────────

export async function createCategory(actor, input) {
  return withTransaction(async (db) => {
    await assertDepartment(input.departmentId, db);
    try {
      const { rows } = await db.query(
        `INSERT INTO complaint_categories (name, description, icon, is_active, display_order, department_id, requires_state_classification)
         VALUES ($1, $2, $3, $4, COALESCE((SELECT max(display_order) FROM complaint_categories WHERE deleted_at IS NULL), 0) + 10, $5, $6)
         RETURNING *`,
        [input.name, input.description, input.icon, input.isActive, input.departmentId ?? null, input.requiresStateClassification ?? false],
      );
      const category = rows[0];
      // Every category offers a free-text fallback.
      await db.query(
        "INSERT INTO predefined_problems (category_id, title, is_other, display_order) VALUES ($1, 'Other Problem', true, 1000)",
        [category.id],
      );
      await recordAdminAction(db, actor, {
        action: 'category.created',
        entityType: 'category',
        entityId: category.id,
        entityLabel: category.name,
        next: categoryView(category),
      });
      return category.id;
    } catch (err) {
      return rethrowUnique(err, CATEGORY_UNIQUE);
    }
  });
}

export async function updateCategory(actor, id, input) {
  await withTransaction(async (db) => {
    const before = await requireCategory(id, db);
    await assertDepartment(input.departmentId, db);
    let after;
    try {
      const { rows } = await db.query(
        `UPDATE complaint_categories
            SET name = COALESCE($2, name), description = $3, icon = COALESCE($4, icon), is_active = COALESCE($5, is_active),
                department_id = $6, requires_state_classification = COALESCE($7, requires_state_classification)
          WHERE id = $1 RETURNING *`,
        [
          id,
          input.name ?? null,
          input.description === undefined ? before.description : input.description,
          input.icon ?? null,
          input.isActive ?? null,
          input.departmentId === undefined ? before.department_id : input.departmentId,
          input.requiresStateClassification ?? null,
        ],
      );
      after = rows[0];
    } catch (err) {
      rethrowUnique(err, CATEGORY_UNIQUE);
    }
    const changes = diff(categoryView(before), categoryView(after));
    if (changes) {
      const statusOnly = Object.keys(changes.next).length === 1 && 'isActive' in changes.next;
      await recordAdminAction(db, actor, {
        action: statusOnly ? (after.is_active ? 'category.activated' : 'category.deactivated') : 'category.updated',
        entityType: 'category',
        entityId: id,
        entityLabel: after.name,
        ...changes,
      });
    }
  });
}

export async function deleteCategory(actor, id) {
  await withTransaction(async (db) => {
    const category = await requireCategory(id, db);
    const { rows } = await db.query('SELECT count(*) AS total FROM complaints WHERE category_id = $1', [id]);
    if (rows[0].total > 0) {
      throw ApiError.conflict(
        `"${category.name}" is used by ${rows[0].total} complaint(s), so it can't be deleted. Deactivate it instead to hide it from new complaints.`,
        'CATEGORY_IN_USE',
      );
    }
    await db.query('UPDATE predefined_problems SET deleted_at = now() WHERE category_id = $1 AND deleted_at IS NULL', [id]);
    await db.query('UPDATE complaint_categories SET deleted_at = now() WHERE id = $1', [id]);
    await recordAdminAction(db, actor, {
      action: 'category.deleted',
      entityType: 'category',
      entityId: id,
      entityLabel: category.name,
      previous: categoryView(category),
    });
  });
}

export async function reorderCategories(actor, ids) {
  await withTransaction(async (db) => {
    for (const [index, id] of ids.entries()) {
      await db.query('UPDATE complaint_categories SET display_order = $2 WHERE id = $1 AND deleted_at IS NULL', [id, (index + 1) * 10]);
    }
    await recordAdminAction(db, actor, { action: 'category.reordered', entityType: 'category', next: { order: ids } });
  });
}

// ─── Problems ───────────────────────────────────────────────────────────────

export async function createProblem(actor, categoryId, input) {
  return withTransaction(async (db) => {
    const category = await requireCategory(categoryId, db);
    try {
      const { rows } = await db.query(
        `INSERT INTO predefined_problems (category_id, title, description, is_other, is_active, display_order)
         VALUES ($1, $2, $3, $4, $5,
                 COALESCE((SELECT max(display_order) FROM predefined_problems WHERE category_id = $1 AND NOT is_other AND deleted_at IS NULL), 0) + 10)
         RETURNING *`,
        [categoryId, input.title, input.description, input.isOther, input.isActive],
      );
      await recordAdminAction(db, actor, {
        action: 'problem.created',
        entityType: 'problem',
        entityId: rows[0].id,
        entityLabel: `${category.name} › ${rows[0].title}`,
        next: problemView(rows[0]),
      });
      return rows[0].id;
    } catch (err) {
      return rethrowUnique(err, PROBLEM_UNIQUE);
    }
  });
}

export async function updateProblem(actor, id, input) {
  await withTransaction(async (db) => {
    const before = await requireProblem(id, db);
    let after;
    try {
      const { rows } = await db.query(
        `UPDATE predefined_problems
            SET title = COALESCE($2, title), description = $3, is_other = COALESCE($4, is_other), is_active = COALESCE($5, is_active)
          WHERE id = $1 RETURNING *`,
        [id, input.title ?? null, input.description === undefined ? before.description : input.description, input.isOther ?? null, input.isActive ?? null],
      );
      after = rows[0];
    } catch (err) {
      rethrowUnique(err, PROBLEM_UNIQUE);
    }
    const changes = diff(problemView(before), problemView(after));
    if (changes) {
      await recordAdminAction(db, actor, {
        action: 'problem.updated',
        entityType: 'problem',
        entityId: id,
        entityLabel: `${before.category_name} › ${after.title}`,
        ...changes,
      });
    }
  });
}

export async function deleteProblem(actor, id) {
  await withTransaction(async (db) => {
    const problem = await requireProblem(id, db);
    const { rows } = await db.query('SELECT count(*) AS total FROM complaints WHERE problem_id = $1', [id]);
    if (rows[0].total > 0) {
      throw ApiError.conflict(
        `"${problem.title}" is used by ${rows[0].total} complaint(s), so it can't be deleted. Deactivate it instead.`,
        'PROBLEM_IN_USE',
      );
    }
    await db.query('UPDATE predefined_problems SET deleted_at = now() WHERE id = $1', [id]);
    await recordAdminAction(db, actor, {
      action: 'problem.deleted',
      entityType: 'problem',
      entityId: id,
      entityLabel: `${problem.category_name} › ${problem.title}`,
      previous: problemView(problem),
    });
  });
}

export async function reorderProblems(actor, categoryId, ids) {
  await withTransaction(async (db) => {
    const category = await requireCategory(categoryId, db);
    for (const [index, id] of ids.entries()) {
      await db.query(
        'UPDATE predefined_problems SET display_order = $3 WHERE id = $1 AND category_id = $2 AND deleted_at IS NULL',
        [id, categoryId, (index + 1) * 10],
      );
    }
    await recordAdminAction(db, actor, {
      action: 'problem.reordered',
      entityType: 'category',
      entityId: categoryId,
      entityLabel: category.name,
      next: { order: ids },
    });
  });
}

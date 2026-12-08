-- Link maintenance staff to their department.
--
-- Staff added or edited in the app were saved with the department as plain text
-- only, so maintenance_staff.department_id stayed empty. Supervisors' staff
-- lists, team workload, department staff counts and staff analytics all use
-- department_id. Only empty links are filled in; nothing is overwritten.

-- 1. The typed department matches a department's name.
UPDATE maintenance_staff ms
   SET department_id = d.id
  FROM departments d
 WHERE ms.department_id IS NULL
   AND d.deleted_at IS NULL
   AND lower(btrim(ms.department)) = lower(d.name);

-- 2. Otherwise: the department responsible for the staff member's category.
UPDATE maintenance_staff ms
   SET department_id = d.id
  FROM complaint_categories c
  JOIN departments d ON d.id = c.department_id AND d.is_active AND d.deleted_at IS NULL
 WHERE ms.department_id IS NULL
   AND c.id = ms.category_id;

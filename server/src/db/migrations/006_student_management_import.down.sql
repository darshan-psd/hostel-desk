-- Manual rollback for 006_student_management_import.sql (the migrator ignores this file).
-- Back up first. Students created by manual entry or Excel import stay in
-- student_registry (their extra columns are dropped); nothing else is deleted.
BEGIN;
ALTER TABLE students
  DROP COLUMN IF EXISTS alternate_mobile, DROP COLUMN IF EXISTS batch,
  DROP COLUMN IF EXISTS admission_date, DROP COLUMN IF EXISTS bed_number;
DROP INDEX IF EXISTS students_registry_idx;
DROP INDEX IF EXISTS students_department_idx;
DROP INDEX IF EXISTS student_registry_email_key;
DROP INDEX IF EXISTS student_registry_email_idx;
DROP INDEX IF EXISTS student_registry_allocated_room_idx;
DROP INDEX IF EXISTS student_registry_source_idx;
DROP INDEX IF EXISTS student_registry_name_idx;
ALTER TABLE student_registry
  DROP COLUMN IF EXISTS alternate_mobile, DROP COLUMN IF EXISTS course, DROP COLUMN IF EXISTS batch,
  DROP COLUMN IF EXISTS admission_date, DROP COLUMN IF EXISTS expected_graduation_date,
  DROP COLUMN IF EXISTS allocated_room_id, DROP COLUMN IF EXISTS bed_number, DROP COLUMN IF EXISTS source,
  DROP COLUMN IF EXISTS import_session_id, DROP COLUMN IF EXISTS created_by, DROP COLUMN IF EXISTS updated_by,
  DROP COLUMN IF EXISTS deactivated_at, DROP COLUMN IF EXISTS deactivation_reason;
DROP TABLE IF EXISTS student_import_rows;
DROP TABLE IF EXISTS student_import_sessions;
DROP TABLE IF EXISTS academic_departments;
DELETE FROM schema_migrations WHERE filename = '006_student_management_import.sql';
COMMIT;

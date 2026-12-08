-- Manual rollback for 008_outpass_gatepass.sql (the migrator ignores this file).
-- Back up first: this deletes every outpass, approval, assignment and outpass
-- audit record. The mentor / hod / dean role names stay allowed, because faculty
-- accounts may exist; deactivate those accounts in Admin > Management Users first.
-- Remove the stored files under <UPLOAD_DIR>/outpass-* separately.
BEGIN;
DROP TABLE IF EXISTS outpass_report_deliveries, outpass_report_schedules, outpass_audit_logs, outpass_notifications,
  outpass_attachments, outpass_documents, outpass_approvals, outpass_requests, outpass_counters, outpass_policies, outpass_types;
DROP FUNCTION IF EXISTS guard_outpass_request(), guard_outpass_approval();
DROP DOMAIN IF EXISTS outpass_status;
DROP VIEW IF EXISTS student_outpass_authorities;
DROP TABLE IF EXISTS dean_assignments, hod_assignments, mentor_assignments;
ALTER TABLE management_staff DROP CONSTRAINT IF EXISTS management_staff_user_role_key;
ALTER TABLE students DROP COLUMN IF EXISTS section;
ALTER TABLE student_registry DROP COLUMN IF EXISTS section;
ALTER TABLE academic_departments DROP COLUMN IF EXISTS school_id;
DROP TABLE IF EXISTS schools;
DELETE FROM notifications WHERE type LIKE 'outpass.%';
DELETE FROM schema_migrations WHERE filename = '008_outpass_gatepass.sql';
COMMIT;

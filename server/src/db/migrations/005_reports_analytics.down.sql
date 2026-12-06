-- Manual rollback for 005_reports_analytics.sql. Not run by the migrator (the
-- file name does not match its pattern). Back up first: npm run db:backup.
--   psql "$DATABASE_URL" -f server/src/db/migrations/005_reports_analytics.down.sql
-- Generated PDF files under storage/uploads/reports/ can be removed afterwards.
BEGIN;
DROP TABLE IF EXISTS report_audit_logs;
DROP TABLE IF EXISTS report_delivery_logs;
DROP TABLE IF EXISTS generated_reports;
DROP TABLE IF EXISTS report_schedules;
DROP INDEX IF EXISTS complaints_escalated_idx;
DROP INDEX IF EXISTS feedback_complaint_created_idx;
DELETE FROM schema_migrations WHERE filename = '005_reports_analytics.sql';
COMMIT;

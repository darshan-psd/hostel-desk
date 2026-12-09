-- Manual rollback for 009_outpass_warden_approval.sql (the migrator ignores this file).
-- Only possible while no application is at or past the warden stage under the new rules.
-- Back up first. Re-create the 008 guard_outpass_request() function from 008_outpass_gatepass.sql afterwards.
BEGIN;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM outpass_requests WHERE status IN ('PENDING_WARDEN', 'REJECTED_BY_WARDEN'))
     OR EXISTS (SELECT 1 FROM outpass_approvals WHERE approval_level = 4 AND status IN ('APPROVED', 'REJECTED')) THEN
    RAISE EXCEPTION 'Warden decisions exist; rolling back would lose approval history';
  END IF;
END $$;
ALTER TABLE outpass_approvals DISABLE TRIGGER outpass_approvals_guard;
DELETE FROM outpass_approvals WHERE approval_level = 4;
ALTER TABLE outpass_approvals ENABLE TRIGGER outpass_approvals_guard;
DROP INDEX IF EXISTS outpass_requests_warden_idx;
ALTER TABLE outpass_approvals DROP CONSTRAINT outpass_approvals_level_role_check;
ALTER TABLE outpass_approvals ADD CONSTRAINT outpass_approvals_level_role_check CHECK ((approval_level, approver_role) IN ((1, 'MENTOR'), (2, 'HOD'), (3, 'DEAN')));
ALTER TABLE outpass_requests DROP CONSTRAINT outpass_requests_current_approval_level_check;
ALTER TABLE outpass_requests ADD CONSTRAINT outpass_requests_current_approval_level_check CHECK (current_approval_level BETWEEN 1 AND 3);
ALTER DOMAIN outpass_status DROP CONSTRAINT outpass_status_check;
ALTER DOMAIN outpass_status ADD CONSTRAINT outpass_status_check CHECK (VALUE IN (
  'DRAFT', 'PENDING_MENTOR', 'PENDING_HOD', 'PENDING_DEAN', 'APPROVED',
  'REJECTED_BY_MENTOR', 'REJECTED_BY_HOD', 'REJECTED_BY_DEAN', 'CANCELLED', 'EXPIRED', 'REVOKED'));
DELETE FROM schema_migrations WHERE filename = '009_outpass_warden_approval.sql';
COMMIT;

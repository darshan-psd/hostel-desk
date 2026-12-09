-- The Hostel Warden becomes the fourth and final approval stage:
-- Student → Mentor → HOD → Dean → Warden → outpass generation.
-- Additive: no row is deleted. Undecided applications gain a WAITING warden stage
-- (the warden captured at submission); outpasses approved before this migration
-- keep their three approvals and stay valid.

ALTER DOMAIN outpass_status DROP CONSTRAINT outpass_status_check;
ALTER DOMAIN outpass_status ADD CONSTRAINT outpass_status_check CHECK (VALUE IN (
  'DRAFT', 'PENDING_MENTOR', 'PENDING_HOD', 'PENDING_DEAN', 'PENDING_WARDEN', 'APPROVED',
  'REJECTED_BY_MENTOR', 'REJECTED_BY_HOD', 'REJECTED_BY_DEAN', 'REJECTED_BY_WARDEN', 'CANCELLED', 'EXPIRED', 'REVOKED'));

ALTER TABLE outpass_requests DROP CONSTRAINT outpass_requests_current_approval_level_check;
ALTER TABLE outpass_requests ADD CONSTRAINT outpass_requests_current_approval_level_check CHECK (current_approval_level BETWEEN 1 AND 4);

ALTER TABLE outpass_approvals DROP CONSTRAINT outpass_approvals_level_role_check;
ALTER TABLE outpass_approvals ADD CONSTRAINT outpass_approvals_level_role_check
  CHECK ((approval_level, approver_role) IN ((1, 'MENTOR'), (2, 'HOD'), (3, 'DEAN'), (4, 'WARDEN')));

CREATE INDEX outpass_requests_warden_idx ON outpass_requests (warden_id, status);

-- Undecided applications now also need the warden.
INSERT INTO outpass_approvals (outpass_id, approval_level, approver_role, approver_id, approver_name, status)
SELECT o.id, 4, 'WARDEN', o.warden_id, COALESCE(o.snapshot->>'wardenName', u.full_name), 'WAITING'
  FROM outpass_requests o JOIN users u ON u.id = o.warden_id
 WHERE o.status IN ('PENDING_MENTOR', 'PENDING_HOD', 'PENDING_DEAN')
   AND NOT EXISTS (SELECT 1 FROM outpass_approvals a WHERE a.outpass_id = o.id AND a.approval_level = 4);

-- Backstop for the application's state machine, now with the warden stage.
CREATE OR REPLACE FUNCTION guard_outpass_request() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  approved INTEGER;
  stages INTEGER;
BEGIN
  IF OLD.status <> 'DRAFT' AND (NEW.student_id, NEW.outpass_number, NEW.outpass_type_id, NEW.reason, NEW.destination, NEW.requested_exit_at, NEW.requested_return_at, NEW.submitted_at)
       IS DISTINCT FROM (OLD.student_id, OLD.outpass_number, OLD.outpass_type_id, OLD.reason, OLD.destination, OLD.requested_exit_at, OLD.requested_return_at, OLD.submitted_at) THEN
    RAISE EXCEPTION 'A submitted outpass application cannot be edited';
  END IF;
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF (OLD.status::text, NEW.status::text) NOT IN (
       ('DRAFT', 'PENDING_MENTOR'),
       ('PENDING_MENTOR', 'PENDING_HOD'), ('PENDING_MENTOR', 'REJECTED_BY_MENTOR'), ('PENDING_MENTOR', 'CANCELLED'),
       ('PENDING_HOD', 'PENDING_DEAN'), ('PENDING_HOD', 'REJECTED_BY_HOD'), ('PENDING_HOD', 'CANCELLED'),
       ('PENDING_DEAN', 'PENDING_WARDEN'), ('PENDING_DEAN', 'REJECTED_BY_DEAN'), ('PENDING_DEAN', 'CANCELLED'),
       ('PENDING_WARDEN', 'APPROVED'), ('PENDING_WARDEN', 'REJECTED_BY_WARDEN'), ('PENDING_WARDEN', 'CANCELLED'),
       ('APPROVED', 'EXPIRED'), ('APPROVED', 'REVOKED')) THEN
    RAISE EXCEPTION 'Outpass cannot change from % to %', OLD.status, NEW.status;
  END IF;
  SELECT count(*) FILTER (WHERE status = 'APPROVED'), count(*) INTO approved, stages FROM outpass_approvals WHERE outpass_id = NEW.id;
  IF (NEW.status = 'PENDING_HOD' AND approved <> 1) OR (NEW.status = 'PENDING_DEAN' AND approved <> 2)
     OR (NEW.status = 'PENDING_WARDEN' AND approved <> 3) OR (NEW.status = 'APPROVED' AND (approved <> 4 OR stages <> 4)) THEN
    RAISE EXCEPTION 'Outpass % is missing an earlier approval', NEW.outpass_number;
  END IF;
  RETURN NEW;
END;
$$;

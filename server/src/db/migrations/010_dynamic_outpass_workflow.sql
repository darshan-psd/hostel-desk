-- Dynamic outpass workflows (additive; no row is deleted).
--   Working day: MENTOR → HOD → AD → DEAN → WARDEN
--   Holiday:     MENTOR → HOD → AD → (DEAN skipped by policy) → WARDEN
--   Emergency:   authorized MENTOR / AD / DEAN (policy) → WARDEN; other stages bypassed with authorization
-- Each request stores its own stage rows, so earlier requests keep the workflow they were submitted under.

-- ─── AD role ────────────────────────────────────────────────────────────────
ALTER DOMAIN user_role DROP CONSTRAINT user_role_check;
ALTER DOMAIN user_role ADD CONSTRAINT user_role_check
  CHECK (VALUE IN ('student', 'admin', 'staff', 'warden', 'estate_manager', 'supervisor', 'mentor', 'hod', 'ad', 'dean'));
ALTER DOMAIN actor_role DROP CONSTRAINT actor_role_check;
ALTER DOMAIN actor_role ADD CONSTRAINT actor_role_check
  CHECK (VALUE IN ('student', 'admin', 'staff', 'warden', 'estate_manager', 'supervisor', 'mentor', 'hod', 'ad', 'dean', 'system'));
ALTER TABLE management_staff DROP CONSTRAINT management_staff_role_check;
ALTER TABLE management_staff ADD CONSTRAINT management_staff_role_check
  CHECK (role IN ('warden', 'estate_manager', 'supervisor', 'mentor', 'hod', 'ad', 'dean'));

-- An AD covers a school, or the whole university (school_id NULL), like a dean.
CREATE TABLE ad_assignments (
  id           INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ad_id        INTEGER     NOT NULL,
  ad_role      user_role   NOT NULL DEFAULT 'ad' CHECK (ad_role = 'ad'),
  school_id    INTEGER     REFERENCES schools (id) ON DELETE RESTRICT,
  assigned_by  INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  ended_by     INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  ended_at     TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ad_assignments_ad_fk FOREIGN KEY (ad_id, ad_role) REFERENCES management_staff (user_id, role) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX ad_assignments_school_key ON ad_assignments (COALESCE(school_id, 0)) WHERE ended_at IS NULL;
CREATE INDEX ad_assignments_ad_idx ON ad_assignments (ad_id) WHERE ended_at IS NULL;
CREATE TRIGGER ad_assignments_set_updated_at BEFORE UPDATE ON ad_assignments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Same view as 008, with ad_id appended.
CREATE OR REPLACE VIEW student_outpass_authorities AS
SELECT s.user_id AS student_id, u.full_name, u.email, u.mobile, u.is_active AND u.deleted_at IS NULL AS user_active,
       s.register_number, s.department, s.academic_year, s.section, s.account_status, s.academic_status,
       ad.id AS department_id, sc.id AS school_id, sc.name AS school_name,
       h.id AS hostel_id, h.name AS hostel_name, b.id AS block_id, b.name AS block_name, r.id AS room_id, r.room_number,
       COALESCE(m1.mentor_id, m2.mentor_id) AS mentor_id,
       CASE WHEN m1.mentor_id IS NOT NULL THEN 'student' WHEN m2.mentor_id IS NOT NULL THEN 'class' END AS mentor_source,
       hod.hod_id, COALESCE(d1.dean_id, d2.dean_id) AS dean_id, w.user_id AS warden_id,
       COALESCE(a1.ad_id, a2.ad_id) AS ad_id
  FROM students s
  JOIN users u ON u.id = s.user_id
  LEFT JOIN student_registry sr ON sr.id = s.registry_id OR (s.registry_id IS NULL AND sr.register_number = s.register_number)
  LEFT JOIN academic_departments ad ON lower(ad.name) = lower(s.department) AND ad.deleted_at IS NULL
  LEFT JOIN schools sc ON sc.id = ad.school_id AND sc.deleted_at IS NULL
  LEFT JOIN room_assignments ra ON ra.student_id = s.user_id AND ra.vacated_at IS NULL
  LEFT JOIN rooms r ON r.id = ra.room_id
  LEFT JOIN blocks b ON b.id = r.block_id
  LEFT JOIN hostels h ON h.id = b.hostel_id
  LEFT JOIN LATERAL (
    SELECT ma.mentor_id FROM mentor_assignments ma
     WHERE ma.ended_at IS NULL AND (ma.student_id = s.user_id OR ma.registry_id = sr.id)
     ORDER BY ma.id DESC LIMIT 1) m1 ON TRUE
  LEFT JOIN LATERAL (
    SELECT ma.mentor_id FROM mentor_assignments ma
     WHERE ma.ended_at IS NULL AND ma.department_id = ad.id AND ma.academic_year = s.academic_year
       AND (ma.section IS NULL OR ma.section = s.section)
     ORDER BY ma.section NULLS LAST LIMIT 1) m2 ON TRUE
  LEFT JOIN hod_assignments hod ON hod.department_id = ad.id AND hod.ended_at IS NULL
  LEFT JOIN dean_assignments d1 ON d1.school_id = sc.id AND d1.ended_at IS NULL
  LEFT JOIN dean_assignments d2 ON d2.school_id IS NULL AND d2.ended_at IS NULL
  LEFT JOIN LATERAL (
    SELECT ms.user_id FROM management_hostel_scopes hs
      JOIN management_staff ms ON ms.user_id = hs.user_id AND ms.role = 'warden'
      JOIN users wu ON wu.id = ms.user_id AND wu.is_active AND wu.deleted_at IS NULL
     WHERE hs.hostel_id = h.id AND (hs.block_id IS NULL OR hs.block_id = b.id)
     ORDER BY hs.block_id IS NULL, ms.user_id LIMIT 1) w ON TRUE
  LEFT JOIN ad_assignments a1 ON a1.school_id = sc.id AND a1.ended_at IS NULL
  LEFT JOIN ad_assignments a2 ON a2.school_id IS NULL AND a2.ended_at IS NULL;

-- ─── University calendar ────────────────────────────────────────────────────
-- WEEKLY rules give the default for a weekday; DATE_RANGE rules override them for specific dates.
CREATE TABLE university_calendar (
  id          INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        TEXT        NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  rule_type   TEXT        NOT NULL CHECK (rule_type IN ('WEEKLY', 'DATE_RANGE')),
  weekday     SMALLINT    CHECK (weekday BETWEEN 0 AND 6),
  start_date  DATE,
  end_date    DATE,
  day_type    TEXT        NOT NULL CHECK (day_type IN ('HOLIDAY', 'WORKING_DAY')),
  category    TEXT        NOT NULL CHECK (category IN ('WEEKLY_HOLIDAY', 'UNIVERSITY_HOLIDAY', 'SEMESTER_HOLIDAY', 'SPECIAL_WORKING_DAY', 'OTHER')),
  notes       TEXT        CHECK (char_length(notes) <= 500),
  is_active   BOOLEAN     NOT NULL DEFAULT TRUE,
  created_by  INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  updated_by  INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ,
  CONSTRAINT university_calendar_shape_check CHECK (
    (rule_type = 'WEEKLY' AND weekday IS NOT NULL AND start_date IS NULL AND end_date IS NULL)
    OR (rule_type = 'DATE_RANGE' AND weekday IS NULL AND start_date IS NOT NULL AND end_date >= start_date AND end_date - start_date <= 366))
);
CREATE UNIQUE INDEX university_calendar_weekly_key ON university_calendar (weekday) WHERE rule_type = 'WEEKLY' AND is_active AND deleted_at IS NULL;
CREATE INDEX university_calendar_range_idx ON university_calendar (start_date, end_date) WHERE rule_type = 'DATE_RANGE' AND is_active AND deleted_at IS NULL;
CREATE TRIGGER university_calendar_set_updated_at BEFORE UPDATE ON university_calendar FOR EACH ROW EXECUTE FUNCTION set_updated_at();
-- Default configuration; administrators change it in Admin > University Calendar.
INSERT INTO university_calendar (name, rule_type, weekday, day_type, category) VALUES ('Sunday', 'WEEKLY', 0, 'HOLIDAY', 'WEEKLY_HOLIDAY');

-- ─── Policy: who may authorize an emergency ────────────────────────────────
ALTER TABLE outpass_policies ADD COLUMN emergency_approver_roles TEXT[] NOT NULL DEFAULT '{mentor,ad,dean}'
  CHECK (cardinality(emergency_approver_roles) >= 1 AND emergency_approver_roles <@ ARRAY['mentor', 'hod', 'ad', 'dean']);

-- ─── Requests ───────────────────────────────────────────────────────────────
ALTER DOMAIN outpass_status DROP CONSTRAINT outpass_status_check;
ALTER DOMAIN outpass_status ADD CONSTRAINT outpass_status_check CHECK (VALUE IN (
  'DRAFT', 'PENDING_MENTOR', 'PENDING_HOD', 'PENDING_AD', 'PENDING_DEAN', 'PENDING_EMERGENCY_APPROVAL', 'PENDING_WARDEN', 'APPROVED',
  'REJECTED_BY_MENTOR', 'REJECTED_BY_HOD', 'REJECTED_BY_AD', 'REJECTED_BY_DEAN', 'REJECTED_BY_WARDEN', 'CANCELLED', 'EXPIRED', 'REVOKED'));

ALTER TABLE outpass_requests
  ADD COLUMN request_type     TEXT    NOT NULL DEFAULT 'NORMAL' CHECK (request_type IN ('NORMAL', 'EMERGENCY')),
  ADD COLUMN priority         TEXT    NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('NORMAL', 'HIGH_PRIORITY')),
  ADD COLUMN emergency_reason TEXT    CHECK (char_length(emergency_reason) <= 1000),
  ADD COLUMN day_type         TEXT    CHECK (day_type IN ('WORKING_DAY', 'HOLIDAY')),
  ADD COLUMN calendar_rule    JSONB,
  ADD COLUMN workflow         JSONB,
  ADD COLUMN workflow_version INTEGER REFERENCES outpass_policies (id) ON DELETE RESTRICT,
  ADD COLUMN ad_id            INTEGER REFERENCES users (id) ON DELETE RESTRICT,
  ADD CONSTRAINT outpass_requests_type_priority_check CHECK ((request_type = 'EMERGENCY') = (priority = 'HIGH_PRIORITY')),
  ADD CONSTRAINT outpass_requests_emergency_check CHECK (request_type = 'NORMAL' OR status = 'DRAFT' OR char_length(btrim(COALESCE(emergency_reason, ''))) >= 5);
CREATE INDEX outpass_requests_ad_idx ON outpass_requests (ad_id, status);
CREATE INDEX outpass_requests_priority_idx ON outpass_requests (priority) WHERE priority = 'HIGH_PRIORITY';

-- The dean is optional on holidays, and the AD did not exist for earlier requests.
ALTER TABLE outpass_requests DROP CONSTRAINT outpass_requests_submitted_check;
ALTER TABLE outpass_requests ADD CONSTRAINT outpass_requests_submitted_check CHECK (status = 'DRAFT' OR (
  outpass_number IS NOT NULL AND submitted_at IS NOT NULL AND snapshot IS NOT NULL
  AND num_nulls(department_id, hostel_id, room_id, mentor_id, hod_id, warden_id) = 0));
ALTER TABLE outpass_requests DROP CONSTRAINT outpass_requests_current_approval_level_check;
ALTER TABLE outpass_requests ADD CONSTRAINT outpass_requests_current_approval_level_check CHECK (current_approval_level BETWEEN 1 AND 5);

-- Requests submitted before this migration: a working-day, normal request with the stages they have.
UPDATE outpass_requests o SET day_type = 'WORKING_DAY', workflow_version = (o.snapshot->>'policyId')::int,
       workflow = jsonb_build_object('key', 'LEGACY', 'stages', (SELECT jsonb_agg(a.approver_role ORDER BY a.approval_level) FROM outpass_approvals a WHERE a.outpass_id = o.id))
 WHERE o.status <> 'DRAFT';

-- ─── Stages ─────────────────────────────────────────────────────────────────
-- Canonical levels: 1 MENTOR, 2 HOD, 3 AD, 4 DEAN, 5 WARDEN. Renumber existing rows (DEAN 3→4, WARDEN 4→5).
ALTER TABLE outpass_approvals DISABLE TRIGGER outpass_approvals_guard;
ALTER TABLE outpass_approvals DROP CONSTRAINT outpass_approvals_level_role_check;
UPDATE outpass_approvals SET approval_level = 5 WHERE approver_role = 'WARDEN';
UPDATE outpass_approvals SET approval_level = 4 WHERE approver_role = 'DEAN';
ALTER TABLE outpass_approvals ENABLE TRIGGER outpass_approvals_guard;
UPDATE outpass_requests SET current_approval_level = current_approval_level + 1 WHERE status IN ('PENDING_DEAN', 'PENDING_WARDEN');
ALTER TABLE outpass_approvals ADD CONSTRAINT outpass_approvals_level_role_check
  CHECK ((approval_level, approver_role) IN ((1, 'MENTOR'), (2, 'HOD'), (3, 'AD'), (4, 'DEAN'), (5, 'WARDEN')));

ALTER TABLE outpass_approvals DROP CONSTRAINT outpass_approvals_status_check;
ALTER TABLE outpass_approvals ADD CONSTRAINT outpass_approvals_status_check
  CHECK (status IN ('WAITING', 'PENDING', 'APPROVED', 'REJECTED', 'CLOSED', 'SKIPPED_BY_POLICY', 'BYPASSED_WITH_AUTHORIZATION'));
ALTER TABLE outpass_approvals DROP CONSTRAINT outpass_approvals_decided_check;
ALTER TABLE outpass_approvals ADD CONSTRAINT outpass_approvals_decided_check
  CHECK ((status IN ('APPROVED', 'REJECTED', 'BYPASSED_WITH_AUTHORIZATION')) = (action_at IS NOT NULL));
ALTER TABLE outpass_approvals ALTER COLUMN approver_id DROP NOT NULL, ALTER COLUMN approver_name DROP NOT NULL;
ALTER TABLE outpass_approvals
  ADD COLUMN bypassed_by   INTEGER REFERENCES users (id) ON DELETE RESTRICT,
  ADD COLUMN bypass_reason TEXT    CHECK (char_length(bypass_reason) <= 1000),
  ADD CONSTRAINT outpass_approvals_approver_check CHECK (status = 'SKIPPED_BY_POLICY' OR approver_id IS NOT NULL),
  ADD CONSTRAINT outpass_approvals_bypass_check CHECK (
    (status = 'BYPASSED_WITH_AUTHORIZATION') = (bypassed_by IS NOT NULL)
    AND (status <> 'BYPASSED_WITH_AUTHORIZATION' OR char_length(btrim(COALESCE(bypass_reason, ''))) >= 5));

CREATE OR REPLACE FUNCTION guard_outpass_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status IN ('APPROVED', 'REJECTED', 'SKIPPED_BY_POLICY', 'BYPASSED_WITH_AUTHORIZATION') THEN
    RAISE EXCEPTION 'Outpass approval history cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;

-- Backstop for the workflow engine, generic over the stages a request has.
CREATE OR REPLACE FUNCTION guard_outpass_request() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  stage TEXT;
  blocking INTEGER;
BEGIN
  IF OLD.status <> 'DRAFT' AND (NEW.student_id, NEW.outpass_number, NEW.outpass_type_id, NEW.reason, NEW.destination, NEW.requested_exit_at, NEW.requested_return_at,
                                NEW.submitted_at, NEW.request_type, NEW.priority, NEW.day_type, NEW.workflow, NEW.emergency_reason)
       IS DISTINCT FROM (OLD.student_id, OLD.outpass_number, OLD.outpass_type_id, OLD.reason, OLD.destination, OLD.requested_exit_at, OLD.requested_return_at,
                         OLD.submitted_at, OLD.request_type, OLD.priority, OLD.day_type, OLD.workflow, OLD.emergency_reason) THEN
    RAISE EXCEPTION 'A submitted outpass application cannot be edited';
  END IF;
  IF NEW.status = OLD.status THEN RETURN NEW; END IF;
  IF NOT (
       (OLD.status = 'DRAFT' AND NEW.status IN ('PENDING_MENTOR', 'PENDING_EMERGENCY_APPROVAL'))
    OR (OLD.status::text LIKE 'PENDING_%' AND (NEW.status::text LIKE 'PENDING_%' OR NEW.status::text LIKE 'REJECTED_BY_%' OR NEW.status IN ('CANCELLED', 'APPROVED')))
    OR (OLD.status = 'APPROVED' AND NEW.status IN ('EXPIRED', 'REVOKED'))) THEN
    RAISE EXCEPTION 'Outpass cannot change from % to %', OLD.status, NEW.status;
  END IF;
  IF NEW.status::text LIKE 'PENDING_%' AND NEW.status <> 'PENDING_EMERGENCY_APPROVAL' THEN
    stage := substr(NEW.status::text, 9);
    SELECT count(*) INTO blocking FROM outpass_approvals a
     WHERE a.outpass_id = NEW.id AND (
       (a.approver_role = stage AND a.status <> 'PENDING')
       OR (a.approval_level < (SELECT approval_level FROM outpass_approvals WHERE outpass_id = NEW.id AND approver_role = stage)
           AND a.status NOT IN ('APPROVED', 'SKIPPED_BY_POLICY', 'BYPASSED_WITH_AUTHORIZATION')));
    IF blocking > 0 OR NOT EXISTS (SELECT 1 FROM outpass_approvals WHERE outpass_id = NEW.id AND approver_role = stage) THEN
      RAISE EXCEPTION 'Outpass % is missing an earlier approval', NEW.outpass_number;
    END IF;
  ELSIF NEW.status = 'APPROVED' THEN
    IF EXISTS (SELECT 1 FROM outpass_approvals WHERE outpass_id = NEW.id AND status NOT IN ('APPROVED', 'SKIPPED_BY_POLICY', 'BYPASSED_WITH_AUTHORIZATION'))
       OR NOT EXISTS (SELECT 1 FROM outpass_approvals WHERE outpass_id = NEW.id AND approver_role = 'WARDEN' AND status = 'APPROVED') THEN
      RAISE EXCEPTION 'Outpass % is missing an earlier approval', NEW.outpass_number;
    END IF;
  ELSIF NEW.status::text LIKE 'REJECTED_BY_%' THEN
    IF NOT EXISTS (SELECT 1 FROM outpass_approvals WHERE outpass_id = NEW.id AND approver_role = substr(NEW.status::text, 13) AND status = 'REJECTED') THEN
      RAISE EXCEPTION 'Outpass % has no matching rejection', NEW.outpass_number;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

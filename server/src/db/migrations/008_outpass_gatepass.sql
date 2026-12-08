-- 008 — DSU GatePass: student outpasses with Mentor → HOD → Dean approval.
-- Additive only: new tables, new nullable columns and three new roles. No
-- existing row is deleted or rewritten.
-- Manual rollback: 008_outpass_gatepass.down.sql (not run by the migrator).

-- ─── Roles ──────────────────────────────────────────────────────────────────
ALTER DOMAIN user_role DROP CONSTRAINT user_role_check;
ALTER DOMAIN user_role ADD CONSTRAINT user_role_check
  CHECK (VALUE IN ('student', 'admin', 'staff', 'warden', 'estate_manager', 'supervisor', 'mentor', 'hod', 'dean'));
ALTER DOMAIN actor_role DROP CONSTRAINT actor_role_check;
ALTER DOMAIN actor_role ADD CONSTRAINT actor_role_check
  CHECK (VALUE IN ('student', 'admin', 'staff', 'warden', 'estate_manager', 'supervisor', 'mentor', 'hod', 'dean', 'system'));
ALTER TABLE management_staff DROP CONSTRAINT management_staff_role_check;
ALTER TABLE management_staff ADD CONSTRAINT management_staff_role_check
  CHECK (role IN ('warden', 'estate_manager', 'supervisor', 'mentor', 'hod', 'dean'));
-- Lets the assignment tables pin the role with a composite foreign key.
ALTER TABLE management_staff ADD CONSTRAINT management_staff_user_role_key UNIQUE (user_id, role);

-- ─── Academic structure ─────────────────────────────────────────────────────
CREATE TABLE schools (
  id          INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        TEXT        NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  code        TEXT        NOT NULL CHECK (code ~ '^[A-Z0-9&-]{1,20}$'),
  is_active   BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ
);
CREATE UNIQUE INDEX schools_name_key ON schools (lower(name)) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX schools_code_key ON schools (code) WHERE deleted_at IS NULL;
CREATE TRIGGER schools_set_updated_at BEFORE UPDATE ON schools FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE academic_departments ADD COLUMN school_id INTEGER REFERENCES schools (id) ON DELETE RESTRICT;
CREATE INDEX academic_departments_school_idx ON academic_departments (school_id);

ALTER TABLE students         ADD COLUMN section TEXT CHECK (section ~ '^[A-Z0-9-]{1,10}$');
ALTER TABLE student_registry ADD COLUMN section TEXT CHECK (section ~ '^[A-Z0-9-]{1,10}$');

-- ─── Faculty assignments (ended, never deleted) ─────────────────────────────
-- Wardens keep using management_hostel_scopes.
CREATE TABLE mentor_assignments (
  id             INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  mentor_id      INTEGER     NOT NULL,
  mentor_role    user_role   NOT NULL DEFAULT 'mentor' CHECK (mentor_role = 'mentor'),
  -- Exactly one target: a student (roster entry or account) or a class.
  registry_id    INTEGER     REFERENCES student_registry (id) ON DELETE RESTRICT,
  student_id     INTEGER     REFERENCES students (user_id) ON DELETE RESTRICT,
  department_id  INTEGER     REFERENCES academic_departments (id) ON DELETE RESTRICT,
  academic_year  SMALLINT    CHECK (academic_year BETWEEN 1 AND 6),
  section        TEXT        CHECK (section ~ '^[A-Z0-9-]{1,10}$'),
  assigned_by    INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  ended_by       INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  ended_at       TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT mentor_assignments_mentor_fk FOREIGN KEY (mentor_id, mentor_role) REFERENCES management_staff (user_id, role) ON DELETE RESTRICT,
  CONSTRAINT mentor_assignments_target_check CHECK (
    num_nonnulls(registry_id, student_id, department_id) = 1
    AND (department_id IS NULL) = (academic_year IS NULL)
    AND (section IS NULL OR department_id IS NOT NULL))
);
CREATE UNIQUE INDEX mentor_assignments_registry_key ON mentor_assignments (registry_id) WHERE ended_at IS NULL AND registry_id IS NOT NULL;
CREATE UNIQUE INDEX mentor_assignments_student_key ON mentor_assignments (student_id) WHERE ended_at IS NULL AND student_id IS NOT NULL;
CREATE UNIQUE INDEX mentor_assignments_class_key ON mentor_assignments (department_id, academic_year, COALESCE(section, '')) WHERE ended_at IS NULL AND department_id IS NOT NULL;
CREATE INDEX mentor_assignments_mentor_idx ON mentor_assignments (mentor_id) WHERE ended_at IS NULL;

CREATE TABLE hod_assignments (
  id             INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hod_id         INTEGER     NOT NULL,
  hod_role       user_role   NOT NULL DEFAULT 'hod' CHECK (hod_role = 'hod'),
  department_id  INTEGER     NOT NULL REFERENCES academic_departments (id) ON DELETE RESTRICT,
  assigned_by    INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  ended_by       INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  ended_at       TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT hod_assignments_hod_fk FOREIGN KEY (hod_id, hod_role) REFERENCES management_staff (user_id, role) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX hod_assignments_department_key ON hod_assignments (department_id) WHERE ended_at IS NULL;
CREATE INDEX hod_assignments_hod_idx ON hod_assignments (hod_id) WHERE ended_at IS NULL;

-- school_id NULL = university-wide dean, used where a school has no dean of its own.
CREATE TABLE dean_assignments (
  id           INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  dean_id      INTEGER     NOT NULL,
  dean_role    user_role   NOT NULL DEFAULT 'dean' CHECK (dean_role = 'dean'),
  school_id    INTEGER     REFERENCES schools (id) ON DELETE RESTRICT,
  assigned_by  INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  ended_by     INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  ended_at     TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT dean_assignments_dean_fk FOREIGN KEY (dean_id, dean_role) REFERENCES management_staff (user_id, role) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX dean_assignments_school_key ON dean_assignments (COALESCE(school_id, 0)) WHERE ended_at IS NULL;
CREATE INDEX dean_assignments_dean_idx ON dean_assignments (dean_id) WHERE ended_at IS NULL;

-- The single place where a student's approval authorities are resolved.
CREATE VIEW student_outpass_authorities AS
SELECT s.user_id AS student_id, u.full_name, u.email, u.mobile, u.is_active AND u.deleted_at IS NULL AS user_active,
       s.register_number, s.department, s.academic_year, s.section, s.account_status, s.academic_status,
       ad.id AS department_id, sc.id AS school_id, sc.name AS school_name,
       h.id AS hostel_id, h.name AS hostel_name, b.id AS block_id, b.name AS block_name, r.id AS room_id, r.room_number,
       COALESCE(m1.mentor_id, m2.mentor_id) AS mentor_id,
       CASE WHEN m1.mentor_id IS NOT NULL THEN 'student' WHEN m2.mentor_id IS NOT NULL THEN 'class' END AS mentor_source,
       hod.hod_id, COALESCE(d1.dean_id, d2.dean_id) AS dean_id, w.user_id AS warden_id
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
     ORDER BY hs.block_id IS NULL, ms.user_id LIMIT 1) w ON TRUE;

-- ─── Categories and policy ──────────────────────────────────────────────────
CREATE TABLE outpass_types (
  id                          INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code                        TEXT        NOT NULL CHECK (code ~ '^[A-Z_]{2,30}$'),
  name                        TEXT        NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 60),
  description                 TEXT        CHECK (char_length(description) <= 300),
  requires_attachment         BOOLEAN     NOT NULL DEFAULT FALSE,
  requires_emergency_contact  BOOLEAN     NOT NULL DEFAULT FALSE,
  -- Overrides of the general policy; NULL = use the policy.
  max_duration_hours          INTEGER     CHECK (max_duration_hours BETWEEN 1 AND 8760),
  min_notice_hours            INTEGER     CHECK (min_notice_hours BETWEEN 0 AND 720),
  display_order               INTEGER     NOT NULL DEFAULT 0,
  is_active                   BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT outpass_types_code_key UNIQUE (code)
);
CREATE UNIQUE INDEX outpass_types_name_key ON outpass_types (lower(name));
INSERT INTO outpass_types (code, name, description, requires_emergency_contact, display_order) VALUES
  ('TEMPORARY', 'Temporary Outpass', 'A short outing, such as shopping or a local visit.', FALSE, 10),
  ('HOME_LEAVE', 'Home Leave', 'Going home.', TRUE, 20),
  ('MEDICAL', 'Medical Outpass', 'A hospital visit or treatment.', TRUE, 30),
  ('HOLIDAY', 'Holiday Outpass', 'A festival or semester holiday.', TRUE, 40),
  ('ACADEMIC', 'Academic Outpass', 'A conference, internship, competition or industrial visit.', FALSE, 50),
  ('EMERGENCY', 'Emergency Outpass', 'An urgent family or personal matter.', TRUE, 60),
  ('OTHER', 'Other', 'Any other reason.', FALSE, 70);

-- Each change adds a version, so it stays clear which rules applied when.
CREATE TABLE outpass_policies (
  id                     INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  max_duration_hours     INTEGER     NOT NULL DEFAULT 720 CHECK (max_duration_hours BETWEEN 1 AND 8760),
  min_notice_hours       INTEGER     NOT NULL DEFAULT 0 CHECK (min_notice_hours BETWEEN 0 AND 720),
  max_advance_days       INTEGER     NOT NULL DEFAULT 90 CHECK (max_advance_days BETWEEN 1 AND 365),
  max_pending_requests   INTEGER     NOT NULL DEFAULT 3 CHECK (max_pending_requests BETWEEN 1 AND 20),
  max_attachments        INTEGER     NOT NULL DEFAULT 3 CHECK (max_attachments BETWEEN 0 AND 10),
  notify_warden_on_generation BOOLEAN NOT NULL DEFAULT FALSE,
  declaration            TEXT        NOT NULL CHECK (char_length(declaration) BETWEEN 10 AND 1000),
  is_current             BOOLEAN     NOT NULL DEFAULT TRUE,
  created_by             INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX outpass_policies_current_key ON outpass_policies (is_current) WHERE is_current;
INSERT INTO outpass_policies (declaration) VALUES
  ('I declare that the details above are true. I will follow the hostel rules and return by the stated time.');

-- ─── Requests ───────────────────────────────────────────────────────────────
CREATE TABLE outpass_counters (
  year        SMALLINT PRIMARY KEY CHECK (year BETWEEN 2000 AND 9999),
  last_value  INTEGER  NOT NULL DEFAULT 0 CHECK (last_value >= 0)
);

CREATE DOMAIN outpass_status AS TEXT CHECK (VALUE IN (
  'DRAFT', 'PENDING_MENTOR', 'PENDING_HOD', 'PENDING_DEAN', 'APPROVED',
  'REJECTED_BY_MENTOR', 'REJECTED_BY_HOD', 'REJECTED_BY_DEAN', 'CANCELLED', 'EXPIRED', 'REVOKED'));

CREATE TABLE outpass_requests (
  id                      INTEGER        GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  outpass_number          TEXT           CHECK (outpass_number ~ '^DSU-OP-[0-9]{4}-[0-9]{6,}$'),
  student_id              INTEGER        NOT NULL REFERENCES students (user_id) ON DELETE RESTRICT,
  previous_outpass_id     INTEGER        REFERENCES outpass_requests (id) ON DELETE RESTRICT,
  outpass_type_id         INTEGER        NOT NULL REFERENCES outpass_types (id) ON DELETE RESTRICT,
  reason                  TEXT           NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 5 AND 1000),
  destination             TEXT           NOT NULL CHECK (char_length(btrim(destination)) BETWEEN 2 AND 200),
  requested_exit_at       TIMESTAMPTZ    NOT NULL,
  requested_return_at     TIMESTAMPTZ    NOT NULL,
  emergency_contact       mobile_number,
  declaration_accepted_at TIMESTAMPTZ,
  -- Assignment snapshot, taken at submission.
  department_id           INTEGER        REFERENCES academic_departments (id) ON DELETE RESTRICT,
  school_id               INTEGER        REFERENCES schools (id) ON DELETE RESTRICT,
  hostel_id               INTEGER        REFERENCES hostels (id) ON DELETE RESTRICT,
  block_id                INTEGER        REFERENCES blocks (id) ON DELETE RESTRICT,
  room_id                 INTEGER        REFERENCES rooms (id) ON DELETE RESTRICT,
  mentor_id               INTEGER        REFERENCES users (id) ON DELETE RESTRICT,
  hod_id                  INTEGER        REFERENCES users (id) ON DELETE RESTRICT,
  dean_id                 INTEGER        REFERENCES users (id) ON DELETE RESTRICT,
  warden_id               INTEGER        REFERENCES users (id) ON DELETE RESTRICT,
  -- Names and places as they were at submission.
  snapshot                JSONB          NOT NULL DEFAULT '{}'::jsonb,
  status                  outpass_status NOT NULL DEFAULT 'DRAFT',
  current_approval_level  SMALLINT       CHECK (current_approval_level BETWEEN 1 AND 3),
  document_status         TEXT           NOT NULL DEFAULT 'NOT_GENERATED' CHECK (document_status IN ('NOT_GENERATED', 'GENERATING', 'GENERATED', 'FAILED')),
  submitted_at            TIMESTAMPTZ,
  final_approved_at       TIMESTAMPTZ,
  final_approved_by       INTEGER        REFERENCES users (id) ON DELETE RESTRICT,
  rejected_at             TIMESTAMPTZ,
  cancelled_at            TIMESTAMPTZ,
  cancel_reason           TEXT           CHECK (char_length(cancel_reason) <= 500),
  expired_at              TIMESTAMPTZ,
  revoked_at              TIMESTAMPTZ,
  revoked_by              INTEGER        REFERENCES users (id) ON DELETE RESTRICT,
  revoke_reason           TEXT           CHECK (char_length(revoke_reason) <= 1000),
  created_at              TIMESTAMPTZ    NOT NULL DEFAULT now(),
  updated_at              TIMESTAMPTZ    NOT NULL DEFAULT now(),
  CONSTRAINT outpass_requests_number_key UNIQUE (outpass_number),
  CONSTRAINT outpass_requests_dates_check CHECK (requested_return_at > requested_exit_at),
  CONSTRAINT outpass_requests_submitted_check CHECK (status = 'DRAFT' OR (
    outpass_number IS NOT NULL AND submitted_at IS NOT NULL AND declaration_accepted_at IS NOT NULL
    AND num_nulls(department_id, hostel_id, room_id, mentor_id, hod_id, dean_id, warden_id) = 0)),
  CONSTRAINT outpass_requests_approved_check CHECK (
    status NOT IN ('APPROVED', 'EXPIRED', 'REVOKED') OR (final_approved_at IS NOT NULL AND final_approved_by IS NOT NULL)),
  CONSTRAINT outpass_requests_level_check CHECK (
    (status LIKE 'PENDING_%') = (current_approval_level IS NOT NULL))
);
CREATE INDEX outpass_requests_student_idx ON outpass_requests (student_id, created_at DESC);
CREATE INDEX outpass_requests_mentor_idx ON outpass_requests (mentor_id, status);
CREATE INDEX outpass_requests_hod_idx ON outpass_requests (hod_id, status);
CREATE INDEX outpass_requests_dean_idx ON outpass_requests (dean_id, status);
CREATE INDEX outpass_requests_hostel_idx ON outpass_requests (hostel_id, final_approved_at DESC) WHERE final_approved_at IS NOT NULL;
CREATE INDEX outpass_requests_submitted_idx ON outpass_requests (submitted_at DESC);
CREATE INDEX outpass_requests_expiry_idx ON outpass_requests (requested_return_at) WHERE status = 'APPROVED';
CREATE INDEX outpass_requests_department_idx ON outpass_requests (department_id);

CREATE TABLE outpass_approvals (
  id              INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  outpass_id      INTEGER     NOT NULL REFERENCES outpass_requests (id) ON DELETE RESTRICT,
  approval_level  SMALLINT    NOT NULL,
  approver_role   TEXT        NOT NULL,
  approver_id     INTEGER     NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  approver_name   TEXT        NOT NULL,
  -- WAITING = an earlier stage is undecided; CLOSED = the request ended before this stage.
  status          TEXT        NOT NULL DEFAULT 'WAITING' CHECK (status IN ('WAITING', 'PENDING', 'APPROVED', 'REJECTED', 'CLOSED')),
  remarks         TEXT        CHECK (char_length(remarks) <= 1000),
  received_at     TIMESTAMPTZ,
  action_at       TIMESTAMPTZ,
  -- Set when an administrator moved this stage to another approver.
  reassigned_by   INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  reassigned_at   TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT outpass_approvals_level_key UNIQUE (outpass_id, approval_level),
  -- Three levels only. There is no warden level.
  CONSTRAINT outpass_approvals_level_role_check CHECK ((approval_level, approver_role) IN ((1, 'MENTOR'), (2, 'HOD'), (3, 'DEAN'))),
  CONSTRAINT outpass_approvals_decided_check CHECK ((status IN ('APPROVED', 'REJECTED')) = (action_at IS NOT NULL)),
  CONSTRAINT outpass_approvals_rejection_check CHECK (status <> 'REJECTED' OR char_length(btrim(COALESCE(remarks, ''))) >= 5)
);
CREATE INDEX outpass_approvals_approver_idx ON outpass_approvals (approver_id, status);

-- Backstop for the application's state machine.
CREATE FUNCTION guard_outpass_request() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  approved INTEGER;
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
       ('PENDING_DEAN', 'APPROVED'), ('PENDING_DEAN', 'REJECTED_BY_DEAN'), ('PENDING_DEAN', 'CANCELLED'),
       ('APPROVED', 'EXPIRED'), ('APPROVED', 'REVOKED')) THEN
    RAISE EXCEPTION 'Outpass cannot change from % to %', OLD.status, NEW.status;
  END IF;
  SELECT count(*) INTO approved FROM outpass_approvals WHERE outpass_id = NEW.id AND status = 'APPROVED';
  IF (NEW.status = 'PENDING_HOD' AND approved <> 1) OR (NEW.status = 'PENDING_DEAN' AND approved <> 2) OR (NEW.status = 'APPROVED' AND approved <> 3) THEN
    RAISE EXCEPTION 'Outpass % is missing an earlier approval', NEW.outpass_number;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER outpass_requests_guard BEFORE UPDATE ON outpass_requests FOR EACH ROW EXECUTE FUNCTION guard_outpass_request();
CREATE FUNCTION guard_outpass_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status IN ('APPROVED', 'REJECTED') THEN
    RAISE EXCEPTION 'Outpass approval history cannot be changed';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER outpass_approvals_guard BEFORE UPDATE OR DELETE ON outpass_approvals FOR EACH ROW EXECUTE FUNCTION guard_outpass_approval();

-- ─── Documents and attachments (files are in private storage) ───────────────
CREATE TABLE outpass_documents (
  id                  INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  outpass_id          INTEGER     NOT NULL REFERENCES outpass_requests (id) ON DELETE RESTRICT,
  document_reference  TEXT        NOT NULL CHECK (char_length(document_reference) BETWEEN 8 AND 60),
  storage_key         TEXT        NOT NULL CHECK (storage_key ~ '^[A-Za-z0-9._/-]{8,200}$'),
  file_name           TEXT        NOT NULL CHECK (char_length(file_name) <= 200),
  file_size           INTEGER     NOT NULL CHECK (file_size > 0),
  document_version    SMALLINT    NOT NULL DEFAULT 1 CHECK (document_version > 0),
  document_hash       TEXT        NOT NULL CHECK (document_hash ~ '^[0-9a-f]{64}$'),
  generated_by        INTEGER     NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  generated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT outpass_documents_reference_key UNIQUE (document_reference),
  CONSTRAINT outpass_documents_version_key UNIQUE (outpass_id, document_version)
);

CREATE TABLE outpass_attachments (
  id             INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  outpass_id     INTEGER     NOT NULL REFERENCES outpass_requests (id) ON DELETE RESTRICT,
  uploaded_by    INTEGER     NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  storage_key    TEXT        NOT NULL CHECK (storage_key ~ '^[A-Za-z0-9._/-]{8,200}$'),
  original_name  TEXT        NOT NULL CHECK (char_length(original_name) <= 255),
  mime_type      TEXT        NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp', 'application/pdf')),
  size_bytes     INTEGER     NOT NULL CHECK (size_bytes > 0),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT outpass_attachments_storage_key_key UNIQUE (storage_key)
);
CREATE INDEX outpass_attachments_outpass_idx ON outpass_attachments (outpass_id);

-- ─── Notifications: outpass link + acknowledgement ──────────────────────────
-- Message, read state and email delivery stay in notifications / notification_deliveries.
CREATE TABLE outpass_notifications (
  id                 INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  outpass_id         INTEGER     NOT NULL REFERENCES outpass_requests (id) ON DELETE RESTRICT,
  notification_id    INTEGER     NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
  recipient_id       INTEGER     NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  recipient_role     user_role   NOT NULL,
  notification_type  TEXT        NOT NULL CHECK (notification_type ~ '^[a-z_.]{2,60}$'),
  acknowledged_at    TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT outpass_notifications_notification_key UNIQUE (notification_id)
);
CREATE INDEX outpass_notifications_outpass_idx ON outpass_notifications (outpass_id);
CREATE INDEX outpass_notifications_recipient_idx ON outpass_notifications (recipient_id, created_at DESC);

-- ─── Audit (append-only) ────────────────────────────────────────────────────
CREATE TABLE outpass_audit_logs (
  id          INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  outpass_id  INTEGER     REFERENCES outpass_requests (id) ON DELETE RESTRICT,
  actor_id    INTEGER     REFERENCES users (id) ON DELETE RESTRICT,
  actor_name  TEXT        NOT NULL,
  actor_role  actor_role  NOT NULL,
  action      TEXT        NOT NULL CHECK (action ~ '^[a-z_.]{2,80}$'),
  metadata    JSONB       NOT NULL DEFAULT '{}'::jsonb,
  ip_address  TEXT,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX outpass_audit_logs_outpass_idx ON outpass_audit_logs (outpass_id, created_at);
CREATE INDEX outpass_audit_logs_created_idx ON outpass_audit_logs (created_at DESC);
CREATE INDEX outpass_audit_logs_actor_idx ON outpass_audit_logs (actor_id, created_at DESC);
CREATE TRIGGER outpass_audit_logs_append_only BEFORE UPDATE OR DELETE ON outpass_audit_logs FOR EACH ROW EXECUTE FUNCTION prevent_modification();

-- ─── Scheduled report emails ────────────────────────────────────────────────
CREATE TABLE outpass_report_schedules (
  id               INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             TEXT        NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  frequency        TEXT        NOT NULL CHECK (frequency IN ('daily', 'weekly', 'monthly', 'yearly')),
  schedule_config  JSONB       NOT NULL DEFAULT '{"hour":8,"minute":0}'::jsonb,
  report_type      TEXT        NOT NULL CHECK (report_type ~ '^[a-z_]{3,40}$'),
  format           TEXT        NOT NULL DEFAULT 'pdf' CHECK (format IN ('pdf', 'xlsx', 'csv')),
  filters          JSONB       NOT NULL DEFAULT '{}'::jsonb,
  recipients       TEXT[]      NOT NULL DEFAULT '{}',
  -- Off until an administrator adds recipients and enables it.
  enabled          BOOLEAN     NOT NULL DEFAULT FALSE,
  next_run_at      TIMESTAMPTZ,
  last_run_at      TIMESTAMPTZ,
  created_by       INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  updated_by       INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at       TIMESTAMPTZ,
  CONSTRAINT outpass_report_schedules_enabled_check CHECK (NOT enabled OR (cardinality(recipients) > 0 AND next_run_at IS NOT NULL))
);
CREATE INDEX outpass_report_schedules_due_idx ON outpass_report_schedules (next_run_at) WHERE enabled AND deleted_at IS NULL;
INSERT INTO outpass_report_schedules (name, frequency, schedule_config, report_type) VALUES
  ('Daily outpass report',   'daily',   '{"hour":8,"minute":0}', 'daily'),
  ('Weekly outpass report',  'weekly',  '{"dayOfWeek":1,"hour":8,"minute":0}', 'weekly'),
  ('Monthly outpass report', 'monthly', '{"dayOfMonth":1,"hour":8,"minute":0}', 'monthly'),
  ('Yearly outpass report',  'yearly',  '{"month":1,"dayOfMonth":1,"hour":8,"minute":0}', 'yearly');

CREATE TABLE outpass_report_deliveries (
  id               INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  schedule_id      INTEGER     NOT NULL REFERENCES outpass_report_schedules (id) ON DELETE RESTRICT,
  report_type      TEXT        NOT NULL,
  format           TEXT        NOT NULL CHECK (format IN ('pdf', 'xlsx', 'csv')),
  filters          JSONB       NOT NULL DEFAULT '{}'::jsonb,
  period_start     DATE        NOT NULL,
  period_end       DATE        NOT NULL,
  recipient_email  lower_email NOT NULL,
  status           TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'skipped', 'failed')),
  attempts         SMALLINT    NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_error       TEXT        CHECK (char_length(last_error) <= 1000),
  sent_at          TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT outpass_report_deliveries_period_check CHECK (period_end >= period_start),
  -- One email per schedule, period and recipient, however often the job runs.
  CONSTRAINT outpass_report_deliveries_key UNIQUE (schedule_id, period_start, period_end, recipient_email)
);
CREATE INDEX outpass_report_deliveries_pending_idx ON outpass_report_deliveries (next_attempt_at) WHERE status = 'pending';

DO $$
DECLARE tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY['mentor_assignments', 'hod_assignments', 'dean_assignments', 'outpass_types', 'outpass_requests',
                             'outpass_approvals', 'outpass_report_schedules', 'outpass_report_deliveries'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()', tbl || '_set_updated_at', tbl);
  END LOOP;
END;
$$;

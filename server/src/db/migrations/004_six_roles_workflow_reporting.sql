-- ═══════════════════════════════════════════════════════════════════════════
-- 004 — Six roles, departments, extended complaint lifecycle, student account
-- lifecycle, complaint-limit monitoring and monthly reporting.
--
-- Additive only: no table is dropped or truncated and every existing row is
-- kept. Existing HMD-YYYY-NNNNN tickets stay valid; new tickets use HHD-…
-- Rollback: restore the pg_dump taken before running this migration
-- (see DATABASE.md → "Backups and rollback").
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── Roles and statuses ─────────────────────────────────────────────────────
ALTER DOMAIN user_role DROP CONSTRAINT user_role_check;
ALTER DOMAIN user_role ADD CONSTRAINT user_role_check
  CHECK (VALUE IN ('student', 'admin', 'staff', 'warden', 'estate_manager', 'supervisor'));

ALTER DOMAIN actor_role DROP CONSTRAINT actor_role_check;
ALTER DOMAIN actor_role ADD CONSTRAINT actor_role_check
  CHECK (VALUE IN ('student', 'admin', 'staff', 'warden', 'estate_manager', 'supervisor', 'system'));

-- verified = the student confirmed the fix; closed = final closure.
ALTER DOMAIN complaint_status DROP CONSTRAINT complaint_status_check;
ALTER DOMAIN complaint_status ADD CONSTRAINT complaint_status_check
  CHECK (VALUE IN (
    'submitted', 'reviewed', 'assigned', 'accepted', 'in_progress',
    'completed', 'admin_review', 'resolved', 'verified', 'closed',
    'rejected', 'reopened', 'cancelled'
  ));

-- ─── Departments (category → department routing) ───────────────────────────
CREATE TABLE departments (
  id                     INTEGER       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name                   TEXT          NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  code                   location_code NOT NULL,
  kind                   TEXT          NOT NULL DEFAULT 'maintenance'
                         CHECK (kind IN ('maintenance', 'food', 'laundry', 'housekeeping', 'it', 'security', 'general')),
  -- Maintenance departments are overseen by the Estate Manager.
  is_maintenance         BOOLEAN       NOT NULL DEFAULT TRUE,
  description            TEXT          CHECK (char_length(description) <= 300),
  -- New and reopened complaints are routed to this supervisor when set.
  default_supervisor_id  INTEGER       REFERENCES users (id) ON DELETE SET NULL,
  is_active              BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at             TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ   NOT NULL DEFAULT now(),
  deleted_at             TIMESTAMPTZ
);
CREATE UNIQUE INDEX departments_code_key ON departments (code) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX departments_name_key ON departments (lower(name)) WHERE deleted_at IS NULL;
CREATE TRIGGER departments_set_updated_at BEFORE UPDATE ON departments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

ALTER TABLE complaint_categories
  ADD COLUMN department_id INTEGER REFERENCES departments (id) ON DELETE SET NULL,
  ADD COLUMN requires_state_classification BOOLEAN NOT NULL DEFAULT FALSE;
CREATE INDEX complaint_categories_department_idx ON complaint_categories (department_id);

-- ─── Regional (state) classification for Food (and optionally Laundry) ─────
CREATE TABLE state_classifications (
  id             INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code           TEXT        NOT NULL CHECK (code ~ '^[A-Z]{2,6}$'),
  name           TEXT        NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  description    TEXT        CHECK (char_length(description) <= 300),
  display_order  INTEGER     NOT NULL DEFAULT 0,
  is_active      BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at     TIMESTAMPTZ
);
CREATE UNIQUE INDEX state_classifications_code_key ON state_classifications (code) WHERE deleted_at IS NULL;
CREATE TRIGGER state_classifications_set_updated_at BEFORE UPDATE ON state_classifications FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ─── Management roles: Warden, Estate Manager, Supervisor ───────────────────
CREATE TABLE management_staff (
  user_id        INTEGER     PRIMARY KEY,
  role           user_role   NOT NULL CHECK (role IN ('warden', 'estate_manager', 'supervisor')),
  employee_code  TEXT        NOT NULL CHECK (employee_code ~ '^[A-Z0-9-]{2,30}$'),
  designation    TEXT        CHECK (char_length(designation) <= 80),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT management_staff_employee_code_key UNIQUE (employee_code),
  CONSTRAINT management_staff_user_fk FOREIGN KEY (user_id, role) REFERENCES users (id, role) ON DELETE CASCADE
);
CREATE TRIGGER management_staff_set_updated_at BEFORE UPDATE ON management_staff FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Hostel / block scope. A row with block_id NULL covers the whole hostel.
-- Wardens must have at least one; other roles without rows see every hostel.
CREATE TABLE management_hostel_scopes (
  id          INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     INTEGER     NOT NULL REFERENCES management_staff (user_id) ON DELETE CASCADE,
  hostel_id   INTEGER     NOT NULL REFERENCES hostels (id) ON DELETE RESTRICT,
  block_id    INTEGER,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT management_hostel_scopes_block_fk FOREIGN KEY (block_id, hostel_id) REFERENCES blocks (id, hostel_id)
);
CREATE UNIQUE INDEX management_hostel_scopes_key ON management_hostel_scopes (user_id, hostel_id, COALESCE(block_id, 0));
CREATE INDEX management_hostel_scopes_hostel_idx ON management_hostel_scopes (hostel_id);

-- Department scope (supervisors; estate managers without rows cover every maintenance department).
CREATE TABLE management_department_scopes (
  user_id        INTEGER     NOT NULL REFERENCES management_staff (user_id) ON DELETE CASCADE,
  department_id  INTEGER     NOT NULL REFERENCES departments (id) ON DELETE RESTRICT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, department_id)
);
CREATE INDEX management_department_scopes_department_idx ON management_department_scopes (department_id);

-- Staff belong to a department and have a specialization (Electrician, Plumber, Laundry Staff…).
ALTER TABLE maintenance_staff
  ADD COLUMN department_id  INTEGER REFERENCES departments (id) ON DELETE SET NULL,
  ADD COLUMN specialization TEXT CHECK (char_length(specialization) <= 60);
CREATE INDEX maintenance_staff_department_idx ON maintenance_staff (department_id);

-- ─── Complaints ─────────────────────────────────────────────────────────────
ALTER TABLE complaints DROP CONSTRAINT complaints_ticket_id_check;
ALTER TABLE complaints ADD CONSTRAINT complaints_ticket_id_check CHECK (ticket_id ~ '^(HMD|HHD)-[0-9]{4}-[0-9]{5,}$');

ALTER TABLE complaints
  ADD COLUMN department_id              INTEGER     REFERENCES departments (id) ON DELETE RESTRICT,
  ADD COLUMN state_classification_id    INTEGER     REFERENCES state_classifications (id) ON DELETE RESTRICT,
  ADD COLUMN state_classification_name  TEXT,
  ADD COLUMN supervisor_id              INTEGER     REFERENCES management_staff (user_id) ON DELETE RESTRICT,
  ADD COLUMN supervisor_assigned_at     TIMESTAMPTZ,
  ADD COLUMN escalation_level           SMALLINT    NOT NULL DEFAULT 0 CHECK (escalation_level BETWEEN 0 AND 10),
  ADD COLUMN escalated_at               TIMESTAMPTZ,
  ADD COLUMN verified_at                TIMESTAMPTZ,
  ADD COLUMN closed_at                  TIMESTAMPTZ,
  ADD COLUMN last_reopened_at           TIMESTAMPTZ,
  ADD COLUMN last_activity_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  ADD COLUMN resolution_notes           TEXT        CHECK (char_length(resolution_notes) <= 2000);

UPDATE complaints SET last_activity_at = GREATEST(status_changed_at, updated_at);
UPDATE complaints c
   SET last_reopened_at = h.last_at
  FROM (SELECT complaint_id, max(created_at) AS last_at
          FROM complaint_status_history WHERE to_status = 'reopened' GROUP BY complaint_id) h
 WHERE h.complaint_id = c.id;

CREATE INDEX complaints_department_idx ON complaints (department_id, created_at DESC);
CREATE INDEX complaints_supervisor_idx ON complaints (supervisor_id, created_at DESC) WHERE supervisor_id IS NOT NULL;
CREATE INDEX complaints_state_classification_idx ON complaints (state_classification_id) WHERE state_classification_id IS NOT NULL;
CREATE INDEX complaints_last_activity_idx ON complaints (last_activity_at DESC);
CREATE INDEX complaints_resolved_at_idx ON complaints (resolved_at) WHERE resolved_at IS NOT NULL;

DROP INDEX complaints_open_due_idx;
CREATE INDEX complaints_open_due_idx ON complaints (due_at)
  WHERE status NOT IN ('resolved', 'verified', 'closed', 'rejected', 'cancelled') AND deleted_at IS NULL;

-- Staff can now be assigned by supervisors as well as admins.
ALTER TABLE complaint_assignments DROP CONSTRAINT complaint_assignments_assigned_by_fkey;
ALTER TABLE complaint_assignments
  ADD CONSTRAINT complaint_assignments_assigned_by_fkey FOREIGN KEY (assigned_by) REFERENCES users (id) ON DELETE RESTRICT,
  ADD COLUMN assigned_by_role actor_role NOT NULL DEFAULT 'admin';

-- The complaint timeline: status changes plus non-status events
-- (supervisor assigned, forwarded, escalated…). History is never rewritten.
ALTER TABLE complaint_status_history
  ADD COLUMN event    TEXT  NOT NULL DEFAULT 'status_changed' CHECK (event ~ '^[a-z_]{2,40}$'),
  ADD COLUMN metadata JSONB NOT NULL DEFAULT '{}'::jsonb;
UPDATE complaint_status_history SET event = 'submitted' WHERE from_status IS NULL AND to_status = 'submitted';
UPDATE complaint_status_history SET event = 'reopened' WHERE to_status = 'reopened';
CREATE INDEX complaint_status_history_event_idx ON complaint_status_history (event, created_at);
CREATE TRIGGER complaint_status_history_append_only
  BEFORE UPDATE OR DELETE ON complaint_status_history
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();

-- One row per reopening cycle (same complaint, same ticket).
CREATE TABLE complaint_reopens (
  id                    INTEGER          GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  complaint_id          INTEGER          NOT NULL REFERENCES complaints (id) ON DELETE RESTRICT,
  reopen_number         SMALLINT         NOT NULL CHECK (reopen_number > 0),
  reason                TEXT             NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 1000),
  previous_status       complaint_status NOT NULL,
  previous_resolved_at  TIMESTAMPTZ,
  previous_verified_at  TIMESTAMPTZ,
  previous_closed_at    TIMESTAMPTZ,
  reopened_by           INTEGER          REFERENCES users (id) ON DELETE RESTRICT,
  reopened_by_role      actor_role       NOT NULL,
  reopened_at           TIMESTAMPTZ      NOT NULL DEFAULT now(),
  CONSTRAINT complaint_reopens_number_key UNIQUE (complaint_id, reopen_number)
);
CREATE INDEX complaint_reopens_reopened_at_idx ON complaint_reopens (reopened_at);
CREATE TRIGGER complaint_reopens_append_only
  BEFORE UPDATE OR DELETE ON complaint_reopens
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();

-- Backfill reopen cycles that happened before this migration.
INSERT INTO complaint_reopens (complaint_id, reopen_number, reason, previous_status, reopened_by, reopened_by_role, reopened_at)
SELECT h.complaint_id,
       row_number() OVER (PARTITION BY h.complaint_id ORDER BY h.created_at, h.id),
       COALESCE(NULLIF(btrim(h.note), ''), 'Reopened'),
       COALESCE(h.from_status, 'resolved'),
       h.changed_by,
       h.actor_role,
       h.created_at
  FROM complaint_status_history h
 WHERE h.to_status = 'reopened';

ALTER TABLE complaint_images DROP CONSTRAINT complaint_images_kind_check;
ALTER TABLE complaint_images
  ADD CONSTRAINT complaint_images_kind_check CHECK (kind IN ('complaint', 'completion', 'reopen')),
  ADD COLUMN reopen_id INTEGER REFERENCES complaint_reopens (id) ON DELETE RESTRICT;

-- ─── Student account lifecycle ──────────────────────────────────────────────
ALTER TABLE students
  ADD COLUMN course                        TEXT        CHECK (char_length(course) <= 80),
  ADD COLUMN admission_year                SMALLINT    CHECK (admission_year BETWEEN 1990 AND 2100),
  ADD COLUMN expected_graduation_date      DATE,
  ADD COLUMN actual_graduation_date        DATE,
  ADD COLUMN academic_status               TEXT        NOT NULL DEFAULT 'active'
             CHECK (academic_status IN ('active', 'graduated', 'discontinued', 'transferred', 'hostel_vacated')),
  ADD COLUMN account_status                TEXT        NOT NULL DEFAULT 'active'
             CHECK (account_status IN ('active', 'inactive', 'suspended', 'deactivated')),
  ADD COLUMN account_status_changed_at     TIMESTAMPTZ,
  ADD COLUMN deactivated_at                TIMESTAMPTZ,
  ADD COLUMN deactivation_reason           TEXT        CHECK (char_length(deactivation_reason) <= 500),
  ADD COLUMN deactivated_by                INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN graduation_alerted_at         TIMESTAMPTZ,
  -- Manual, admin-approved complaint restriction (emergency complaints stay allowed).
  ADD COLUMN complaint_restricted          BOOLEAN     NOT NULL DEFAULT FALSE,
  ADD COLUMN complaint_restriction_reason  TEXT        CHECK (char_length(complaint_restriction_reason) <= 500),
  ADD COLUMN complaint_restricted_by       INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN complaint_restricted_at       TIMESTAMPTZ;

UPDATE students s
   SET account_status = CASE WHEN u.is_active THEN 'active' ELSE 'inactive' END
  FROM users u WHERE u.id = s.user_id;

CREATE INDEX students_account_status_idx ON students (account_status);
CREATE INDEX students_expected_graduation_idx ON students (expected_graduation_date) WHERE expected_graduation_date IS NOT NULL;

CREATE TABLE student_account_history (
  id                     INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id             INTEGER     NOT NULL REFERENCES students (user_id) ON DELETE RESTRICT,
  action                 TEXT        NOT NULL CHECK (action ~ '^[a-z_]{2,40}$'),
  from_account_status    TEXT,
  to_account_status      TEXT,
  from_academic_status   TEXT,
  to_academic_status     TEXT,
  reason                 TEXT        CHECK (char_length(reason) <= 1000),
  performed_by           INTEGER     REFERENCES users (id) ON DELETE RESTRICT,
  performed_by_role      actor_role  NOT NULL,
  batch_id               UUID,
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX student_account_history_student_idx ON student_account_history (student_id, created_at DESC);
CREATE TRIGGER student_account_history_append_only
  BEFORE UPDATE OR DELETE ON student_account_history
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();

-- Wardens recommend; admins decide.
CREATE TABLE student_deactivation_requests (
  id             INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id     INTEGER     NOT NULL REFERENCES students (user_id) ON DELETE RESTRICT,
  requested_by   INTEGER     NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  reason         TEXT        NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 5 AND 1000),
  academic_status TEXT       CHECK (academic_status IN ('graduated', 'discontinued', 'transferred', 'hostel_vacated')),
  status         TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by     INTEGER     REFERENCES users (id) ON DELETE RESTRICT,
  decided_at     TIMESTAMPTZ,
  decision_note  TEXT        CHECK (char_length(decision_note) <= 1000),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX student_deactivation_requests_pending_key ON student_deactivation_requests (student_id) WHERE status = 'pending';
CREATE TRIGGER student_deactivation_requests_set_updated_at BEFORE UPDATE ON student_deactivation_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ─── Complaint-limit monitoring reviews ─────────────────────────────────────
CREATE TABLE complaint_limit_reviews (
  id               INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id       INTEGER     NOT NULL REFERENCES students (user_id) ON DELETE RESTRICT,
  period_start     DATE        NOT NULL,
  period_end       DATE        NOT NULL,
  complaint_count  INTEGER     NOT NULL CHECK (complaint_count >= 0),
  limit_value      INTEGER     NOT NULL CHECK (limit_value > 0),
  status           TEXT        NOT NULL CHECK (status IN ('reviewed', 'no_action', 'follow_up', 'genuine_issue', 'restricted')),
  notes            TEXT        CHECK (char_length(notes) <= 1000),
  reviewed_by      INTEGER     NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  reviewed_role    actor_role  NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT complaint_limit_reviews_period_check CHECK (period_end >= period_start),
  CONSTRAINT complaint_limit_reviews_key UNIQUE (student_id, period_start, period_end)
);
CREATE TRIGGER complaint_limit_reviews_set_updated_at BEFORE UPDATE ON complaint_limit_reviews FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ─── Audit log: any management role can now be the actor ────────────────────
ALTER TABLE admin_audit_logs DROP CONSTRAINT admin_audit_logs_admin_id_fkey;
ALTER TABLE admin_audit_logs
  ADD CONSTRAINT admin_audit_logs_admin_id_fkey FOREIGN KEY (admin_id) REFERENCES users (id) ON DELETE RESTRICT,
  ADD COLUMN actor_role actor_role NOT NULL DEFAULT 'admin';

-- Sign-in monitoring (successes and failures).
CREATE TABLE login_attempts (
  id          INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  identifier  TEXT        NOT NULL CHECK (char_length(identifier) <= 254),
  success     BOOLEAN     NOT NULL,
  reason      TEXT        CHECK (char_length(reason) <= 60),
  ip_address  TEXT,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX login_attempts_created_idx ON login_attempts (created_at DESC);
CREATE INDEX login_attempts_user_idx ON login_attempts (user_id, created_at DESC);

-- ─── Notifications: duplicate prevention ────────────────────────────────────
ALTER TABLE notifications ADD COLUMN dedupe_key TEXT CHECK (char_length(dedupe_key) <= 120);
CREATE UNIQUE INDEX notifications_dedupe_key ON notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX notification_deliveries_status_idx ON notification_deliveries (status, created_at DESC);

-- ─── Monthly reports ────────────────────────────────────────────────────────
CREATE TABLE monthly_reports (
  id            INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  period_start  DATE        NOT NULL,
  period_end    DATE        NOT NULL,
  report_type   TEXT        NOT NULL DEFAULT 'monthly' CHECK (report_type IN ('monthly', 'custom')),
  trigger       TEXT        NOT NULL CHECK (trigger IN ('scheduled', 'manual')),
  hostel_id     INTEGER     REFERENCES hostels (id) ON DELETE RESTRICT,
  status        TEXT        NOT NULL DEFAULT 'ready' CHECK (status IN ('generating', 'ready', 'failed')),
  data          JSONB       NOT NULL DEFAULT '{}'::jsonb,
  error         TEXT,
  generated_by  INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  generated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT monthly_reports_period_check CHECK (period_end >= period_start)
);
-- A scheduled run can only ever produce one report per period, even with several API instances.
CREATE UNIQUE INDEX monthly_reports_scheduled_key ON monthly_reports (period_start, period_end) WHERE trigger = 'scheduled';
CREATE INDEX monthly_reports_period_idx ON monthly_reports (period_start DESC, id DESC);

CREATE TABLE report_recipients (
  id           INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email        lower_email NOT NULL,
  full_name    TEXT        NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 2 AND 120),
  designation  TEXT        CHECK (char_length(designation) <= 80),
  is_active    BOOLEAN     NOT NULL DEFAULT TRUE,
  created_by   INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ
);
CREATE UNIQUE INDEX report_recipients_email_key ON report_recipients (email) WHERE deleted_at IS NULL;
CREATE TRIGGER report_recipients_set_updated_at BEFORE UPDATE ON report_recipients FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One row per recipient per send batch: batch 1 is the first (scheduled or manual) send, resends add a batch.
CREATE TABLE report_deliveries (
  id               INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  report_id        INTEGER     NOT NULL REFERENCES monthly_reports (id) ON DELETE CASCADE,
  batch            SMALLINT    NOT NULL DEFAULT 1 CHECK (batch > 0),
  recipient_email  lower_email NOT NULL,
  recipient_name   TEXT,
  recipient_kind   TEXT        NOT NULL CHECK (recipient_kind IN ('admin', 'management')),
  status           TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  attempts         SMALLINT    NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error       TEXT,
  sent_at          TIMESTAMPTZ,
  requested_by     INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT report_deliveries_recipient_key UNIQUE (report_id, batch, recipient_email)
);
CREATE INDEX report_deliveries_pending_idx ON report_deliveries (created_at) WHERE status = 'pending';
CREATE TRIGGER report_deliveries_set_updated_at BEFORE UPDATE ON report_deliveries FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE report_downloads (
  id          INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  report_id   INTEGER     NOT NULL REFERENCES monthly_reports (id) ON DELETE CASCADE,
  user_id     INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  format      TEXT        NOT NULL CHECK (format IN ('pdf', 'csv')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX report_downloads_report_idx ON report_downloads (report_id, created_at DESC);

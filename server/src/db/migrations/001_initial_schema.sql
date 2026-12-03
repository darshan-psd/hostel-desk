-- ═══════════════════════════════════════════════════════════════════════════
-- Hostel Help & Maintenance Desk — initial schema
-- Requires PostgreSQL 13+ (uses the built-in gen_random_uuid()).
-- Conventions:
--   * INTEGER identity primary keys; UUIDs only where ids must be unguessable.
--   * Enumerations are TEXT + CHECK (or DOMAIN) so they can evolve without
--     ALTER TYPE gymnastics.
--   * Soft delete (deleted_at) on master data that complaints refer to.
--   * Every table with updated_at gets a trigger that maintains it.
-- ═══════════════════════════════════════════════════════════════════════════

-- ─── Shared domains ─────────────────────────────────────────────────────────
CREATE DOMAIN user_role AS TEXT
  CHECK (VALUE IN ('student', 'admin', 'staff'));

CREATE DOMAIN actor_role AS TEXT
  CHECK (VALUE IN ('student', 'admin', 'staff', 'system'));

CREATE DOMAIN complaint_status AS TEXT
  CHECK (VALUE IN (
    'submitted', 'reviewed', 'assigned', 'accepted', 'in_progress',
    'completed', 'admin_review', 'resolved',
    'rejected', 'reopened', 'cancelled'
  ));

CREATE DOMAIN complaint_priority AS TEXT
  CHECK (VALUE IN ('low', 'medium', 'high', 'emergency'));

CREATE DOMAIN location_code AS TEXT
  CHECK (VALUE ~ '^[A-Z0-9-]{1,20}$');

CREATE DOMAIN mobile_number AS TEXT
  CHECK (VALUE ~ '^\+?[0-9]{10,15}$');

CREATE DOMAIN lower_email AS TEXT
  CHECK (char_length(VALUE) <= 254 AND VALUE = lower(VALUE) AND VALUE LIKE '%_@_%');

-- ─── Helpers ────────────────────────────────────────────────────────────────
CREATE FUNCTION set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE FUNCTION prevent_modification() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only; % is not allowed', TG_TABLE_NAME, TG_OP;
END;
$$;

-- ═══════════════════════════════════════════════════════════════════════════
-- Identity & access
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE users (
  id                     INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  role                   user_role     NOT NULL,
  full_name              TEXT          NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 2 AND 120),
  email                  lower_email   NOT NULL,
  mobile                 mobile_number,
  password_hash          TEXT          NOT NULL,
  is_active              BOOLEAN       NOT NULL DEFAULT TRUE,
  must_change_password   BOOLEAN       NOT NULL DEFAULT FALSE,
  failed_login_attempts  SMALLINT      NOT NULL DEFAULT 0 CHECK (failed_login_attempts >= 0),
  last_failed_login_at   TIMESTAMPTZ,
  locked_until           TIMESTAMPTZ,
  last_login_at          TIMESTAMPTZ,
  password_changed_at    TIMESTAMPTZ,
  created_at             TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ   NOT NULL DEFAULT now(),
  deleted_at             TIMESTAMPTZ,
  -- Lets role-specific tables pin the role with a composite foreign key.
  CONSTRAINT users_id_role_key UNIQUE (id, role)
);
CREATE UNIQUE INDEX users_email_key ON users (email) WHERE deleted_at IS NULL;
CREATE INDEX users_role_idx ON users (role) WHERE deleted_at IS NULL;

CREATE TABLE admins (
  user_id      INTEGER     PRIMARY KEY,
  role         user_role   NOT NULL DEFAULT 'admin' CHECK (role = 'admin'),
  admin_code   TEXT        NOT NULL CHECK (admin_code ~ '^[A-Z0-9-]{2,20}$'),
  designation  TEXT        CHECK (char_length(designation) <= 80),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT admins_admin_code_key UNIQUE (admin_code),
  CONSTRAINT admins_user_fk FOREIGN KEY (user_id, role) REFERENCES users (id, role) ON DELETE CASCADE
);

-- Refresh-token sessions. Only SHA-256 hashes of tokens are stored.
CREATE TABLE auth_sessions (
  id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              INTEGER     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  refresh_token_hash   TEXT        NOT NULL,
  previous_token_hash  TEXT,
  rotated_at           TIMESTAMPTZ,
  user_agent           TEXT,
  ip_address           TEXT,
  expires_at           TIMESTAMPTZ NOT NULL,
  last_used_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  revoked_at           TIMESTAMPTZ,
  revoked_reason       TEXT,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT auth_sessions_refresh_token_hash_key UNIQUE (refresh_token_hash)
);
CREATE INDEX auth_sessions_user_active_idx ON auth_sessions (user_id) WHERE revoked_at IS NULL;
CREATE INDEX auth_sessions_previous_hash_idx ON auth_sessions (previous_token_hash) WHERE previous_token_hash IS NOT NULL;

CREATE TABLE password_reset_tokens (
  id            INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       INTEGER     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash    TEXT        NOT NULL,
  requested_ip  TEXT,
  expires_at    TIMESTAMPTZ NOT NULL,
  used_at       TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT password_reset_tokens_token_hash_key UNIQUE (token_hash)
);
CREATE INDEX password_reset_tokens_user_open_idx ON password_reset_tokens (user_id) WHERE used_at IS NULL;

-- ═══════════════════════════════════════════════════════════════════════════
-- Hostel structure: hostels → blocks → floors → rooms
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE hostels (
  id            INTEGER       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name          TEXT          NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  code          location_code NOT NULL,
  hostel_type   TEXT          NOT NULL CHECK (hostel_type IN ('boys', 'girls', 'co_ed')),
  address       TEXT,
  warden_name   TEXT,
  warden_phone  mobile_number,
  description   TEXT,
  is_active     BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ
);
CREATE UNIQUE INDEX hostels_code_key ON hostels (code) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX hostels_name_key ON hostels (lower(name)) WHERE deleted_at IS NULL;

CREATE TABLE blocks (
  id           INTEGER       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hostel_id    INTEGER       NOT NULL REFERENCES hostels (id) ON DELETE RESTRICT,
  name         TEXT          NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  code         location_code NOT NULL,
  description  TEXT,
  is_active    BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ,
  CONSTRAINT blocks_id_hostel_key UNIQUE (id, hostel_id)
);
CREATE UNIQUE INDEX blocks_hostel_code_key ON blocks (hostel_id, code) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX blocks_hostel_name_key ON blocks (hostel_id, lower(name)) WHERE deleted_at IS NULL;
CREATE INDEX blocks_hostel_idx ON blocks (hostel_id);

CREATE TABLE floors (
  id            INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  block_id      INTEGER     NOT NULL REFERENCES blocks (id) ON DELETE RESTRICT,
  floor_number  SMALLINT    NOT NULL CHECK (floor_number BETWEEN -5 AND 200),
  label         TEXT        CHECK (char_length(label) <= 60),
  is_active     BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ,
  CONSTRAINT floors_id_block_key UNIQUE (id, block_id)
);
CREATE UNIQUE INDEX floors_block_number_key ON floors (block_id, floor_number) WHERE deleted_at IS NULL;

-- block_id is carried on rooms (and kept consistent with the floor via a
-- composite FK) so room numbers can be unique per block.
CREATE TABLE rooms (
  id           INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  block_id     INTEGER     NOT NULL,
  floor_id     INTEGER     NOT NULL,
  room_number  TEXT        NOT NULL CHECK (room_number ~ '^[A-Z0-9-]{1,20}$'),
  capacity     SMALLINT    NOT NULL DEFAULT 2 CHECK (capacity BETWEEN 1 AND 50),
  notes        TEXT,
  is_active    BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at   TIMESTAMPTZ,
  CONSTRAINT rooms_floor_block_fk FOREIGN KEY (floor_id, block_id) REFERENCES floors (id, block_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX rooms_block_number_key ON rooms (block_id, room_number) WHERE deleted_at IS NULL;
CREATE INDEX rooms_floor_idx ON rooms (floor_id);

-- One live QR code per room; regenerating revokes the old one.
-- The token is random and opaque — it carries no room or student data.
CREATE TABLE room_qr_codes (
  id               INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  room_id          INTEGER     NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
  token            TEXT        NOT NULL CHECK (char_length(token) BETWEEN 32 AND 128),
  status           TEXT        NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'revoked')),
  version          INTEGER     NOT NULL DEFAULT 1 CHECK (version > 0),
  generated_by     INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  revoked_by       INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  revoked_at       TIMESTAMPTZ,
  scan_count       INTEGER     NOT NULL DEFAULT 0 CHECK (scan_count >= 0),
  last_scanned_at  TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT room_qr_codes_token_key UNIQUE (token)
);
CREATE UNIQUE INDEX room_qr_codes_current_per_room_key ON room_qr_codes (room_id) WHERE status <> 'revoked';

-- ═══════════════════════════════════════════════════════════════════════════
-- Complaint catalogue
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE complaint_categories (
  id             INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name           TEXT        NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 60),
  description    TEXT        CHECK (char_length(description) <= 300),
  icon           TEXT        CHECK (icon ~ '^[a-z0-9-]{1,40}$'),
  display_order  INTEGER     NOT NULL DEFAULT 0,
  is_active      BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at     TIMESTAMPTZ
);
CREATE UNIQUE INDEX complaint_categories_name_key ON complaint_categories (lower(name)) WHERE deleted_at IS NULL;
CREATE INDEX complaint_categories_order_idx ON complaint_categories (display_order, id);

CREATE TABLE predefined_problems (
  id             INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  category_id    INTEGER     NOT NULL REFERENCES complaint_categories (id) ON DELETE RESTRICT,
  title          TEXT        NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 120),
  description    TEXT        CHECK (char_length(description) <= 300),
  -- "Other Problem" entries require the student to type the issue.
  is_other       BOOLEAN     NOT NULL DEFAULT FALSE,
  display_order  INTEGER     NOT NULL DEFAULT 0,
  is_active      BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at     TIMESTAMPTZ,
  CONSTRAINT predefined_problems_id_category_key UNIQUE (id, category_id)
);
CREATE UNIQUE INDEX predefined_problems_title_key ON predefined_problems (category_id, lower(title)) WHERE deleted_at IS NULL;
CREATE INDEX predefined_problems_category_order_idx ON predefined_problems (category_id, display_order, id);

-- ═══════════════════════════════════════════════════════════════════════════
-- People
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE maintenance_staff (
  user_id       INTEGER     PRIMARY KEY,
  role          user_role   NOT NULL DEFAULT 'staff' CHECK (role = 'staff'),
  staff_code    TEXT        NOT NULL CHECK (staff_code ~ '^[A-Z0-9-]{2,30}$'),
  category_id   INTEGER     REFERENCES complaint_categories (id) ON DELETE RESTRICT,
  department    TEXT        CHECK (char_length(department) <= 80),
  hostel_id     INTEGER     REFERENCES hostels (id) ON DELETE RESTRICT,
  block_id      INTEGER,
  availability  TEXT        NOT NULL DEFAULT 'available'
                CHECK (availability IN ('available', 'busy', 'on_leave', 'off_duty')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT maintenance_staff_staff_code_key UNIQUE (staff_code),
  CONSTRAINT maintenance_staff_user_fk FOREIGN KEY (user_id, role) REFERENCES users (id, role) ON DELETE CASCADE,
  -- A block assignment must belong to the assigned hostel.
  CONSTRAINT maintenance_staff_block_fk FOREIGN KEY (block_id, hostel_id) REFERENCES blocks (id, hostel_id),
  CONSTRAINT maintenance_staff_block_requires_hostel CHECK (block_id IS NULL OR hostel_id IS NOT NULL)
);
CREATE INDEX maintenance_staff_category_idx ON maintenance_staff (category_id);
CREATE INDEX maintenance_staff_hostel_idx ON maintenance_staff (hostel_id);

-- The college's official roster, used to verify students during QR registration.
CREATE TABLE student_registry (
  id               INTEGER       GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  register_number  TEXT          NOT NULL CHECK (register_number ~ '^[A-Z0-9/-]{3,30}$'),
  full_name        TEXT          NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 2 AND 120),
  department       TEXT          NOT NULL,
  academic_year    SMALLINT      CHECK (academic_year BETWEEN 1 AND 6),
  email            lower_email,
  mobile           mobile_number,
  date_of_birth    DATE,
  is_active        BOOLEAN       NOT NULL DEFAULT TRUE,
  created_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT student_registry_register_number_key UNIQUE (register_number)
);

CREATE TABLE students (
  user_id              INTEGER     PRIMARY KEY,
  role                 user_role   NOT NULL DEFAULT 'student' CHECK (role = 'student'),
  register_number      TEXT        NOT NULL CHECK (register_number ~ '^[A-Z0-9/-]{3,30}$'),
  department           TEXT        NOT NULL CHECK (char_length(btrim(department)) BETWEEN 2 AND 80),
  academic_year        SMALLINT    NOT NULL CHECK (academic_year BETWEEN 1 AND 6),
  registry_id          INTEGER     REFERENCES student_registry (id) ON DELETE SET NULL,
  verification_method  TEXT        CHECK (verification_method IN ('registry_otp', 'admin')),
  verified_at          TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT students_register_number_key UNIQUE (register_number),
  CONSTRAINT students_registry_id_key UNIQUE (registry_id),
  CONSTRAINT students_user_fk FOREIGN KEY (user_id, role) REFERENCES users (id, role) ON DELETE CASCADE
);

-- One-time passcodes (registration identity verification).
CREATE TABLE otp_verifications (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose       TEXT        NOT NULL CHECK (purpose IN ('student_registration')),
  channel       TEXT        NOT NULL CHECK (channel IN ('email', 'sms')),
  destination   TEXT        NOT NULL,
  subject_ref   TEXT        NOT NULL,
  code_hash     TEXT        NOT NULL,
  attempts      SMALLINT    NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts  SMALLINT    NOT NULL DEFAULT 5 CHECK (max_attempts > 0),
  expires_at    TIMESTAMPTZ NOT NULL,
  verified_at   TIMESTAMPTZ,
  consumed_at   TIMESTAMPTZ,
  request_ip    TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX otp_verifications_lookup_idx ON otp_verifications (purpose, subject_ref, created_at DESC);

-- History of which student lived in which room. At most one open row per student.
CREATE TABLE room_assignments (
  id           INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  student_id   INTEGER     NOT NULL REFERENCES students (user_id) ON DELETE CASCADE,
  room_id      INTEGER     NOT NULL REFERENCES rooms (id) ON DELETE RESTRICT,
  source       TEXT        NOT NULL CHECK (source IN ('qr_registration', 'admin_assignment', 'transfer')),
  assigned_by  INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  assigned_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  vacated_at   TIMESTAMPTZ,
  vacated_by   INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  notes        TEXT,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT room_assignments_dates_check CHECK (vacated_at IS NULL OR vacated_at >= assigned_at)
);
CREATE UNIQUE INDEX room_assignments_one_open_per_student_key ON room_assignments (student_id) WHERE vacated_at IS NULL;
CREATE INDEX room_assignments_open_by_room_idx ON room_assignments (room_id) WHERE vacated_at IS NULL;
CREATE INDEX room_assignments_room_history_idx ON room_assignments (room_id, assigned_at DESC);

-- ═══════════════════════════════════════════════════════════════════════════
-- Complaints
-- ═══════════════════════════════════════════════════════════════════════════
-- Per-year counter backing ticket ids such as HMD-2026-00125.
CREATE TABLE ticket_counters (
  year        SMALLINT PRIMARY KEY CHECK (year BETWEEN 2000 AND 9999),
  last_value  INTEGER  NOT NULL DEFAULT 0 CHECK (last_value >= 0)
);

CREATE TABLE complaints (
  id                   INTEGER            GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ticket_id            TEXT               NOT NULL CHECK (ticket_id ~ '^HMD-[0-9]{4}-[0-9]{5,}$'),
  student_id           INTEGER            NOT NULL REFERENCES students (user_id) ON DELETE RESTRICT,
  room_id              INTEGER            NOT NULL REFERENCES rooms (id) ON DELETE RESTRICT,
  category_id          INTEGER            NOT NULL REFERENCES complaint_categories (id) ON DELETE RESTRICT,
  problem_id           INTEGER            NOT NULL,
  -- Snapshots taken at submission so later catalogue edits never rewrite history.
  category_name        TEXT               NOT NULL,
  problem_title        TEXT               NOT NULL,
  custom_problem       TEXT               CHECK (custom_problem IS NULL OR char_length(btrim(custom_problem)) BETWEEN 3 AND 200),
  description          TEXT               CHECK (description IS NULL OR char_length(description) <= 2000),
  priority             complaint_priority NOT NULL DEFAULT 'medium',
  status               complaint_status   NOT NULL DEFAULT 'submitted',
  status_changed_at    TIMESTAMPTZ        NOT NULL DEFAULT now(),
  due_at               TIMESTAMPTZ,
  overdue_notified_at  TIMESTAMPTZ,
  resolved_at          TIMESTAMPTZ,
  reopen_count         SMALLINT           NOT NULL DEFAULT 0 CHECK (reopen_count >= 0),
  created_at           TIMESTAMPTZ        NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ        NOT NULL DEFAULT now(),
  deleted_at           TIMESTAMPTZ,
  CONSTRAINT complaints_ticket_id_key UNIQUE (ticket_id),
  -- The chosen problem must belong to the chosen category.
  CONSTRAINT complaints_problem_category_fk FOREIGN KEY (problem_id, category_id)
    REFERENCES predefined_problems (id, category_id) ON DELETE RESTRICT
);
CREATE INDEX complaints_student_created_idx ON complaints (student_id, created_at DESC);
CREATE INDEX complaints_status_idx ON complaints (status, created_at DESC);
CREATE INDEX complaints_priority_idx ON complaints (priority, created_at DESC);
CREATE INDEX complaints_room_idx ON complaints (room_id, created_at DESC);
CREATE INDEX complaints_category_idx ON complaints (category_id);
CREATE INDEX complaints_problem_idx ON complaints (problem_id);
CREATE INDEX complaints_created_idx ON complaints (created_at DESC);
CREATE INDEX complaints_open_due_idx ON complaints (due_at)
  WHERE status NOT IN ('resolved', 'rejected', 'cancelled') AND deleted_at IS NULL;

-- Who is (and was) responsible for a complaint. At most one open row per complaint.
CREATE TABLE complaint_assignments (
  id               INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  complaint_id     INTEGER     NOT NULL REFERENCES complaints (id) ON DELETE CASCADE,
  staff_id         INTEGER     NOT NULL REFERENCES maintenance_staff (user_id) ON DELETE RESTRICT,
  assigned_by      INTEGER     NOT NULL REFERENCES admins (user_id) ON DELETE RESTRICT,
  assigned_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  note             TEXT        CHECK (char_length(note) <= 1000),
  acknowledged_at  TIMESTAMPTZ,
  accepted_at      TIMESTAMPTZ,
  started_at       TIMESTAMPTZ,
  completed_at     TIMESTAMPTZ,
  ended_at         TIMESTAMPTZ,
  ended_by         INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  end_reason       TEXT        CHECK (char_length(end_reason) <= 60),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX complaint_assignments_one_open_key ON complaint_assignments (complaint_id) WHERE ended_at IS NULL;
CREATE INDEX complaint_assignments_staff_open_idx ON complaint_assignments (staff_id) WHERE ended_at IS NULL;
CREATE INDEX complaint_assignments_staff_history_idx ON complaint_assignments (staff_id, assigned_at DESC);

CREATE TABLE complaint_status_history (
  id            INTEGER          GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  complaint_id  INTEGER          NOT NULL REFERENCES complaints (id) ON DELETE CASCADE,
  from_status   complaint_status,
  to_status     complaint_status NOT NULL,
  changed_by    INTEGER          REFERENCES users (id) ON DELETE SET NULL,
  actor_role    actor_role       NOT NULL,
  note          TEXT             CHECK (char_length(note) <= 2000),
  created_at    TIMESTAMPTZ      NOT NULL DEFAULT now()
);
CREATE INDEX complaint_status_history_complaint_idx ON complaint_status_history (complaint_id, created_at, id);

CREATE TABLE complaint_remarks (
  id            INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  complaint_id  INTEGER     NOT NULL REFERENCES complaints (id) ON DELETE CASCADE,
  author_id     INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  author_role   actor_role  NOT NULL,
  body          TEXT        NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  -- all: student + staff + admin; staff_admin: hidden from student; admin_only: internal note.
  visibility    TEXT        NOT NULL DEFAULT 'all' CHECK (visibility IN ('all', 'staff_admin', 'admin_only')),
  is_important  BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ
);
CREATE INDEX complaint_remarks_complaint_idx ON complaint_remarks (complaint_id, created_at);

-- Files live outside the web root; only metadata is stored here.
CREATE TABLE complaint_images (
  id             INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  complaint_id   INTEGER     NOT NULL REFERENCES complaints (id) ON DELETE CASCADE,
  uploaded_by    INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  kind           TEXT        NOT NULL CHECK (kind IN ('complaint', 'completion')),
  storage_key    TEXT        NOT NULL CHECK (storage_key ~ '^[A-Za-z0-9._/-]{8,200}$'),
  original_name  TEXT        CHECK (char_length(original_name) <= 255),
  mime_type      TEXT        NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes     INTEGER     NOT NULL CHECK (size_bytes > 0),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at     TIMESTAMPTZ,
  CONSTRAINT complaint_images_storage_key_key UNIQUE (storage_key)
);
CREATE INDEX complaint_images_complaint_idx ON complaint_images (complaint_id, kind);

CREATE TABLE feedback (
  id            INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  complaint_id  INTEGER     NOT NULL REFERENCES complaints (id) ON DELETE CASCADE,
  student_id    INTEGER     NOT NULL REFERENCES students (user_id) ON DELETE CASCADE,
  staff_id      INTEGER     REFERENCES maintenance_staff (user_id) ON DELETE SET NULL,
  rating        SMALLINT    NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comments      TEXT        CHECK (char_length(comments) <= 1000),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT feedback_complaint_key UNIQUE (complaint_id)
);
CREATE INDEX feedback_staff_idx ON feedback (staff_id);
CREATE INDEX feedback_created_idx ON feedback (created_at DESC);

-- ═══════════════════════════════════════════════════════════════════════════
-- Notifications (in-app now; deliveries table ready for email/SMS/WhatsApp)
-- ═══════════════════════════════════════════════════════════════════════════
CREATE TABLE notifications (
  id            INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id       INTEGER     NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type          TEXT        NOT NULL CHECK (type ~ '^[a-z_.]{2,60}$'),
  title         TEXT        NOT NULL CHECK (char_length(title) <= 160),
  message       TEXT        NOT NULL CHECK (char_length(message) <= 1000),
  complaint_id  INTEGER     REFERENCES complaints (id) ON DELETE CASCADE,
  link          TEXT        CHECK (char_length(link) <= 300),
  data          JSONB       NOT NULL DEFAULT '{}'::jsonb,
  read_at       TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_created_idx ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_user_unread_idx ON notifications (user_id) WHERE read_at IS NULL;

CREATE TABLE notification_deliveries (
  id               INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  notification_id  INTEGER     NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
  channel          TEXT        NOT NULL CHECK (channel IN ('email', 'sms', 'whatsapp')),
  destination      TEXT,
  status           TEXT        NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
  attempts         SMALLINT    NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error       TEXT,
  sent_at          TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT notification_deliveries_channel_key UNIQUE (notification_id, channel)
);
CREATE INDEX notification_deliveries_pending_idx ON notification_deliveries (created_at) WHERE status = 'pending';

-- ═══════════════════════════════════════════════════════════════════════════
-- Administration
-- ═══════════════════════════════════════════════════════════════════════════
-- Append-only record of important admin actions (enforced by trigger below).
CREATE TABLE admin_audit_logs (
  id              INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  admin_id        INTEGER     NOT NULL REFERENCES admins (user_id) ON DELETE RESTRICT,
  admin_name      TEXT        NOT NULL,
  action          TEXT        NOT NULL CHECK (action ~ '^[a-z_.]{2,80}$'),
  entity_type     TEXT        NOT NULL CHECK (entity_type ~ '^[a-z_]{2,60}$'),
  entity_id       TEXT,
  entity_label    TEXT,
  previous_value  JSONB,
  new_value       JSONB,
  ip_address      TEXT,
  user_agent      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX admin_audit_logs_created_idx ON admin_audit_logs (created_at DESC);
CREATE INDEX admin_audit_logs_admin_idx ON admin_audit_logs (admin_id, created_at DESC);
CREATE INDEX admin_audit_logs_entity_idx ON admin_audit_logs (entity_type, entity_id);
CREATE INDEX admin_audit_logs_action_idx ON admin_audit_logs (action);

CREATE TRIGGER admin_audit_logs_append_only
  BEFORE UPDATE OR DELETE ON admin_audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();

CREATE TABLE system_settings (
  key          TEXT        PRIMARY KEY CHECK (key ~ '^[a-z0-9_.]{2,80}$'),
  value        JSONB       NOT NULL,
  description  TEXT,
  updated_by   INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ─── updated_at triggers for every table that has the column ────────────────
DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOR tbl IN
    SELECT c.table_name
    FROM information_schema.columns c
    JOIN information_schema.tables t
      ON t.table_schema = c.table_schema AND t.table_name = c.table_name
    WHERE c.table_schema = current_schema()
      AND c.column_name = 'updated_at'
      AND t.table_type = 'BASE TABLE'
  LOOP
    EXECUTE format(
      'CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION set_updated_at()',
      tbl || '_set_updated_at', tbl
    );
  END LOOP;
END;
$$;

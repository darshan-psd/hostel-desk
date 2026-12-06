-- 006 — Student management and bulk Excel import.
-- Additive only: new tables and nullable/defaulted columns. No existing row is
-- deleted or rewritten, except that new columns receive their defaults.
-- Manual rollback: 006_student_management_import.down.sql (not run by the migrator).

-- ─── Academic departments (controlled list + import aliases) ────────────────
-- Student department stays free text on students/student_registry (identity
-- verification compares it), but new entries must use a name from this list.
CREATE TABLE academic_departments (
  id          INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        TEXT        NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 80),
  code        TEXT        CHECK (code ~ '^[A-Z0-9&-]{1,20}$'),
  aliases     TEXT[]      NOT NULL DEFAULT '{}',
  is_active   BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at  TIMESTAMPTZ
);
CREATE UNIQUE INDEX academic_departments_name_key ON academic_departments (lower(name)) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX academic_departments_code_key ON academic_departments (code) WHERE deleted_at IS NULL AND code IS NOT NULL;
CREATE TRIGGER academic_departments_set_updated_at BEFORE UPDATE ON academic_departments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Seed from the department names already in use (no codes or aliases are invented).
INSERT INTO academic_departments (name)
SELECT DISTINCT ON (lower(btrim(d))) btrim(d)
  FROM (SELECT department AS d FROM student_registry UNION ALL SELECT department FROM students) x
 WHERE char_length(btrim(d)) BETWEEN 2 AND 80
 ORDER BY lower(btrim(d)), btrim(d);

-- ─── Import sessions ─────────────────────────────────────────────────────────
CREATE TABLE student_import_sessions (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  file_name        TEXT        NOT NULL CHECK (char_length(file_name) <= 255),
  file_type        TEXT        NOT NULL CHECK (file_type IN ('xlsx', 'xls', 'csv')),
  file_size        INTEGER     NOT NULL CHECK (file_size >= 0),
  file_hash        TEXT        NOT NULL,
  file_path        TEXT,                                   -- private storage key; cleared when the file is purged
  sheets           JSONB       NOT NULL DEFAULT '[]',      -- [{ name, rows }]
  sheet_name       TEXT,
  header_row       INTEGER,                                -- 1-based spreadsheet row of the headers
  headers          JSONB       NOT NULL DEFAULT '[]',      -- [{ index, header, normalized, samples[] }]
  mapping          JSONB       NOT NULL DEFAULT '[]',      -- [{ index, field, method, confidence, confirmed }]
  duplicate_mode   TEXT        NOT NULL DEFAULT 'skip' CHECK (duplicate_mode IN ('skip', 'update', 'strict_new')),
  import_mode      TEXT        NOT NULL DEFAULT 'strict' CHECK (import_mode IN ('strict', 'valid_only')),
  status           TEXT        NOT NULL DEFAULT 'uploaded'
                   CHECK (status IN ('uploaded', 'mapping_required', 'validating', 'ready', 'processing',
                                     'completed', 'completed_with_errors', 'failed', 'cancelled', 'expired')),
  summary          JSONB       NOT NULL DEFAULT '{}',
  total_rows       INTEGER     NOT NULL DEFAULT 0,
  imported_rows    INTEGER     NOT NULL DEFAULT 0,
  updated_rows     INTEGER     NOT NULL DEFAULT 0,
  duplicate_rows   INTEGER     NOT NULL DEFAULT 0,
  skipped_rows     INTEGER     NOT NULL DEFAULT 0,
  failed_rows      INTEGER     NOT NULL DEFAULT 0,
  error_message    TEXT,
  idempotency_key  TEXT,
  attempts         SMALLINT    NOT NULL DEFAULT 0,
  locked_at        TIMESTAMPTZ,
  uploaded_by      INTEGER     NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  confirmed_by     INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  validated_at     TIMESTAMPTZ,
  confirmed_at     TIMESTAMPTZ,
  started_at       TIMESTAMPTZ,
  finished_at      TIMESTAMPTZ,
  expires_at       TIMESTAMPTZ NOT NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX student_import_sessions_idempotency_key ON student_import_sessions (idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX student_import_sessions_created_idx ON student_import_sessions (created_at DESC);
CREATE INDEX student_import_sessions_status_idx ON student_import_sessions (status);
CREATE TRIGGER student_import_sessions_set_updated_at BEFORE UPDATE ON student_import_sessions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- One row per spreadsheet data row. raw keeps the original cell text; overrides
-- holds administrator corrections; normalized/resolved are recomputed on validation.
CREATE TABLE student_import_rows (
  id                 INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  session_id         UUID        NOT NULL REFERENCES student_import_sessions (id) ON DELETE CASCADE,
  row_number         INTEGER     NOT NULL CHECK (row_number > 0),
  raw                JSONB       NOT NULL,             -- { "<column index>": { v, t } }
  overrides          JSONB       NOT NULL DEFAULT '{}', -- { field: value }
  normalized         JSONB       NOT NULL DEFAULT '{}',
  resolved           JSONB       NOT NULL DEFAULT '{}',
  issues             JSONB       NOT NULL DEFAULT '[]',
  status             TEXT        NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'ready', 'warning', 'invalid', 'duplicate', 'existing', 'update',
                                       'conflict', 'excluded', 'imported', 'updated', 'skipped', 'failed')),
  action             TEXT        CHECK (action IN ('create', 'update', 'skip')),
  changes            JSONB       NOT NULL DEFAULT '{}', -- update mode: { field: { current, incoming, approved } }
  match_registry_id  INTEGER     REFERENCES student_registry (id) ON DELETE SET NULL,
  match_user_id      INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  excluded           BOOLEAN     NOT NULL DEFAULT FALSE,
  result_registry_id INTEGER     REFERENCES student_registry (id) ON DELETE SET NULL,
  error_message      TEXT,
  CONSTRAINT student_import_rows_session_row_key UNIQUE (session_id, row_number)
);
CREATE INDEX student_import_rows_status_idx ON student_import_rows (session_id, status);

-- ─── Roster (college records) gains the student management fields ──────────
ALTER TABLE student_registry
  ADD COLUMN alternate_mobile          mobile_number,
  ADD COLUMN course                    TEXT        CHECK (char_length(course) <= 80),
  ADD COLUMN batch                     TEXT        CHECK (char_length(batch) <= 40),
  ADD COLUMN admission_date            DATE,
  ADD COLUMN expected_graduation_date  DATE,
  ADD COLUMN allocated_room_id         INTEGER     REFERENCES rooms (id) ON DELETE RESTRICT,
  ADD COLUMN bed_number                TEXT        CHECK (char_length(bed_number) <= 10),
  ADD COLUMN source                    TEXT        NOT NULL DEFAULT 'roster' CHECK (source IN ('roster', 'manual', 'excel')),
  ADD COLUMN import_session_id         UUID        REFERENCES student_import_sessions (id) ON DELETE SET NULL,
  ADD COLUMN created_by                INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN updated_by                INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  ADD COLUMN deactivated_at            TIMESTAMPTZ,
  ADD COLUMN deactivation_reason       TEXT        CHECK (char_length(deactivation_reason) <= 500);

CREATE INDEX student_registry_email_idx ON student_registry (email) WHERE email IS NOT NULL;
CREATE INDEX student_registry_allocated_room_idx ON student_registry (allocated_room_id) WHERE allocated_room_id IS NOT NULL;
CREATE INDEX student_registry_source_idx ON student_registry (source);
CREATE INDEX student_registry_name_idx ON student_registry (lower(full_name));

-- One roster entry per email where the data allows it (it is the OTP destination).
DO $$
BEGIN
  IF NOT EXISTS (SELECT email FROM student_registry WHERE email IS NOT NULL GROUP BY email HAVING count(*) > 1) THEN
    CREATE UNIQUE INDEX student_registry_email_key ON student_registry (email) WHERE email IS NOT NULL;
  ELSE
    RAISE NOTICE 'student_registry has duplicate emails; unique index not created (the application still blocks new duplicates)';
  END IF;
END $$;

-- Account-side copies of the optional fields (filled at QR registration or by edits).
ALTER TABLE students
  ADD COLUMN alternate_mobile  mobile_number,
  ADD COLUMN batch             TEXT  CHECK (char_length(batch) <= 40),
  ADD COLUMN admission_date    DATE,
  ADD COLUMN bed_number        TEXT  CHECK (char_length(bed_number) <= 10);

CREATE INDEX students_registry_idx ON students (registry_id) WHERE registry_id IS NOT NULL;
CREATE INDEX students_department_idx ON students (department);

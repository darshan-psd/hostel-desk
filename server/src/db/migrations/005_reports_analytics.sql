-- Reports & Analytics module: schedules, generated PDF reports, email delivery
-- logs and a report audit trail. Additive only; no existing table is changed.
-- Rollback: 005_reports_analytics.down.sql (not picked up by the migrator).

-- ─── Schedules (weekly / monthly / yearly) ──────────────────────────────────
CREATE TABLE report_schedules (
  id               INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name             TEXT        NOT NULL CHECK (char_length(btrim(name)) BETWEEN 2 AND 120),
  frequency        TEXT        NOT NULL CHECK (frequency IN ('weekly', 'monthly', 'yearly')),
  -- { dayOfWeek: 1-7 (Mon=1), dayOfMonth: 1-28, month: 1-12, hour: 0-23, minute: 0-59 }
  schedule_config  JSONB       NOT NULL DEFAULT '{}'::jsonb,
  timezone         TEXT        NOT NULL DEFAULT 'Asia/Kolkata' CHECK (char_length(timezone) BETWEEN 3 AND 64),
  report_type      TEXT        NOT NULL DEFAULT 'management'
                               CHECK (report_type IN ('dashboard', 'complaints', 'hostels', 'maintenance', 'staff', 'feedback', 'management')),
  filters          JSONB       NOT NULL DEFAULT '{}'::jsonb,
  -- { to: [], cc: [], bcc: [] }
  recipients       JSONB       NOT NULL DEFAULT '{"to":[],"cc":[],"bcc":[]}'::jsonb,
  -- { includeCharts, includeDetails, includeStaff, includeFeedback, subject, message }
  options          JSONB       NOT NULL DEFAULT '{}'::jsonb,
  -- New schedules stay off until an authorised administrator enables them.
  enabled          BOOLEAN     NOT NULL DEFAULT FALSE,
  next_run_at      TIMESTAMPTZ,
  last_run_at      TIMESTAMPTZ,
  created_by       INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  updated_by       INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at       TIMESTAMPTZ
);
CREATE INDEX report_schedules_due_idx ON report_schedules (next_run_at) WHERE enabled AND deleted_at IS NULL;
CREATE TRIGGER report_schedules_set_updated_at BEFORE UPDATE ON report_schedules FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ─── Generated reports (the job queue and the history in one table) ─────────
CREATE TABLE generated_reports (
  id               INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  schedule_id      INTEGER     REFERENCES report_schedules (id) ON DELETE SET NULL,
  report_type      TEXT        NOT NULL
                               CHECK (report_type IN ('dashboard', 'complaints', 'hostels', 'maintenance', 'staff', 'feedback', 'management')),
  frequency        TEXT        NOT NULL DEFAULT 'custom' CHECK (frequency IN ('weekly', 'monthly', 'yearly', 'custom')),
  trigger          TEXT        NOT NULL CHECK (trigger IN ('scheduled', 'manual')),
  title            TEXT        NOT NULL CHECK (char_length(title) <= 200),
  period_start     DATE        NOT NULL,
  period_end       DATE        NOT NULL,
  filters          JSONB       NOT NULL DEFAULT '{}'::jsonb,
  -- Data scope of the requester (role, hostels, departments) captured at request time.
  scope            JSONB       NOT NULL DEFAULT '{"all":true}'::jsonb,
  scope_key        TEXT        NOT NULL DEFAULT 'all' CHECK (char_length(scope_key) <= 200),
  options          JSONB       NOT NULL DEFAULT '{}'::jsonb,
  recipients       JSONB       NOT NULL DEFAULT '{"to":[],"cc":[],"bcc":[]}'::jsonb,
  status           TEXT        NOT NULL DEFAULT 'queued'
                               CHECK (status IN ('queued', 'generating', 'generated', 'sending', 'sent', 'failed')),
  file_path        TEXT        CHECK (file_path IS NULL OR file_path ~ '^[A-Za-z0-9._/-]{8,200}$'),
  file_name        TEXT        CHECK (char_length(file_name) <= 200),
  file_size        INTEGER     CHECK (file_size IS NULL OR file_size > 0),
  summary_data     JSONB,
  error_message    TEXT        CHECK (char_length(error_message) <= 1000),
  attempts         SMALLINT    NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  locked_at        TIMESTAMPTZ,
  generated_by     INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  generated_at     TIMESTAMPTZ,
  expires_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT generated_reports_period_check CHECK (period_end >= period_start)
);
-- Idempotent scheduling: one scheduled report per schedule, type, period and scope.
CREATE UNIQUE INDEX generated_reports_scheduled_key
  ON generated_reports (schedule_id, report_type, period_start, period_end, scope_key) WHERE trigger = 'scheduled';
CREATE INDEX generated_reports_queue_idx ON generated_reports (next_attempt_at) WHERE status IN ('queued', 'generating', 'failed');
CREATE INDEX generated_reports_created_idx ON generated_reports (created_at DESC, id DESC);
CREATE INDEX generated_reports_generated_by_idx ON generated_reports (generated_by, created_at DESC);
CREATE INDEX generated_reports_expires_idx ON generated_reports (expires_at) WHERE expires_at IS NOT NULL;
CREATE TRIGGER generated_reports_set_updated_at BEFORE UPDATE ON generated_reports FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ─── Email delivery logs (one row per recipient per send batch) ─────────────
CREATE TABLE report_delivery_logs (
  id                   INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  report_id            INTEGER     NOT NULL REFERENCES generated_reports (id) ON DELETE CASCADE,
  batch                SMALLINT    NOT NULL DEFAULT 1 CHECK (batch > 0),
  recipient_email      lower_email NOT NULL,
  recipient_type       TEXT        NOT NULL DEFAULT 'to' CHECK (recipient_type IN ('to', 'cc', 'bcc')),
  -- accepted = the mail server accepted the message (not proof of inbox delivery).
  delivery_status      TEXT        NOT NULL DEFAULT 'pending' CHECK (delivery_status IN ('pending', 'accepted', 'skipped', 'failed')),
  attempt_count        SMALLINT    NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_attempt_at      TIMESTAMPTZ,
  provider_message_id  TEXT        CHECK (char_length(provider_message_id) <= 300),
  error_message        TEXT        CHECK (char_length(error_message) <= 1000),
  requested_by         INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  sent_at              TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT report_delivery_logs_recipient_key UNIQUE (report_id, batch, recipient_email)
);
CREATE INDEX report_delivery_logs_pending_idx ON report_delivery_logs (next_attempt_at) WHERE delivery_status = 'pending';
CREATE INDEX report_delivery_logs_created_idx ON report_delivery_logs (created_at DESC);
CREATE TRIGGER report_delivery_logs_set_updated_at BEFORE UPDATE ON report_delivery_logs FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ─── Report audit trail (append-only; report_id kept even after a report is deleted) ─
CREATE TABLE report_audit_logs (
  id          INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id     INTEGER     REFERENCES users (id) ON DELETE SET NULL,
  report_id   INTEGER,
  action      TEXT        NOT NULL CHECK (action ~ '^[a-z_.]{3,60}$'),
  metadata    JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX report_audit_logs_report_idx ON report_audit_logs (report_id, created_at DESC);
CREATE INDEX report_audit_logs_created_idx ON report_audit_logs (created_at DESC);
CREATE TRIGGER report_audit_logs_append_only BEFORE UPDATE OR DELETE ON report_audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_modification();

-- ─── Analytics query support ────────────────────────────────────────────────
CREATE INDEX IF NOT EXISTS complaints_escalated_idx ON complaints (escalated_at) WHERE escalated_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS feedback_complaint_created_idx ON feedback (created_at, complaint_id);

-- ─── Default schedules (disabled; an admin must add recipients and enable them) ─
INSERT INTO report_schedules (name, frequency, schedule_config, report_type, options) VALUES
  ('Weekly management report',  'weekly',  '{"dayOfWeek":1,"hour":8,"minute":0}',            'management',
   '{"includeCharts":true,"includeDetails":true,"includeStaff":true,"includeFeedback":true}'),
  ('Monthly management report', 'monthly', '{"dayOfMonth":1,"hour":8,"minute":0}',           'management',
   '{"includeCharts":true,"includeDetails":true,"includeStaff":true,"includeFeedback":true}'),
  ('Yearly management report',  'yearly',  '{"month":1,"dayOfMonth":1,"hour":8,"minute":0}', 'management',
   '{"includeCharts":true,"includeDetails":false,"includeStaff":true,"includeFeedback":true}');

-- Phase 2: bind each registration OTP to the server-verified details it was
-- issued for (room, roster record, contact details), and track resends.

ALTER TABLE otp_verifications
  ADD COLUMN context       JSONB       NOT NULL DEFAULT '{}'::jsonb,
  ADD COLUMN resend_count  SMALLINT    NOT NULL DEFAULT 0 CHECK (resend_count >= 0),
  ADD COLUMN last_sent_at  TIMESTAMPTZ NOT NULL DEFAULT now();

-- Recent OTPs per register number (abuse limits) and open OTPs per subject.
CREATE INDEX otp_verifications_open_idx ON otp_verifications (purpose, subject_ref)
  WHERE consumed_at IS NULL;

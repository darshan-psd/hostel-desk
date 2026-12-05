-- One registration QR code per hostel. Students scan it, choose their block,
-- floor and room, and register. Room QR codes keep working, but this is now
-- the code the hostel office prints and puts up.
CREATE TABLE hostel_qr_codes (
  id               INTEGER     GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  hostel_id        INTEGER     NOT NULL REFERENCES hostels (id) ON DELETE CASCADE,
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
  CONSTRAINT hostel_qr_codes_token_key UNIQUE (token)
);
CREATE UNIQUE INDEX hostel_qr_codes_current_per_hostel_key ON hostel_qr_codes (hostel_id) WHERE status <> 'revoked';

CREATE TRIGGER hostel_qr_codes_set_updated_at BEFORE UPDATE ON hostel_qr_codes
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Give every existing hostel its code (two random UUIDs ≈ 244 random bits).
INSERT INTO hostel_qr_codes (hostel_id, token)
SELECT id, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
  FROM hostels
 WHERE deleted_at IS NULL;

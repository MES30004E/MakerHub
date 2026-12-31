-- A passkey is stored as its public half, which cannot sign anyone in. A recovery code is stored only as a hash.
CREATE TABLE passkeys (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL CHECK(counter >= 0),
  transports TEXT NOT NULL CHECK(json_valid(transports)),
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT
) STRICT;
CREATE INDEX passkey_account ON passkeys(account_id);
CREATE TABLE recovery_codes (
  digest TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE
) STRICT;
CREATE INDEX recovery_account ON recovery_codes(account_id);

-- When this device last proved who is using it. Changes to sign-in need a recent time.
ALTER TABLE sessions ADD COLUMN confirmed INTEGER NOT NULL DEFAULT 0;

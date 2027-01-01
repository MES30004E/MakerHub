CREATE TABLE push_key (id INTEGER PRIMARY KEY CHECK(id=1), private TEXT NOT NULL) STRICT;
CREATE TABLE push_devices (
  endpoint TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  p256dh TEXT NOT NULL, auth TEXT NOT NULL, session TEXT NOT NULL, created_at TEXT NOT NULL
) STRICT;
-- Signing out, or ending sessions after a password change, stops that device. A session that simply ran out does not.
CREATE TRIGGER push_signed_out AFTER DELETE ON sessions WHEN OLD.expires > unixepoch() * 1000
BEGIN DELETE FROM push_devices WHERE session=OLD.digest; END;

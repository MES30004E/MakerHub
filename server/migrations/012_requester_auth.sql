CREATE TABLE requester_identities (
  issuer TEXT NOT NULL,
  subject TEXT NOT NULL,
  account_id TEXT NOT NULL UNIQUE REFERENCES accounts(id),
  email TEXT NOT NULL,
  display_name TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (issuer,subject)
) STRICT;
CREATE TABLE requester_invites (
  id TEXT PRIMARY KEY,
  digest TEXT NOT NULL UNIQUE,
  workshop_id TEXT NOT NULL REFERENCES workshops(id),
  created_by TEXT NOT NULL REFERENCES accounts(id),
  email TEXT NOT NULL,
  expires INTEGER NOT NULL,
  used_by TEXT REFERENCES accounts(id),
  revoked INTEGER NOT NULL DEFAULT 0 CHECK(revoked IN (0,1))
) STRICT;
CREATE INDEX requester_invites_workshop ON requester_invites(workshop_id,expires);

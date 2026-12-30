-- Owns every guest request. Its username is outside the permitted format and its password is unusable, so nobody can sign in as it.
INSERT INTO accounts VALUES ('00000000-0000-4000-8000-000000000001','(guest)','friend','!');
-- New accounts join the personal workshop automatically. This one is not a member.
DELETE FROM workshop_members WHERE account_id='00000000-0000-4000-8000-000000000001';
CREATE TABLE guest_links (
  workshop_id TEXT PRIMARY KEY REFERENCES workshops(id),
  token TEXT NOT NULL UNIQUE
) STRICT;
CREATE TABLE guest_requests (
  request_id TEXT PRIMARY KEY REFERENCES requests(id) ON DELETE CASCADE,
  digest TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  contact TEXT NOT NULL
) STRICT;

CREATE TABLE workshops (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, archived_at TEXT
) STRICT;

CREATE TABLE workshop_members (
  workshop_id TEXT NOT NULL REFERENCES workshops(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  role TEXT NOT NULL CHECK(role IN ('owner', 'friend')),
  PRIMARY KEY (workshop_id, account_id)
) STRICT;

CREATE INDEX workshop_member_account ON workshop_members(account_id, workshop_id);

INSERT INTO workshops (id, name) VALUES ('personal', 'Personal workshop');
INSERT INTO workshop_members (workshop_id, account_id, role)
SELECT 'personal', id, role FROM accounts;

CREATE TRIGGER new_account_personal_membership AFTER INSERT ON accounts
BEGIN
  INSERT INTO workshop_members (workshop_id, account_id, role)
  VALUES ('personal', NEW.id, NEW.role);
END;

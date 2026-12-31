-- The owner puts a finished request away without losing its record.
ALTER TABLE requests ADD COLUMN cleared_at TEXT;

-- A friend without an account. They are remembered by a key on each of their devices, and a name and PIN add another device.
CREATE TABLE guest_people (
  id TEXT PRIMARY KEY,
  name TEXT,
  name_key TEXT UNIQUE,
  pin TEXT,
  created_at TEXT NOT NULL
) STRICT;
CREATE TABLE guest_devices (
  digest TEXT PRIMARY KEY,
  person_id TEXT NOT NULL REFERENCES guest_people(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
) STRICT;
CREATE INDEX guest_device_person ON guest_devices(person_id);
CREATE TABLE guest_follows (
  person_id TEXT NOT NULL REFERENCES guest_people(id) ON DELETE CASCADE,
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  PRIMARY KEY(person_id,request_id)
) STRICT;
CREATE INDEX guest_follow_request ON guest_follows(request_id);

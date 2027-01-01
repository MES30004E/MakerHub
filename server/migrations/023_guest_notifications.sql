-- One browser each for the devices a friend asked to be told on. Forgetting a device stops it.
CREATE TABLE guest_push (
  device TEXT PRIMARY KEY REFERENCES guest_devices(digest) ON DELETE CASCADE,
  endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at TEXT NOT NULL
) STRICT;

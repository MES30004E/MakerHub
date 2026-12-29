CREATE TABLE purchase_recordings (
  id TEXT PRIMARY KEY,
  review_id TEXT NOT NULL UNIQUE REFERENCES purchase_reviews(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('video/mp4','video/quicktime','video/webm')),
  name TEXT NOT NULL, bytes BLOB NOT NULL, created_at INTEGER NOT NULL
) STRICT;
ALTER TABLE purchase_evidence ADD COLUMN recording_id TEXT REFERENCES purchase_recordings(id) ON DELETE SET NULL;
ALTER TABLE purchase_evidence ADD COLUMN recording_ms INTEGER CHECK(recording_ms BETWEEN 0 AND 60000);

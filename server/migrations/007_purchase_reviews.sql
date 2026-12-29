CREATE TABLE purchase_reviews (
  id TEXT PRIMARY KEY, title TEXT NOT NULL,
  project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
  bom_id TEXT REFERENCES bom(id) ON DELETE SET NULL,
  spec_id TEXT REFERENCES component_specs(id) ON DELETE SET NULL,
  status TEXT NOT NULL CHECK(status IN ('draft','queued','working','review','failed','cancelled','approved','rejected')),
  revision INTEGER NOT NULL DEFAULT 0, attempts INTEGER NOT NULL DEFAULT 0,
  lease INTEGER, error TEXT NOT NULL DEFAULT '', transcript TEXT NOT NULL DEFAULT '',
  proposal TEXT NOT NULL DEFAULT '{}', purchase_id TEXT UNIQUE REFERENCES purchases(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL
) STRICT;
CREATE INDEX purchase_review_queue ON purchase_reviews(status,updated_at);
CREATE TABLE purchase_images (
  id TEXT PRIMARY KEY, sha256 TEXT NOT NULL UNIQUE,
  type TEXT NOT NULL CHECK(type IN ('image/png','image/jpeg')),
  bytes BLOB NOT NULL
) STRICT;
CREATE TABLE purchase_evidence (
  review_id TEXT NOT NULL REFERENCES purchase_reviews(id) ON DELETE CASCADE,
  image_id TEXT NOT NULL REFERENCES purchase_images(id),
  name TEXT NOT NULL, created_at INTEGER NOT NULL,
  PRIMARY KEY(review_id,image_id)
) STRICT;
CREATE INDEX purchase_evidence_image ON purchase_evidence(image_id);

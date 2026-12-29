CREATE TABLE models (
  id TEXT PRIMARY KEY,
  parent_id TEXT REFERENCES models(id),
  thumbnail_id TEXT,
  data TEXT NOT NULL CHECK(json_valid(data)),
  updated_at TEXT NOT NULL
) STRICT;

ALTER TABLE prints ADD COLUMN model_id TEXT REFERENCES models(id);

CREATE TABLE files_with_models (
  id TEXT PRIMARY KEY, target TEXT NOT NULL CHECK(target IN ('projects','inventory','prints','requests','models')),
  target_id TEXT NOT NULL, name TEXT NOT NULL, hash TEXT NOT NULL, size INTEGER NOT NULL CHECK(size > 0),
  version INTEGER NOT NULL CHECK(version > 0), deleted_at TEXT, created_at TEXT NOT NULL,
  UNIQUE(target,target_id,name,version)
) STRICT;

INSERT INTO files_with_models (id,target,target_id,name,hash,size,version,deleted_at,created_at)
SELECT id,target,target_id,name,hash,size,version,deleted_at,created_at FROM files;
DROP TABLE files;
ALTER TABLE files_with_models RENAME TO files;
CREATE INDEX file_visibility ON files(target,target_id);
CREATE INDEX blob_lookup ON files(hash);

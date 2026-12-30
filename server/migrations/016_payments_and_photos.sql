CREATE TABLE request_payments (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK(kind IN ('payment','refund')),
  cents INTEGER NOT NULL CHECK(cents BETWEEN 1 AND 100000000),
  method TEXT NOT NULL CHECK(method IN ('PayNow','Cash','Bank transfer','Other')),
  paid_on TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  removed_at TEXT
) STRICT;
CREATE INDEX payment_request ON request_payments(request_id);

-- Shared print photos use the request's ID. Needed parts and component specifications can now have a picture.
CREATE TABLE files_with_pictures (
  id TEXT PRIMARY KEY, target TEXT NOT NULL CHECK(target IN ('projects','inventory','prints','requests','models','photos','bom','component_specs')),
  target_id TEXT NOT NULL, name TEXT NOT NULL, hash TEXT NOT NULL, size INTEGER NOT NULL CHECK(size > 0),
  version INTEGER NOT NULL CHECK(version > 0), deleted_at TEXT, created_at TEXT NOT NULL,
  UNIQUE(target,target_id,name,version)
) STRICT;
INSERT INTO files_with_pictures (id,target,target_id,name,hash,size,version,deleted_at,created_at)
SELECT id,target,target_id,name,hash,size,version,deleted_at,created_at FROM files;
DROP TABLE files;
ALTER TABLE files_with_pictures RENAME TO files;
CREATE INDEX file_visibility ON files(target,target_id);
CREATE INDEX blob_lookup ON files(hash);

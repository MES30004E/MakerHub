CREATE TABLE accounts (
  id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK(role IN ('owner','friend')), password TEXT NOT NULL
) STRICT;
CREATE TABLE sessions (
  digest TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires INTEGER NOT NULL
) STRICT;
CREATE INDEX session_expiry ON sessions(expires);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) STRICT;
CREATE TABLE projects (id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)), updated_at TEXT NOT NULL) STRICT;
CREATE TABLE tasks (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id),
  data TEXT NOT NULL CHECK(json_valid(data)), updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE inventory (
  id TEXT PRIMARY KEY, data TEXT NOT NULL CHECK(json_valid(data)),
  quantity INTEGER NOT NULL DEFAULT 0 CHECK(quantity >= 0), updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE bom (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id), item_id TEXT NOT NULL REFERENCES inventory(id),
  required INTEGER NOT NULL CHECK(required > 0), reserved INTEGER NOT NULL DEFAULT 0 CHECK(reserved BETWEEN 0 AND required),
  data TEXT NOT NULL CHECK(json_valid(data)), updated_at TEXT NOT NULL, UNIQUE(project_id,item_id)
) STRICT;
CREATE INDEX bom_item ON bom(item_id);
CREATE TABLE requests (
  id TEXT PRIMARY KEY, account_id TEXT NOT NULL REFERENCES accounts(id), data TEXT NOT NULL CHECK(json_valid(data)),
  status TEXT NOT NULL, quote REAL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX request_visibility ON requests(account_id, updated_at DESC);
CREATE TABLE messages (
  id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES requests(id),
  role TEXT NOT NULL CHECK(role IN ('owner','friend')), body TEXT NOT NULL, created_at TEXT NOT NULL
) STRICT;
CREATE INDEX request_messages ON messages(request_id, created_at);
CREATE TABLE prints (
  id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id), request_id TEXT UNIQUE REFERENCES requests(id),
  data TEXT NOT NULL CHECK(json_valid(data)), updated_at TEXT NOT NULL
) STRICT;
CREATE TABLE purchases (
  id TEXT PRIMARY KEY, project_id TEXT REFERENCES projects(id), item_id TEXT REFERENCES inventory(id), bom_id TEXT REFERENCES bom(id),
  data TEXT NOT NULL CHECK(json_valid(data)), received_at TEXT, updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX purchase_bom ON purchases(bom_id);
CREATE TABLE stock (
  id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES inventory(id) ON DELETE CASCADE,
  bom_id TEXT REFERENCES bom(id), purchase_id TEXT UNIQUE REFERENCES purchases(id),
  kind TEXT NOT NULL, quantity INTEGER NOT NULL, note TEXT NOT NULL, created_at TEXT NOT NULL
) STRICT;
CREATE INDEX stock_item ON stock(item_id,created_at);
CREATE TABLE files (
  id TEXT PRIMARY KEY, target TEXT NOT NULL CHECK(target IN ('projects','inventory','prints','requests')),
  target_id TEXT NOT NULL, name TEXT NOT NULL, hash TEXT NOT NULL, size INTEGER NOT NULL CHECK(size > 0),
  version INTEGER NOT NULL CHECK(version > 0), deleted_at TEXT, created_at TEXT NOT NULL,
  UNIQUE(target,target_id,name,version)
) STRICT;
CREATE INDEX file_visibility ON files(target,target_id);
CREATE INDEX blob_lookup ON files(hash);
CREATE TABLE imports (id TEXT PRIMARY KEY, kind TEXT NOT NULL, records TEXT NOT NULL CHECK(json_valid(records))) STRICT;

CREATE TABLE owner_google (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  link_id TEXT NOT NULL UNIQUE,
  client_id TEXT NOT NULL,
  subject TEXT NOT NULL,
  email TEXT NOT NULL,
  UNIQUE (client_id, subject)
) STRICT;

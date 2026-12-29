ALTER TABLE requests ADD COLUMN submitted_at TEXT;
UPDATE requests SET submitted_at=created_at WHERE status <> 'Draft';

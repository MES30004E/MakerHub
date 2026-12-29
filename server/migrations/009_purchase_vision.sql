ALTER TABLE purchase_reviews ADD COLUMN provider TEXT NOT NULL DEFAULT 'ocr' CHECK(provider IN ('ocr','vision'));
ALTER TABLE purchase_reviews ADD COLUMN source_image TEXT;
ALTER TABLE purchase_reviews ADD COLUMN retry_at INTEGER;

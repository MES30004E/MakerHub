ALTER TABLE stock ADD COLUMN print_id TEXT REFERENCES prints(id);
CREATE UNIQUE INDEX stock_one_print_use ON stock(print_id) WHERE print_id IS NOT NULL;

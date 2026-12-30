CREATE TABLE purchase_shares (
  purchase_id TEXT NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  bom_id TEXT NOT NULL REFERENCES bom(id),
  quantity INTEGER NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
  PRIMARY KEY(purchase_id,bom_id)
) STRICT;
CREATE INDEX purchase_shares_bom ON purchase_shares(bom_id);

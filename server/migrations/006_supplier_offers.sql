CREATE TABLE supplier_offers (
  id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES inventory(id),
  data TEXT NOT NULL CHECK(json_valid(data)), updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX supplier_offers_item ON supplier_offers(item_id);

CREATE TABLE supplier_order_quotes (
  purchase_id TEXT PRIMARY KEY REFERENCES purchases(id) ON DELETE CASCADE,
  offer_id TEXT NOT NULL REFERENCES supplier_offers(id),
  data TEXT NOT NULL CHECK(json_valid(data))
) STRICT;

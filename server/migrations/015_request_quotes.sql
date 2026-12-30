CREATE TABLE request_quotes (
  request_id TEXT NOT NULL REFERENCES requests(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK(version > 0),
  data TEXT NOT NULL CHECK(json_valid(data)),
  created_at TEXT NOT NULL,
  accepted_at TEXT,
  accepted_by TEXT CHECK(accepted_by IN ('friend','owner','free')),
  acceptance_note TEXT NOT NULL DEFAULT '',
  PRIMARY KEY(request_id,version)
) STRICT;
-- Earlier quotes were a single number, so each becomes a fixed price. Whether it was accepted was never recorded.
INSERT INTO request_quotes (request_id,version,data,created_at)
SELECT id,1,json_object(
  'terms',json_object('base','fixed','price',quote,'labourType','none','discountType','none','note',''),
  'lines',json_array(json_object('label','Price','amount',quote)),
  'total',quote,'estimatedCost',NULL),updated_at
FROM requests WHERE quote IS NOT NULL;

-- Callix traffic tracker, part links: state of the tracker's copy jobs (TDD 14.0 lease, cursor, items, last_ok_at, error keeps cursor).
-- Own table, not tr_collectors: Track's health page lists and stall-checks every tr_collectors row, so jobs that are OFF by
-- default would show there as blocked. Additive only.
CREATE TABLE IF NOT EXISTS tt_job_state (
  name TEXT PRIMARY KEY,
  ws TEXT NOT NULL DEFAULT 'jonmac',
  -- idle | running | ok | error
  status TEXT NOT NULL DEFAULT 'idle',
  -- JSON cursor, e.g. {"tr_clicks":120,"skool_clicks":8800}
  cursor TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(cursor)),
  items INTEGER NOT NULL DEFAULT 0,
  lease_until INTEGER,
  last_run_at INTEGER,
  last_ok_at INTEGER,
  last_error TEXT,
  fails INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER
);

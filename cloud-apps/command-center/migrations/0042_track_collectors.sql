-- Track v2 collectors (spec t_b186ff189c6741d1, step 3): which collector is live or blocked and why, the daily run lease,
-- Skool member snapshots (joins, renewals and cancels come from their changes), and lifetime counts per day.
-- Additive only: new tables and new nullable columns.

CREATE TABLE IF NOT EXISTS tr_collectors (
  name TEXT PRIMARY KEY, -- skool, youtube, zernio, tiktok_public, meta, commas
  status TEXT NOT NULL CHECK (status IN ('live', 'blocked')),
  reason TEXT, -- plain words: why blocked, or a note on a live one (a channel still needing Jon's Google Allow)
  last_ok_at TEXT, -- UTC ISO, last run with no error
  last_error TEXT, -- last run's problem; NULL = fine
  last_run_at TEXT,
  items INTEGER, -- pieces (or members) the last run read
  cursor TEXT, -- JSON: where a long read carries on next run (Skool roster tab and page)
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tr_collect_runs (
  day TEXT PRIMARY KEY, -- YYYY-MM-DD Kelowna: one daily run, the row is the lease
  started_at TEXT NOT NULL,
  finished_at TEXT,
  summary TEXT -- JSON counts per collector
);

CREATE TABLE IF NOT EXISTS tr_skool_members (
  member_id TEXT PRIMARY KEY, -- Skool member id, AI Income Lab (skool.com/jonmac)
  name TEXT,
  email TEXT, -- lower case
  ig_handle TEXT, -- lower case, no @
  status TEXT NOT NULL, -- active, cancelling, churned
  approved_at TEXT,
  removed_at TEXT,
  cancelled_at TEXT,
  ltv_cents INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

ALTER TABLE tr_daily ADD COLUMN views_total INTEGER; -- lifetime views read that day (TikTok, Instagram, YouTube public count)
ALTER TABLE tr_pieces ADD COLUMN account TEXT; -- the JonMac account: jon-mac, jonmacai, jonmacbiz, jonmacofficial
CREATE INDEX IF NOT EXISTS tr_sales_email ON tr_sales(email);

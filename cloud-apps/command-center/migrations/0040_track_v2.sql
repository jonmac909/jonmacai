-- Track v2 (spec t_b186ff189c6741d1, steps 1-2): JonMac pieces on every platform, their /go/<platform>-<id> short links,
-- click log with visitor id, daily metrics, Skool/Commas sales with last-click attribution, competitor watch list and outliers.
-- Additive only: new tr_* tables, nothing existing is changed. Not reused: yt_links/skool_links/skool_clicks (no visitor id or piece),
-- yt_stats (one row per video, not per day), skool_sales (Skool only, no kind/amount), yt_outliers (Calendar idea picks, not competitors).

CREATE TABLE IF NOT EXISTS tr_platforms (
  code TEXT PRIMARY KEY, -- a-z, 1 to 8 letters: yt, ig, tt, li, fb, x, th, or a new one added on its first piece
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES
  ('yt', 'YouTube', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('ig', 'Instagram', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('tt', 'TikTok', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('li', 'LinkedIn', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('fb', 'Facebook', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('x', 'X', strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  ('th', 'Threads', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));

CREATE TABLE IF NOT EXISTS tr_pieces (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  platform TEXT NOT NULL, -- tr_platforms.code
  external_id TEXT NOT NULL, -- the platform's own post or video id
  title TEXT,
  url TEXT, -- the post itself, http(s) only
  thumbnail TEXT, -- http(s) only
  posted_at TEXT, -- UTC ISO
  format TEXT, -- long, short, carousel, post
  tags TEXT NOT NULL DEFAULT '{}', -- JSON: topic, hook, format, length, cta
  short_code TEXT UNIQUE, -- <platform>-<id>, served at jonmac.ai/go/<short_code>; NULL = no link yet
  target_url TEXT, -- where the link sends a click, https only
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (platform, external_id)
);
CREATE INDEX IF NOT EXISTS tr_pieces_posted ON tr_pieces(platform, posted_at);

CREATE TABLE IF NOT EXISTS tr_daily (
  piece_id INTEGER NOT NULL,
  date TEXT NOT NULL, -- YYYY-MM-DD, America/Vancouver day
  views INTEGER,
  impressions INTEGER,
  ctr REAL, -- percent, 4.7 = 4.7%
  avd REAL, -- seconds
  clicks INTEGER, -- the platform's own link clicks
  updated_at TEXT NOT NULL,
  UNIQUE (piece_id, date)
);

CREATE TABLE IF NOT EXISTS tr_clicks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL, -- UTC ISO
  piece_id INTEGER NOT NULL,
  platform TEXT NOT NULL,
  referrer TEXT, -- host and path only, 200 characters max
  visitor_id TEXT, -- the jm_vid cookie
  country TEXT
);
CREATE INDEX IF NOT EXISTS tr_clicks_piece_at ON tr_clicks(piece_id, at);
CREATE INDEX IF NOT EXISTS tr_clicks_visitor_at ON tr_clicks(visitor_id, at);
CREATE INDEX IF NOT EXISTS tr_clicks_at ON tr_clicks(at);

CREATE TABLE IF NOT EXISTS tr_sales (
  id TEXT PRIMARY KEY, -- <source>:<the source's own id>
  source TEXT NOT NULL CHECK (source IN ('skool', 'commas')),
  kind TEXT NOT NULL CHECK (kind IN ('join', 'renewal', 'cancel', 'upsell')),
  amount REAL,
  currency TEXT,
  email TEXT, -- lower case
  ig_handle TEXT, -- lower case, no @
  visitor_id TEXT,
  matched_piece INTEGER, -- NULL = No source
  matched_click INTEGER,
  at TEXT NOT NULL, -- UTC ISO
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tr_sales_at ON tr_sales(at);
CREATE INDEX IF NOT EXISTS tr_sales_piece ON tr_sales(matched_piece);

CREATE TABLE IF NOT EXISTS tr_competitors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  channel_url TEXT NOT NULL,
  platform TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE (platform, channel_url)
);

CREATE TABLE IF NOT EXISTS tr_outliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  competitor_id INTEGER NOT NULL,
  external_id TEXT NOT NULL,
  title TEXT,
  url TEXT,
  thumbnail TEXT,
  posted_at TEXT,
  views INTEGER NOT NULL,
  median_views INTEGER NOT NULL, -- the creator's median views
  ratio REAL NOT NULL, -- views / median_views, outlier at 3 or more
  found_at TEXT NOT NULL,
  UNIQUE (competitor_id, external_id)
);

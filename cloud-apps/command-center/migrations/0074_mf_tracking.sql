-- macframes.io visit tracking (card t_12cd15251a88451a, src/mftrack.js). Additive only: three new tables, no change to
-- any existing table or row. First party: our own cookies (mf_vid 1 year, mf_sid 30 min), stored in our own D1.
-- No raw IP is ever stored (team IPs are checked at request time and kept only as the team flag).

-- One row per macframes.io HTML page view (/, /booked, /spec), plus kind 'redirect' rows for the jonmac.ai/apply 301 hop.
-- at = UTC ISO; Track shows America/Vancouver. source: utm first, then click ids, then referrer (mftrack.js sourceLabel).
CREATE TABLE IF NOT EXISTS mf_visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'page',
  host TEXT,
  path TEXT,
  query TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  utm_term TEXT,
  fbclid TEXT,
  gclid TEXT,
  ttclid TEXT,
  lead TEXT,
  ref TEXT,
  referrer TEXT,
  referrer_host TEXT,
  source TEXT NOT NULL,
  country TEXT,
  region TEXT,
  city TEXT,
  timezone TEXT,
  device TEXT,
  browser TEXT,
  os TEXT,
  ua TEXT,
  visitor_id TEXT,
  session_id TEXT,
  new_visitor INTEGER NOT NULL DEFAULT 0,
  new_session INTEGER NOT NULL DEFAULT 0,
  is_bot INTEGER NOT NULL DEFAULT 0,
  bot_reason TEXT,
  team INTEGER NOT NULL DEFAULT 0,
  is_test INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS mf_visits_at ON mf_visits (at);
CREATE INDEX IF NOT EXISTS mf_visits_visitor ON mf_visits (visitor_id, at);
CREATE INDEX IF NOT EXISTS mf_visits_session ON mf_visits (session_id);

-- Page events from the beacon (POST macframes.io/api/mf/e) and the server (booked_view). Same visitor/session ids.
CREATE TABLE IF NOT EXISTS mf_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  name TEXT NOT NULL,
  value TEXT,
  path TEXT,
  visitor_id TEXT,
  session_id TEXT,
  is_bot INTEGER NOT NULL DEFAULT 0,
  team INTEGER NOT NULL DEFAULT 0,
  is_test INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS mf_events_at ON mf_events (at);
CREATE INDEX IF NOT EXISTS mf_events_visitor ON mf_events (visitor_id, at);
CREATE INDEX IF NOT EXISTS mf_events_session ON mf_events (session_id, name);

-- First and last touch of each new b2b_leads row from macframes.io (side table, b2b_leads itself is unchanged).
-- first_* = the visitor's first stored visit; last_* = the start of their latest session before the lead.
CREATE TABLE IF NOT EXISTS mf_lead_touch (
  lead_id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  visitor_id TEXT,
  session_id TEXT,
  country TEXT,
  region TEXT,
  city TEXT,
  visits INTEGER,
  first_at TEXT, first_source TEXT, first_utm_source TEXT, first_utm_medium TEXT, first_utm_campaign TEXT, first_utm_content TEXT, first_utm_term TEXT,
  first_fbclid TEXT, first_gclid TEXT, first_ttclid TEXT, first_landing TEXT, first_referrer_host TEXT,
  last_at TEXT, last_source TEXT, last_utm_source TEXT, last_utm_medium TEXT, last_utm_campaign TEXT, last_utm_content TEXT, last_utm_term TEXT,
  last_fbclid TEXT, last_gclid TEXT, last_ttclid TEXT, last_landing TEXT, last_referrer_host TEXT
);
CREATE INDEX IF NOT EXISTS mf_lead_touch_visitor ON mf_lead_touch (visitor_id);
CREATE INDEX IF NOT EXISTS mf_lead_touch_created ON mf_lead_touch (created_at);

-- Logging failures, counted per UTC day (the page never waits for or fails on logging).
CREATE TABLE IF NOT EXISTS mf_log_errors (
  day TEXT PRIMARY KEY,
  n INTEGER NOT NULL DEFAULT 0,
  last_error TEXT
);

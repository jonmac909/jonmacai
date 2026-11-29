-- Track v2 API (spec t_b186ff189c6741d1): visitor identity for last-click matching, and the daily job's insights.
-- Additive only: two new tables, nothing existing is changed.

-- One row per jm_vid visitor: the email or IG handle they joined Skool with, so a sale can match their clicks.
CREATE TABLE IF NOT EXISTS tr_visitors (
  visitor_id TEXT PRIMARY KEY, -- the jm_vid cookie, 32 hex
  email TEXT, -- lower case
  ig_handle TEXT, -- lower case, no @
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tr_visitors_email ON tr_visitors(email);
CREATE INDEX IF NOT EXISTS tr_visitors_ig ON tr_visitors(ig_handle);

-- Daily job 1's notes for the Insights tab.
CREATE TABLE IF NOT EXISTS tr_insights (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL, -- YYYY-MM-DD, America/Vancouver day
  kind TEXT NOT NULL CHECK (kind IN ('works', 'fails', 'health', 'trend', 'outlier')),
  text TEXT NOT NULL,
  piece_id INTEGER, -- optional tr_pieces.id
  platform TEXT, -- optional tr_platforms.code
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tr_insights_date ON tr_insights(date);

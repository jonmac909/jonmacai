-- macframes.io/booked pre-call prep (card t_a22587f7cc79496c, 2026-12-10): Step 3 answers (3 questions + 4 grades) and the
-- channel/content links a booked lead sends before the call. Additive only: new tables, nothing existing is changed.
-- One row per visitor; the browser keeps (id, edit_key) to update the same row. lead_id is set when the page knew the lead
-- (?lead=, metadata[lead_id], or a matching email), else the row is a standalone pre-call prep record.
CREATE TABLE IF NOT EXISTS b2b_precall (
  id TEXT PRIMARY KEY,
  edit_key TEXT NOT NULL,
  lead_id TEXT,
  email TEXT,
  booking_ref TEXT,
  questions_json TEXT,
  grades_json TEXT,
  links_json TEXT,
  answers_at TEXT,
  links_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  ip_hash TEXT,
  is_test INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_b2b_precall_lead ON b2b_precall (lead_id);
CREATE INDEX IF NOT EXISTS idx_b2b_precall_created ON b2b_precall (created_at);

-- Per-IP post log for the rate limit (10 posts per hour). Only a SHA-256 of the IP (same scheme as /apply) and the time;
-- the API prunes its own rows older than a day.
CREATE TABLE IF NOT EXISTS b2b_precall_posts (
  ip_hash TEXT NOT NULL,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_b2b_precall_posts ON b2b_precall_posts (ip_hash, at);

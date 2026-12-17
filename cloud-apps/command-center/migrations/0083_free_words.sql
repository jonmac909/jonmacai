-- jonmac.ai/free-<word> starter pages + their 7-day AI Agents Lab emails (card t_a7c0ca69a1a64e77). Add-only: three new
-- tables and four new nullable skool_leads columns; nothing is dropped, renamed or rewritten.

-- The page content per video word, upserted by scripts/free-content-sync.mjs (never deleted by it).
CREATE TABLE IF NOT EXISTS free_words (
  word TEXT PRIMARY KEY,          -- lower case, as the jonmac.ai/<word> route
  video_id TEXT NOT NULL,         -- YouTube id (thumbnail i.ytimg.com/vi/<id>/hqdefault.jpg)
  channel TEXT,
  title TEXT,
  topic TEXT NOT NULL,            -- 2-5 words: "Free <topic> starter prompt + checklist"
  prompt TEXT NOT NULL,
  checklist TEXT NOT NULL,        -- JSON array of 5-8 steps
  updated_at TEXT NOT NULL
);

-- One row per email + word + day (0 = the instant email, 1-7 = the daily ones), claimed before sending: no double sends.
-- status: queued (waiting: cap guard, switch off, or retry), sending, sent, failed, skipped (stopped/deduped).
CREATE TABLE IF NOT EXISTS free_sends (
  email TEXT NOT NULL,
  word TEXT NOT NULL,
  day INTEGER NOT NULL,
  status TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  resend_id TEXT,
  sent_at TEXT,
  error TEXT,                     -- short reason, never a key
  created_at TEXT NOT NULL,
  claimed_at TEXT,                -- when a run last took this row to send ('sending'): a stale claim is retried or closed
  PRIMARY KEY (email, word, day)
);
CREATE INDEX IF NOT EXISTS free_sends_status ON free_sends(status, day);
CREATE INDEX IF NOT EXISTS free_sends_resend ON free_sends(resend_id);
CREATE INDEX IF NOT EXISTS free_sends_sent_at ON free_sends(sent_at);

-- Every send the Resend cap guard held back (src/resendcap.js). The send itself stays queued; nothing is dropped.
CREATE TABLE IF NOT EXISTS resend_cap_holds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  account TEXT NOT NULL,          -- the Worker secret's name, never the key
  email TEXT,
  word TEXT,
  day INTEGER,
  reason TEXT NOT NULL            -- daily-cap | monthly-cap | resend-429
);
CREATE INDEX IF NOT EXISTS resend_cap_holds_at ON resend_cap_holds(at);

-- free-<word> sign-ups: what the form knows beyond src/freefunnel.js saveFreeWordSignup's columns.
ALTER TABLE skool_leads ADD COLUMN first_name TEXT;
ALTER TABLE skool_leads ADD COLUMN video_id TEXT;
ALTER TABLE skool_leads ADD COLUMN channel TEXT;
ALTER TABLE skool_leads ADD COLUMN utm TEXT;

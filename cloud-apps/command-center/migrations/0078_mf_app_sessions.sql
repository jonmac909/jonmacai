-- macframes.io application popup v2 (Jon 2026-12-12, batch 2): every answer is saved on the server from question 1,
-- one row per popup session, and the dashboard's "Form replies" (jonmac.ai/dash/#track/macframes) reads it.
-- Additive only: a new table and two new nullable b2b_leads columns; no existing column or row changes.
--
-- mf_app_sessions: one row per application started in the popup (the first answer makes it, every later answer updates
-- it). Contact details arrive on screens 2-4; from screen 4 (cell number) the row also has a b2b_leads row (stage
-- Started, never any call, text or email), linked by lead_id. Answers are stored as the labels the person saw.
CREATE TABLE IF NOT EXISTS mf_app_sessions (
  id TEXT PRIMARY KEY,                   -- 's_' + 16 hex, made by the server on the first save
  app_key TEXT NOT NULL,                 -- 32 hex: the browser's proof for later saves of this session
  created_at TEXT NOT NULL,              -- UTC ISO, first answer
  updated_at TEXT NOT NULL,              -- UTC ISO, last answer
  lead_id TEXT,                          -- b2b_leads.id once the cell number is in (screen 4)
  page TEXT,                             -- landing path of the popup: /, /go or /home
  variant TEXT,                          -- /go headline variant (a|b|c|d), null on /home
  last_step TEXT,                        -- step id of the last question answered (q01_role .. q10_timeline)
  max_q INTEGER NOT NULL DEFAULT 0,      -- furthest question answered, 1-10 (drop-off by question)
  outcome TEXT,                          -- null = not finished; qualified, not_fit_role, not_fit_invest
  done_at TEXT,                          -- UTC ISO, finished (qualified or not a fit)
  answers TEXT,                          -- JSON { question id: label shown / text typed }
  name TEXT,
  email TEXT,
  phone TEXT,                            -- E.164
  score INTEGER,                         -- 0-100 (src/b2b_pages.js appScore)
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  utm_term TEXT,
  referrer TEXT,
  landing TEXT,
  visitor_id TEXT,                       -- mf_vid cookie
  session_id TEXT,                       -- mf_sid cookie (the visit)
  ip_hash TEXT,                          -- salted hash, rate limits only
  team INTEGER NOT NULL DEFAULT 0,       -- Jon's own browsers / team IPs (shown as test)
  is_bot INTEGER NOT NULL DEFAULT 0,
  is_test INTEGER NOT NULL DEFAULT 0,
  saves INTEGER NOT NULL DEFAULT 1       -- number of saves (capped per session)
);
CREATE INDEX IF NOT EXISTS idx_mf_app_sessions_created ON mf_app_sessions (created_at);
CREATE INDEX IF NOT EXISTS idx_mf_app_sessions_lead ON mf_app_sessions (lead_id);
CREATE INDEX IF NOT EXISTS idx_mf_app_sessions_ip ON mf_app_sessions (ip_hash, created_at);

-- The two new popup questions (screens 6 and 7). Old rows keep platforms / presence / blocker / showup; new rows leave them empty.
ALTER TABLE b2b_leads ADD COLUMN app_offer TEXT;     -- Q6 What do you sell, and at what price? (3-200 chars, as typed)
ALTER TABLE b2b_leads ADD COLUMN app_position TEXT;  -- Q7 role: Owner or CEO / Co-founder or partner / Marketing or content lead / Other

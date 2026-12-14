-- Page views of the email opt-in pages (card t_910aa610e8bd4128, Jon 2026-12-14 "Fix the tracking"): jonmac.ai/free,
-- /free/<slug>, /resources, /resources/viral, /resources/addons (page 'free': their form signs up to skool_leads slug 'free')
-- and /waitlist (page 'waitlist'). One row per GET the Worker served (src/optinvisits.js); prefetches and HEAD are never stored.
-- Track > Landing pages reads them for the Lead form clicks (unique locked visitors) and Click-to-lead CR (src/tracklanding.js).
-- Additive only: a new table; nothing existing is changed.
CREATE TABLE IF NOT EXISTS optin_visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  page TEXT NOT NULL,            -- 'free' | 'waitlist': the skool_leads slug its form signs up to
  path TEXT NOT NULL,            -- /free, /free/<slug>, /resources, /resources/viral, /resources/addons, /waitlist
  v TEXT,                        -- ?v=<word>: the video that sent the visitor (cleaned, as skool_leads.v)
  src TEXT,                      -- ?src=<code>: the /r/<code> account link (ig, tt, yts, yt, ytai)
  placement TEXT,                -- ?p=desc | pin | dm | bio
  referrer TEXT,                 -- host + path, no query
  country TEXT,
  city TEXT,
  ip TEXT,
  ua TEXT,
  visitor_id TEXT,               -- jm_vid cookie
  team INTEGER,                  -- 1 = team (jm_team cookie, team IP, Studio/dashboard referrer) or a ?qc=1 test
  is_bot INTEGER NOT NULL DEFAULT 0,
  bot_reason TEXT,
  is_test INTEGER NOT NULL DEFAULT 0, -- 1 = ?qc=1
  unlocked INTEGER NOT NULL DEFAULT 0, -- 1 = the __Host-jm_free unlock cookie was already set (signed up before)
  asn INTEGER,
  as_org TEXT,
  sec_fetch_mode TEXT
);
CREATE INDEX IF NOT EXISTS idx_optin_visits_at ON optin_visits (at);
CREATE INDEX IF NOT EXISTS idx_optin_visits_page_at ON optin_visits (page, at);

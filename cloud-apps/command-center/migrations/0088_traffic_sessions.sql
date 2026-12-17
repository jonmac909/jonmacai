-- Callix traffic tracker, part links: visitors and sessions (TDD 9.2.1), filled by ING-INT-MF (macframes.io mf_visits, origin mf) and later the pixel.
-- Additive only. Session labels (tt_session_class) belong to the rules part.
-- one per browser per registrable domain (section
-- 6)
CREATE TABLE IF NOT EXISTS tt_visitors (
  id TEXT PRIMARY KEY,                   -- tt_vid
  ws TEXT NOT NULL DEFAULT 'jonmac',
  reg_domain TEXT NOT NULL,
  person_id TEXT,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  first_session_id TEXT,
  country TEXT,
  device_type TEXT,
  team INTEGER NOT NULL DEFAULT 0,
  is_bot INTEGER NOT NULL DEFAULT 0,
  -- pixel | tr_visitors | mf | vv
  origin TEXT NOT NULL DEFAULT 'pixel',
  origin_id TEXT
);
CREATE INDEX IF NOT EXISTS tt_visitors_person ON
  tt_visitors(person_id);
CREATE UNIQUE INDEX IF NOT EXISTS tt_visitors_origin ON
  tt_visitors(origin, origin_id) WHERE origin_id
  IS NOT NULL;

-- legacy and fallback visitor ids (section 2)
CREATE TABLE IF NOT EXISTS tt_visitor_aliases (
  ws TEXT NOT NULL DEFAULT 'jonmac',
  -- jm_vid | vv_vid | mf_vid | ls_vid
  -- (localStorage, default-host mode)
  kind TEXT NOT NULL,
  value TEXT NOT NULL,
  visitor_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (ws, kind, value)
);
CREATE INDEX IF NOT EXISTS tt_visitor_aliases_visitor ON
  tt_visitor_aliases(visitor_id);

-- 30 min idle sessions (section 2); a touch
-- candidate (section 7)
CREATE TABLE IF NOT EXISTS tt_sessions (
  id TEXT PRIMARY KEY,                   -- tt_sid
  ws TEXT NOT NULL DEFAULT 'jonmac',
  site_id TEXT,
  visitor_id TEXT NOT NULL,
  -- filled when the visitor is identified
  -- (section 6)
  person_id TEXT,
  started_at INTEGER NOT NULL,
  last_at INTEGER NOT NULL,
  -- day of started_at
  day_local TEXT NOT NULL,
  hits INTEGER NOT NULL DEFAULT 1,
  landing_url TEXT NOT NULL,
  landing_host TEXT,
  landing_path TEXT,
  referrer TEXT,
  -- referrer rules and fallback, e.g. chatgpt.com
  -- (F15)
  referrer_host TEXT,
  utm_source TEXT, utm_medium TEXT, utm_campaign
    TEXT, utm_content TEXT, utm_term TEXT,
  -- fbclid | gclid | gbraid | wbraid | ttclid |
  -- msclkid | li_fat_id | twclid
  click_id_kind TEXT,
  click_id TEXT,
  -- smart-link id on the landing URL (section 4)
  cx TEXT,
  link_id TEXT,
  -- Meta match keys (section 8)
  fbp TEXT, fbc TEXT,
  -- "Geography" (F57)
  country TEXT, region TEXT, city TEXT, asn
    INTEGER, as_org TEXT,
  -- nulled after 90 days if Jon approves (section
  -- 11)
  ip TEXT,
  ua TEXT,
  -- mobile | desktop | tablet, "Devices" (F57)
  device_type TEXT,
  browser TEXT, os TEXT,
  -- browser values, information only (section 12)
  tz TEXT, lang TEXT,
  -- Global Privacy Control seen (section 11, Our
  -- addition)
  gpc INTEGER NOT NULL DEFAULT 0,
  -- meets the touch rule of section 7, set at
  -- insert
  is_touch INTEGER NOT NULL DEFAULT 0,
  team INTEGER NOT NULL DEFAULT 0,
  is_bot INTEGER NOT NULL DEFAULT 0,
  bot_reason TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  -- pixel | optin | mf
  origin TEXT NOT NULL DEFAULT 'pixel',
  origin_id TEXT
);
CREATE INDEX IF NOT EXISTS tt_sessions_visitor ON
  tt_sessions(visitor_id, started_at);
CREATE INDEX IF NOT EXISTS tt_sessions_person ON
  tt_sessions(person_id, started_at);
CREATE INDEX IF NOT EXISTS tt_sessions_day ON tt_sessions(ws,
  day_local);
CREATE INDEX IF NOT EXISTS tt_sessions_link ON
  tt_sessions(link_id);
CREATE INDEX IF NOT EXISTS tt_sessions_cx ON tt_sessions(cx);
CREATE INDEX IF NOT EXISTS tt_sessions_click ON
  tt_sessions(click_id);
CREATE UNIQUE INDEX IF NOT EXISTS tt_sessions_origin ON
  tt_sessions(origin, origin_id) WHERE origin_id IS NOT NULL;

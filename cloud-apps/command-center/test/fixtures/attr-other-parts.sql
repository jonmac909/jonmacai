-- Test-only DDL for tables owned by other Callix parts (attr part, P1a). Not a migration.
-- tt_links, tt_clicks: links branch 0087; tt_visitors, tt_visitor_aliases, tt_sessions: links branch 0088 (copied as pushed).
-- tt_payments (pay part), tt_session_class (rules part): v3 TDD section 9.2 DDL. All IF NOT EXISTS so a merged tree skips them.
-- Callix traffic tracker, part links (card t_a2a30b7660d24d8f): tracked links and every redirect click (TDD 9.2.1, section 4).
-- utm, smart and legacy links (section 4, F6-F9,
-- F84)
CREATE TABLE IF NOT EXISTS tt_links (
  id TEXT PRIMARY KEY,
  ws TEXT NOT NULL DEFAULT 'jonmac',
  kind TEXT NOT NULL CHECK (kind IN ('utm',
    'smart', 'legacy')),
  -- section 4.1 routes; NULL unless kind =
  -- 'legacy'
  legacy_kind TEXT CHECK (legacy_kind IN
    ('go_piece', 'resource', 'skool_slug', 'word',
    'bio', 'free', 'video', 'hgp_go', 'vv_go')),
  -- old key on the legacy route (section 4.1)
  legacy_ref TEXT,
  name TEXT,
  -- tracking host that serves the link
  host TEXT NOT NULL,
  -- 7 chars [A-Za-z0-9]: /l/<code>
  code TEXT,
  -- vanity path, or the legacy path
  path TEXT,
  -- 7-char id appended to the destination
  cx TEXT,
  destination_url TEXT NOT NULL,
  utm_source TEXT, utm_medium TEXT, utm_campaign
    TEXT, utm_content TEXT, utm_term TEXT,
  -- manual | youtube_auto | instagram_auto |
  -- tiktok_auto | manychat | legacy
  made_by TEXT NOT NULL DEFAULT 'manual',
  -- tr_pieces row for YouTube auto links (F9)
  piece_id TEXT,
  -- desc | pin | dm | bio (Content presets);
  -- one link per (ws, piece_id, placement)
  placement TEXT,
  -- ManyChat keyword (F84)
  keyword TEXT,
  created_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER,
  -- soft delete; the code is never reused
  deleted_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS tt_links_code ON
  tt_links(host, code) WHERE code IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS tt_links_path ON
  tt_links(host, path) WHERE path IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS tt_links_cx ON tt_links(cx)
  WHERE cx IS NOT NULL;
CREATE INDEX IF NOT EXISTS tt_links_list ON tt_links(ws,
  deleted_at, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS tt_links_piece ON
  tt_links(ws, piece_id, placement)
  WHERE piece_id IS NOT NULL;

-- every redirect, new and legacy (section 4)
CREATE TABLE IF NOT EXISTS tt_clicks (
  id TEXT PRIMARY KEY,
  ws TEXT NOT NULL DEFAULT 'jonmac',
  link_id TEXT,
  -- allowed: tt (written by the tracker: smart
  -- links, free/video) | tr | skool | hgp | vv
  -- (sections 4.1, 4.3, 9.1, 14.1); never an old
  -- table name
  origin TEXT NOT NULL,
  -- = id when origin is tt
  origin_id TEXT NOT NULL,
  at INTEGER NOT NULL,
  day_local TEXT NOT NULL,
  host TEXT, path TEXT, cx TEXT, dest_url TEXT,
  visitor_id TEXT,
  -- landing session, filled when the pixel
  -- reports the cx
  session_id TEXT,
  referrer TEXT, placement TEXT,
  ip TEXT, ua TEXT, country TEXT, city TEXT, asn
    INTEGER, as_org TEXT,
  device_type TEXT, sec_fetch_mode TEXT,
  team INTEGER NOT NULL DEFAULT 0,
  is_bot INTEGER NOT NULL DEFAULT 0,
  bot_reason TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  UNIQUE (origin, origin_id)
);
CREATE INDEX IF NOT EXISTS tt_clicks_link ON tt_clicks(link_id,
  at);
CREATE INDEX IF NOT EXISTS tt_clicks_day ON tt_clicks(ws,
  day_local);
CREATE INDEX IF NOT EXISTS tt_clicks_cx ON tt_clicks(cx);


-- Callix traffic tracker, part links: visitors and sessions (TDD 9.2.1), filled by ING-INT-MF (macframes.io mf_visits, origin mf) and later the pixel.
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
  tt_sessions(origin, origin_id) WHERE origin_id
  IS NOT NULL; -- links 0088 as pushed ends without these words (reported in attr-result.md)

CREATE TABLE IF NOT EXISTS tt_session_class (
  session_id TEXT PRIMARY KEY,
  ws TEXT NOT NULL DEFAULT 'jonmac',
  rules_version INTEGER NOT NULL,
  -- NULL = fallback classification
  rule_id TEXT,
  channel TEXT,
  platform TEXT, source TEXT, campaign TEXT, adset
    TEXT, ad TEXT, content TEXT, placement TEXT,
  classified_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tt_session_class_version ON
  tt_session_class(rules_version);
CREATE INDEX IF NOT EXISTS tt_session_class_channel ON
  tt_session_class(ws, channel, source);
CREATE TABLE IF NOT EXISTS tt_payments (
  id TEXT PRIMARY KEY,
  ws TEXT NOT NULL DEFAULT 'jonmac',
  -- matching tt_events row
  event_id TEXT,
  person_id TEXT,
  -- commas | skool | hgp | vv | manual | ...
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('purchase',
    'renewal', 'upsell', 'rebill', 'refund',
    'chargeback')),
  at INTEGER NOT NULL,
  day_local TEXT NOT NULL,
  -- Product column (F68)
  product TEXT,
  gross_cents INTEGER NOT NULL DEFAULT 0,
  -- cash collected
  cash_cents INTEGER NOT NULL DEFAULT 0,
  refund_cents INTEGER NOT NULL DEFAULT 0,
  -- after refunds: "Total Revenue" (F48)
  net_cents INTEGER NOT NULL DEFAULT 0,
  -- refund and chargeback rows (negative
  -- gross_cents): id of the payment they reverse
  -- (section 14.3)
  refund_of TEXT,
  -- test purchase; clean reads use is_test = 0
  -- (section 10)
  is_test INTEGER NOT NULL DEFAULT 0,
  currency TEXT,
  -- Payment Method column (F68)
  method TEXT,
  -- manual payments count in Total Revenue (F48)
  is_manual INTEGER NOT NULL DEFAULT 0,
  -- renewals use the first purchase's credits
  -- (section 7)
  first_purchase_id TEXT,
  -- macframes | viralview | hgp | clone |
  -- untagged, from tt_settings key
  -- commas_business_map (section 14.3)
  business TEXT,
  UNIQUE (ws, source, external_id)
);
CREATE INDEX IF NOT EXISTS tt_payments_person ON
  tt_payments(person_id, at);
CREATE INDEX IF NOT EXISTS tt_payments_day ON tt_payments(ws,
  day_local);

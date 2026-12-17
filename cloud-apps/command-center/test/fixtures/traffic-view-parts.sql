-- ==== copy of 0092_traffic_payments.sql (other part's branch, for view tests only; the integrator's real migration wins)
-- Callix part pay (TDD v3 9.2 tt_payments, 14.3 ING-PAY-COMMAS / ING-PAY-SKOOL / ING-PAY-MANUAL). Additive only.
-- Money rows behind revenue, cash and refunds (F48, F68, F77). Money is INTEGER cents plus the source's currency;
-- totals are per currency, never summed across currencies (9.0, TST-17).
-- A refund or chargeback is its own row: negative gross/cash/net, refund_of = the payment it reverses. A purchase row
-- keeps its own net; net revenue of an order = p.net_cents + SUM(refund rows' net_cents) (PQ-6 SQL).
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

-- Part pay additions (not in TDD 9.2, additive): the buyer's email as the source gave it (lower case), so the identity
-- part (attr) can resolve person_id later; the source's product id, the key commas_business_map is matched on.
ALTER TABLE tt_payments ADD COLUMN email TEXT;
ALTER TABLE tt_payments ADD COLUMN product_id TEXT;
CREATE INDEX IF NOT EXISTS tt_payments_refund_of ON tt_payments(refund_of);
CREATE INDEX IF NOT EXISTS tt_payments_business ON tt_payments(ws, business, day_local);

-- Settings: product -> business map (filled by the team from the Commas product list; keys are Commas product ids or
-- exact product names), and the jobs, all OFF (switching on is Jon's click, JC-06).
INSERT OR IGNORE INTO tt_settings (ws, key, value, updated_at) VALUES
  ('jonmac', 'commas_business_map', '{}', 0),
  ('jonmac', 'job.ING-PAY-COMMAS', '0', 0),
  ('jonmac', 'job.ING-PAY-COMMAS-RECONCILE', '0', 0),
  ('jonmac', 'job.ING-PAY-SKOOL', '0', 0);

-- ==== copy of 0095_traffic_identity.sql (other part's branch, for view tests only; the integrator's real migration wins)
-- Callix traffic tracker, part attr: identity (TDD v3 section 6, 9.2). People, normalised identities, merge log.
-- Additive only: new tt_ tables, DDL copied from the TDD. Writers: src/traffic/identity.js.

CREATE TABLE IF NOT EXISTS tt_people (
  id TEXT PRIMARY KEY,
  ws TEXT NOT NULL DEFAULT 'jonmac',
  -- arrival time, "Callix Leads" (F48)
  first_seen_at INTEGER NOT NULL,
  -- first identify or source-reported lead (F48
  -- "Leads")
  lead_at INTEGER,
  created_via TEXT NOT NULL CHECK (created_via IN
    ('pixel', 'form', 'import', 'crm_sync',
    'call_attendee', 'dial', 'payment')),
  name TEXT, first_name TEXT, last_name TEXT,
  -- display copies; matching uses tt_identities
  email TEXT, phone TEXT, ig TEXT, company TEXT,
  -- stage badge and Pipeline stage (F69)
  stage TEXT,
  -- "Set by a matched event" | "Set by call
  -- analysis" (section 8)
  stage_set_by TEXT,
  first_purchase_at INTEGER,
  -- team email match (section 10)
  team INTEGER NOT NULL DEFAULT 0,
  is_test INTEGER NOT NULL DEFAULT 0,
  -- GPC seen on any session: never sent to ad
  -- platforms (section 11, Our addition)
  ad_share_optout INTEGER NOT NULL DEFAULT 0,
  -- set on the losing row of a merge; never
  -- deleted (section 6)
  merged_into TEXT,
  -- b2b | b2c (F92); set by call_analysis or
  -- closer; a closer grade is never overwritten
  buyer_type TEXT CHECK (buyer_type IS NULL OR
    buyer_type IN ('b2b', 'b2c')),
  buyer_type_by TEXT,
  buyer_type_at INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tt_people_seen ON tt_people(ws,
  first_seen_at);
CREATE INDEX IF NOT EXISTS tt_people_lead ON tt_people(ws,
  lead_at);
CREATE INDEX IF NOT EXISTS tt_people_merged ON
  tt_people(merged_into);

-- normalised keys that resolve to a person
-- (section 6)
CREATE TABLE IF NOT EXISTS tt_identities (
  ws TEXT NOT NULL DEFAULT 'jonmac',
  -- email | phone | ig | skool_member | vv_user |
  -- commas_customer | hgp_customer | ...
  kind TEXT NOT NULL,
  -- email lower+trim, phone E.164, ig lower
  -- without @
  value TEXT NOT NULL,
  person_id TEXT NOT NULL,
  -- form | cal | skool | zapier | commas | vv |
  -- hgp | macframes | import
  source TEXT NOT NULL,
  first_seen_at INTEGER NOT NULL,
  PRIMARY KEY (ws, kind, value)
);
CREATE INDEX IF NOT EXISTS tt_identities_person ON
  tt_identities(person_id);

-- audit of merges, older person wins (section 6)
CREATE TABLE IF NOT EXISTS tt_person_merges (
  id TEXT PRIMARY KEY,
  ws TEXT NOT NULL DEFAULT 'jonmac',
  winner_id TEXT NOT NULL,
  loser_id TEXT NOT NULL,
  matched_kind TEXT NOT NULL,
  matched_value TEXT NOT NULL,
  repointed_rows INTEGER,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tt_person_merges_loser ON
  tt_person_merges(loser_id);

-- ==== copy of 0096_traffic_credits.sql (other part's branch, for view tests only; the integrator's real migration wins)
-- Callix traffic tracker, part attr: attribution credits (TDD v3 sections 7.2, 7.5, 9.2).
-- Additive only: new tt_ tables, DDL copied from the TDD. Writer: ATTR-RECALC (src/traffic/attribution.js).
-- tt_order_credits is insert-only: frozen at the first payment of an order (7.2, fault 2).


-- precomputed attribution, window "none" (section
-- 7, F52, F53)
CREATE TABLE IF NOT EXISTS tt_credits (
  ws TEXT NOT NULL DEFAULT 'jonmac',
  -- tt_events.id of the conversion
  conversion_id TEXT NOT NULL,
  -- lead | call_booked | purchase | cash
  conversion_kind TEXT NOT NULL,
  model TEXT NOT NULL CHECK (model IN
    ('last_click', 'first_click', 'linear',
    'time_decay', 'u_shaped')),
  -- 'none' = "No tracked clicks"; a click with
  -- no session: clk:<tt_clicks.id>
  touch_session_id TEXT NOT NULL,
  person_id TEXT,
  touch_at INTEGER,
  -- "Revenue by click date" buckets
  touch_day_local TEXT,
  conv_at INTEGER NOT NULL,
  conv_day_local TEXT NOT NULL,
  -- sums to 1 per conversion and model
  weight REAL NOT NULL,
  -- label cache: ATTR-RECALC refreshes it after
  -- every RULES-APPLY
  -- (section 14.9); source = 'No tracked clicks'
  -- when touch_session_id = 'none'
  platform TEXT, channel TEXT, source TEXT,
  -- from tt_session_class, tt_sessions and
  -- tt_ad_entities at recalc time
  campaign_id TEXT, adset_id TEXT, ad_id TEXT,
    creative_key TEXT,
  -- conversion value x weight: purchase =
  -- net_cents, cash = cash_cents, lead and
  -- call_booked = 0 (section 7.5)
  value_cents INTEGER,
  -- high: the buyer visitor id, cx or click id, or
  -- a visitor tied by email or handle; medium:
  -- evidence only (PRD N4)
  confidence TEXT CHECK (confidence IN ('high',
    'medium')),
  computed_at INTEGER NOT NULL,
  PRIMARY KEY (ws, conversion_id, model,
    touch_session_id)
);
CREATE INDEX IF NOT EXISTS tt_credits_conv_day ON tt_credits(ws,
  model, conv_day_local);
CREATE INDEX IF NOT EXISTS tt_credits_touch_day ON
  tt_credits(ws, model, touch_day_local);
CREATE INDEX IF NOT EXISTS tt_credits_touch ON
  tt_credits(touch_session_id);

-- frozen order credits (section 7.2): written
-- once at the first payment of an order, never
-- rewritten by ATTR-RECALC
CREATE TABLE IF NOT EXISTS tt_order_credits (
  ws TEXT NOT NULL DEFAULT 'jonmac',
  -- COALESCE(first_purchase_id, id) of tt_payments
  order_id TEXT NOT NULL,
  model TEXT NOT NULL,
  touch_session_id TEXT NOT NULL,
  weight REAL NOT NULL,
  frozen_at INTEGER NOT NULL,
  PRIMARY KEY (ws, order_id, model,
    touch_session_id)
);

-- ==== copy of 0088_traffic_sessions.sql (other part's branch, for view tests only; the integrator's real migration wins)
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

-- ==== copy of 0090_traffic_ads.sql (other part's branch, for view tests only; the integrator's real migration wins)
-- Traffic (Callix) ads spend, part meta (ING-ADS-META). TDD section 9.2.4 DDL; numbered 0090 per the build plan
-- (TDD names it 0086_traffic_ads.sql; 0083-0086 went to P0 base tables). Additive only: new tt_ tables, seed rows.
-- Google keyword tables (tt_ad_keywords, tt_click_keywords) come with ING-ADS-GOOGLE (P2).

-- tt_settings is P0's table (0083_traffic_core.sql, same DDL); IF NOT EXISTS keeps this branch runnable alone
-- and is a no-op once 0083 has made it.
CREATE TABLE IF NOT EXISTS tt_settings (
  ws TEXT NOT NULL DEFAULT 'jonmac',
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (ws, key)
);

CREATE TABLE IF NOT EXISTS tt_ad_spend (
  ws TEXT NOT NULL DEFAULT 'jonmac',
  -- meta | google | tiktok
  platform TEXT NOT NULL,
  account_id TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('campaign',
    'adset', 'ad')),
  entity_id TEXT NOT NULL,
  -- the ad account's own day (section 12)
  date TEXT NOT NULL,
  account_tz TEXT,
  spend_cents INTEGER NOT NULL,
  currency TEXT,
  -- when the source gives them
  impressions INTEGER, clicks INTEGER,
  -- vv_ad_spend | vv_meta_ad_spend | cost (F76 custom source) | meta_api (ING-ADS-META)
  origin TEXT NOT NULL,
  synced_at INTEGER NOT NULL,
  PRIMARY KEY (ws, platform, account_id, level,
    entity_id, date)
);
CREATE INDEX IF NOT EXISTS tt_ad_spend_day ON tt_ad_spend(ws,
  date);

-- names and creative facts for campaigns, ad sets, ads
CREATE TABLE IF NOT EXISTS tt_ad_entities (
  ws TEXT NOT NULL DEFAULT 'jonmac',
  platform TEXT NOT NULL,
  level TEXT NOT NULL CHECK (level IN ('campaign',
    'adset', 'ad')),
  entity_id TEXT NOT NULL,
  parent_id TEXT,
  account_id TEXT,
  name TEXT,
  status TEXT,
  -- same creative across campaigns ("Group by creative", F60)
  creative_key TEXT,
  -- first words of the video transcript (ING-ADS-CREATIVE-TX, PQ-8)
  hook_text TEXT,
  -- image | video | carousel
  format TEXT,
  -- R2 key or platform URL
  thumbnail_key TEXT,
  duration_s INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (ws, platform, level, entity_id)
);

-- ING-ADS-META settings, safe defaults (TST-13): job off, no ad account yet (JC-04), first day to pull = the day
-- Meta ads start (A3: a late switch-on re-pulls every day from here).
INSERT OR IGNORE INTO tt_settings (ws, key, value, updated_at) VALUES
  ('jonmac', 'job_ing_ads_meta', '0', 0),
  ('jonmac', 'meta_ad_account_id', '', 0),
  ('jonmac', 'meta_ads_start_date', '2026-12-21', 0);

-- ==== v3 TDD section 9 tt_credits label columns (platform, channel, source, campaign_id, adset_id, ad_id, creative_key):
-- the attr branch's 0096 lacks channel, source, adset_id, ad_id; the view reads them (F93 SQL uses c.ad_id).
ALTER TABLE tt_credits ADD COLUMN channel TEXT;
ALTER TABLE tt_credits ADD COLUMN source TEXT;
ALTER TABLE tt_credits ADD COLUMN adset_id TEXT;
ALTER TABLE tt_credits ADD COLUMN ad_id TEXT;

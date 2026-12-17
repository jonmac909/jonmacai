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

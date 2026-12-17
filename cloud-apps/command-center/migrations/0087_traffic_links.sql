-- Callix traffic tracker, part links (card t_a2a30b7660d24d8f): tracked links and every redirect click (TDD 9.2.1, section 4).
-- Additive only: new tt_ tables. DDL copied from the TDD; tt_links.placement + UNIQUE (ws, piece_id, placement) per FIX8 fault 7.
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


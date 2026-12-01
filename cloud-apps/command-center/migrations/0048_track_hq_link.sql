-- jonmac.ai/hq (t_155985a02f934686, 11-30). Additive only: one platform row and one piece row, nothing existing changes.
-- The piece is the AgentHQ DFY Install checkout ($8.5k offer) on Commas; src/trackv2.js hqRedirect sends /hq clicks to its
-- target_url and logs them in tr_clicks like /go. Its short code web-<id> also answers at /go/web-<id>.
INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('web', 'Web', '2026-11-30T00:00:00Z');
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'web', 'hq', 'AgentHQ DFY checkout', 'https://jonmac.ai/hq', NULL, '{}', 'web-' || n,
    'https://commas.com/checkout/Jo162cXE9TkXDM', '2026-11-30T00:00:00Z', '2026-11-30T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces);

-- jonmac.ai/resources tracking links, one per account (t_4aa9d1b07c5c4708, 12-01). Additive only: five piece rows on platform
-- 'web' (since 0048, like /hq, so platform tiles and collectors never see them as posts), nothing existing changes. src/trackv2.js resourcesRedirect sends /r/<code> to /resources?src=<code>
-- and logs each click in tr_clicks under its piece, so Track shows clicks per account.
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'web', 'resources-ig', 'Resources link: main IG', 'https://jonmac.ai/r/ig', NULL, '{}', 'web-' || n,
    'https://jonmac.ai/resources?src=ig', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z' FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces);
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'web', 'resources-tt', 'Resources link: main TikTok', 'https://jonmac.ai/r/tt', NULL, '{}', 'web-' || n,
    'https://jonmac.ai/resources?src=tt', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z' FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces);
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'web', 'resources-yts', 'Resources link: YouTube Shorts', 'https://jonmac.ai/r/yts', NULL, '{}', 'web-' || n,
    'https://jonmac.ai/resources?src=yts', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z' FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces);
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'web', 'resources-yt', 'Resources link: Jon Mac YouTube', 'https://jonmac.ai/r/yt', NULL, '{}', 'web-' || n,
    'https://jonmac.ai/resources?src=yt', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z' FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces);
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'web', 'resources-ytai', 'Resources link: @JonMacAI YouTube', 'https://jonmac.ai/r/ytai', NULL, '{}', 'web-' || n,
    'https://jonmac.ai/resources?src=ytai', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z' FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces);

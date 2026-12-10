-- jonmac.ai/watchigai: tracked comment-DM link for the WATCH reel on Instagram @jonmac.ai (t_db73daa86711447a). "watch" is an
-- account-only word (src/skoolroutes.js ACCOUNT_ONLY_WORDS, jonmac.ai/watch is the Viral View page), so no word register ties it:
-- this does, in the same shape and guard as 0057 (/igreels). Additive only: INSERT OR IGNORE of one piece and one tie, nothing
-- existing changes, safe to run twice, an empty test database stays empty.
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:watchigai', 'jonmac.ai/watchigai', 'https://jonmac.ai/watchigai', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'watchigai')
    AND (EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'ig' AND external_id NOT LIKE 'link:%') OR EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'ig'));
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'watchigai', id, '2026-12-10T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:watchigai';

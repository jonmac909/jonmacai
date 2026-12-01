-- jonmac.ai/ig2 (t_30e54b302e0047d1): Jon's 2nd Instagram @jonmacofficial. Additive only: INSERT OR IGNORE of piece and
-- tie rows, nothing existing changes, safe to run twice. Track then shows one Instagram row per account:
--   @jonmacbiz      = jonmac.ai/ig (and old /s/ig, which 301s to /ig and counts as 'ig'), piece 'link:ig'
--   @jonmacofficial = jonmac.ai/ig2, piece 'link:ig2'
-- Same shape as 0050's link-named pieces, so the two files agree in either order: 'ig' is only given a piece when no piece
-- owns it yet (0050 may have made 'link:ig' already). Only written on a Track database that has real Instagram posts
-- (or where /ig is already tied, as after 0050), so an empty test database stays empty. src/trackv2_api.js names the rows
-- after the account.
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:ig', '@jonmacbiz bio link (jonmac.ai/ig)', 'https://jonmac.ai/ig', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'ig') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'ig' AND external_id NOT LIKE 'link:%');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'ig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:ig';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:ig2', '@jonmacofficial bio link (jonmac.ai/ig2)', 'https://jonmac.ai/ig2', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'ig2')
    AND (EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'ig' AND external_id NOT LIKE 'link:%') OR EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'ig'));
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'ig2', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:ig2';

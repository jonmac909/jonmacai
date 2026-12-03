-- One tracked bio link per extra Instagram account, same shape and guard as /ig2 (0051). Additive only: INSERT OR IGNORE of
-- piece and tie rows, nothing existing changes, safe to run twice, an empty test database stays empty:
--   @jonmac.ai = jonmac.ai/igai, piece 'link:igai'
--   @jonmacdaily = jonmac.ai/igdaily, piece 'link:igdaily'
--   @morejonmac = jonmac.ai/igmore, piece 'link:igmore'
--   @jonmacdoesai = jonmac.ai/igdoes, piece 'link:igdoes'
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:igai', '@jonmac.ai bio link (jonmac.ai/igai)', 'https://jonmac.ai/igai', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-03T00:00:00Z', '2026-12-03T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'igai')
    AND (EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'ig' AND external_id NOT LIKE 'link:%') OR EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'ig'));
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'igai', id, '2026-12-03T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:igai';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:igdaily', '@jonmacdaily bio link (jonmac.ai/igdaily)', 'https://jonmac.ai/igdaily', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-03T00:00:00Z', '2026-12-03T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'igdaily')
    AND (EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'ig' AND external_id NOT LIKE 'link:%') OR EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'ig'));
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'igdaily', id, '2026-12-03T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:igdaily';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:igmore', '@morejonmac bio link (jonmac.ai/igmore)', 'https://jonmac.ai/igmore', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-03T00:00:00Z', '2026-12-03T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'igmore')
    AND (EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'ig' AND external_id NOT LIKE 'link:%') OR EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'ig'));
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'igmore', id, '2026-12-03T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:igmore';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:igdoes', '@jonmacdoesai bio link (jonmac.ai/igdoes)', 'https://jonmac.ai/igdoes', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-03T00:00:00Z', '2026-12-03T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'igdoes')
    AND (EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'ig' AND external_id NOT LIKE 'link:%') OR EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'ig'));
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'igdoes', id, '2026-12-03T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:igdoes';

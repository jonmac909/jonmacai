-- jonmac.ai/igreels: tracked bio link for Jon's Instagram @jonmacreels, same shape and guard as 0055 (/igmore and the rest).
-- Additive only: INSERT OR IGNORE of one piece and one tie, nothing existing changes, safe to run twice, an empty test
-- database stays empty.
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:igreels', '@jonmacreels bio link (jonmac.ai/igreels)', 'https://jonmac.ai/igreels', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-03T00:00:00Z', '2026-12-03T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'igreels')
    AND (EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'ig' AND external_id NOT LIKE 'link:%') OR EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'ig'));
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'igreels', id, '2026-12-03T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:igreels';

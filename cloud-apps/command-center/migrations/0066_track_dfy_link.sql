-- jonmac.ai/dfy (t_386c0bb2f85b4957, 2026-12-10): Jon's DFY offer Google Doc, counted on its own web piece like /chat (0056).
-- Additive only and re-runnable: one piece row, nothing existing changes. src/trackv2.js dfyRedirect sends clicks to
-- target_url (docs.google.com only) and logs them in tr_clicks. Its short code web-<id> also answers at /go/web-<id>.
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'web', 'dfy', 'DFY offer doc (/dfy)', 'https://jonmac.ai/dfy', NULL, '{}', 'web-' || n,
    'https://docs.google.com/document/d/1dGMmnp2MV-RPBU3Me1QxuFOkbKjGlyV3AZOafBrDFnA/edit?usp=sharing', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces)
  WHERE NOT EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'web' AND external_id = 'dfy');

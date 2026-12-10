-- jonmac.ai/checkout (t_4ce41261ae6345e5, 2026-12-10): the Commas close link for Skool DM sales, counted on its own web piece like /call (0067).
-- Additive only and re-runnable: one piece row, nothing existing changes. src/trackv2.js checkoutRedirect sends clicks to
-- target_url (commas.com only) and logs them in tr_clicks. Its short code web-<id> also answers at /go/web-<id>.
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'web', 'checkout', 'Checkout (/checkout)', 'https://jonmac.ai/checkout', NULL, '{}', 'web-' || n,
    'https://commas.com/checkout/ggr8DkS3HNcqS', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces)
  WHERE NOT EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'web' AND external_id = 'checkout');

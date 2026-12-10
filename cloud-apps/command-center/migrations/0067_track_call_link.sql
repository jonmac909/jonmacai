-- jonmac.ai/call (t_386c0bb2f85b4957, 2026-12-10): Jon's Cal.com booking page, counted on its own web piece like /dfy (0066).
-- Additive only and re-runnable: one piece row, nothing existing changes. src/trackv2.js callRedirect sends clicks to
-- target_url (cal.com only) and logs them in tr_clicks. Its short code web-<id> also answers at /go/web-<id>.
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'web', 'call', 'Book a call (/call)', 'https://jonmac.ai/call', NULL, '{}', 'web-' || n,
    'https://cal.com/jon-mac-7tvk9z/jonmac?overlayCalendar=true', '2026-12-10T00:00:00Z', '2026-12-10T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces)
  WHERE NOT EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'web' AND external_id = 'call');

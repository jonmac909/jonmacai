-- jonmac.ai/chat: the WhatsApp chat link Jon sends in Skool DMs, counted on its own web piece. Additive only and re-runnable:
-- one piece row, nothing existing changes. src/trackv2.js chatRedirect sends clicks to target_url (wa.me only) and
-- logs them in tr_clicks. Its short code web-<id> also answers at /go/web-<id>.
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'web', 'chat', 'WhatsApp chat, Skool DM link (/chat)', 'https://jonmac.ai/chat', NULL, '{}', 'web-' || n,
    'https://wa.me/message/WGO3T6NOHCTHM1', '2026-12-03T00:00:00Z', '2026-12-03T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces);

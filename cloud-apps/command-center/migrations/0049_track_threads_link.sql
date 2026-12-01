-- jonmac.ai/threads (Threads bio link for @jonmacofficial). Additive only: one piece row, nothing existing changes.
-- Platform 'th' (Threads) comes from 0040; INSERT OR IGNORE keeps this safe if it is missing or the file runs twice.
-- src/trackv2.js threadsRedirect sends /threads clicks to target_url (Skool only) and logs them in tr_clicks like /hq.
INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('th', 'Threads', '2026-12-01T00:00:00Z');
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'th', 'bio', 'Threads bio', 'https://jonmac.ai/threads', NULL, '{}', 'th-' || n,
    'https://www.skool.com/jonmac', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces);

-- jonmac.ai/agenthq: same AgentHQ DFY checkout as /hq (0048), counted on its own web piece. Additive only and re-runnable:
-- one piece row, nothing existing changes. src/trackv2.js agenthqRedirect sends clicks to target_url (commas.com only) and
-- logs them in tr_clicks. Its short code web-<id> also answers at /go/web-<id>.
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'web', 'agenthq', 'AgentHQ DFY checkout (/agenthq)', 'https://jonmac.ai/agenthq', NULL, '{}', 'web-' || n,
    'https://commas.com/checkout/Jo162cXE9TkXDM', '2026-12-03T00:00:00Z', '2026-12-03T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces);

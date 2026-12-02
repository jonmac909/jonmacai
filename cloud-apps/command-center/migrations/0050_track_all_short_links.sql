-- Every jonmac.ai short link is a tracked link (Jon 2026-12-01, t_ed1892c74ff14862: "all short links are tracking links, always").
-- Additive only: INSERT OR IGNORE of platform, piece and tie rows; nothing existing changes. Safe to run twice.
-- 1. Links whose own post is known are tied to it (checked 12-01 against the live rows: video id, or the reel caption that names the link).
--    jonmac.ai/gemini = 'Google AI Pro vs Ultra' (yt U-QdgZM8RaA, yt-200); it still sends people to https://www.skool.com/jonmac/about.
-- 2. Every other link gets a piece named after it (external id 'link:<slug>', title 'jonmac.ai/<slug>') on its own platform,
--    so its clicks count in Track; a real post that names the link later wins over it (src/trackv2_api.js linkOwners).
-- 3. jonmac.ai/skool gets the web piece 'skool' (src/skool.js skoolHome logs its clicks like /hq).
-- Rows for a D1 link or word are only written when that link or word exists. Link-named pieces and the skool piece are only
-- written on the live Track database (it has the gemini video, yt U-QdgZM8RaA), so an empty test database stays empty.
INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('yt', 'YouTube', '2026-12-01T00:00:00Z'), ('ig', 'Instagram', '2026-12-01T00:00:00Z'), ('tt', 'TikTok', '2026-12-01T00:00:00Z'),
  ('x', 'X', '2026-12-01T00:00:00Z'), ('li', 'LinkedIn', '2026-12-01T00:00:00Z'), ('fb', 'Facebook', '2026-12-01T00:00:00Z'), ('web', 'Web', '2026-12-01T00:00:00Z');

INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'gemini', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'openbot', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'a-rVP3m5SDc';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'apps', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'CYIjngahXQg';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'astra-seedance', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'lmajeGL-1B8';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'astra-ugc-ads', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'jiwzKmYi4NU';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'astra62-test', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'pYL5hzAf-wA';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'mythos52', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'lF36cJoSQZ4';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'fable52-motion', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = '_jvNQnig_Hc';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'ai-agents-hacking', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = '3ri6gHfA5Yw';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'ig-affiliate-page', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'LX4Lukpd42Q';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'claude-stop-chatting', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'OwAMBf2Ay40';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'gemini-4-neon', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'TlZK_qF2qCI';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'reanimateig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = '18120333755327632';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'motionig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = '18123588230058302';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'styleig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = '18291583174289688';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'reanimatett', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = '7712518538002484501';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'stylett', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = '7713281529811701013';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'motiontt', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = '7714114091194846465';

INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:ai-agents-hacking', 'jonmac.ai/ai-agents-hacking', 'https://jonmac.ai/ai-agents-hacking', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'ai-agents-hacking') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_links WHERE slug = 'ai-agents-hacking');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'ai-agents-hacking', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:ai-agents-hacking';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:apps', 'jonmac.ai/apps', 'https://jonmac.ai/apps', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'apps') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'apps');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'apps', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:apps';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'fb', 'link:appsfb', 'jonmac.ai/appsfb', 'https://jonmac.ai/appsfb', NULL, '{}', 'fb-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'appsfb') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'apps');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'appsfb', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'fb' AND external_id = 'link:appsfb';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:appsig', 'jonmac.ai/appsig', 'https://jonmac.ai/appsig', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'appsig') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'apps');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'appsig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:appsig';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'li', 'link:appsli', 'jonmac.ai/appsli', 'https://jonmac.ai/appsli', NULL, '{}', 'li-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'appsli') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'apps');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'appsli', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'li' AND external_id = 'link:appsli';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'tt', 'link:appstt', 'jonmac.ai/appstt', 'https://jonmac.ai/appstt', NULL, '{}', 'tt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'appstt') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'apps');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'appstt', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = 'link:appstt';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'x', 'link:appsx', 'jonmac.ai/appsx', 'https://jonmac.ai/appsx', NULL, '{}', 'x-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'appsx') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'apps');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'appsx', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'x' AND external_id = 'link:appsx';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:astra-seedance', 'jonmac.ai/astra-seedance', 'https://jonmac.ai/astra-seedance', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'astra-seedance') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_links WHERE slug = 'astra-seedance');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'astra-seedance', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:astra-seedance';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:astra-ugc-ads', 'jonmac.ai/astra-ugc-ads', 'https://jonmac.ai/astra-ugc-ads', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'astra-ugc-ads') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_links WHERE slug = 'astra-ugc-ads');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'astra-ugc-ads', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:astra-ugc-ads';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:astra62-test', 'jonmac.ai/astra62-test', 'https://jonmac.ai/astra62-test', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'astra62-test') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_links WHERE slug = 'astra62-test');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'astra62-test', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:astra62-test';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:claude-editing', 'jonmac.ai/claude-editing', 'https://jonmac.ai/claude-editing', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'claude-editing') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_links WHERE slug = 'claude-editing');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'claude-editing', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:claude-editing';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:claude-stop-chatting', 'jonmac.ai/claude-stop-chatting', 'https://jonmac.ai/claude-stop-chatting', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'claude-stop-chatting') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_links WHERE slug = 'claude-stop-chatting');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'claude-stop-chatting', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:claude-stop-chatting';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:fable52-motion', 'jonmac.ai/fable52-motion', 'https://jonmac.ai/fable52-motion', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'fable52-motion') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_links WHERE slug = 'fable52-motion');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'fable52-motion', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:fable52-motion';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'fb', 'link:fb', 'jonmac.ai/fb', 'https://jonmac.ai/fb', NULL, '{}', 'fb-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'fb') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'fb', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'fb' AND external_id = 'link:fb';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:gemini', 'jonmac.ai/gemini', 'https://jonmac.ai/gemini', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'gemini') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'gemini');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'gemini', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:gemini';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:gemini-4-neon', 'jonmac.ai/gemini-4-neon', 'https://jonmac.ai/gemini-4-neon', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'gemini-4-neon') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_links WHERE slug = 'gemini-4-neon');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'gemini-4-neon', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:gemini-4-neon';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'fb', 'link:geminifb', 'jonmac.ai/geminifb', 'https://jonmac.ai/geminifb', NULL, '{}', 'fb-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'geminifb') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'gemini');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'geminifb', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'fb' AND external_id = 'link:geminifb';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:geminiig', 'jonmac.ai/geminiig', 'https://jonmac.ai/geminiig', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'geminiig') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'gemini');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'geminiig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:geminiig';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'li', 'link:geminili', 'jonmac.ai/geminili', 'https://jonmac.ai/geminili', NULL, '{}', 'li-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'geminili') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'gemini');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'geminili', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'li' AND external_id = 'link:geminili';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'tt', 'link:geminitt', 'jonmac.ai/geminitt', 'https://jonmac.ai/geminitt', NULL, '{}', 'tt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'geminitt') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'gemini');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'geminitt', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = 'link:geminitt';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'x', 'link:geminix', 'jonmac.ai/geminix', 'https://jonmac.ai/geminix', NULL, '{}', 'x-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'geminix') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'gemini');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'geminix', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'x' AND external_id = 'link:geminix';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:google', 'jonmac.ai/google', 'https://jonmac.ai/google', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'google') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'google', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:google';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'fb', 'link:googlefb', 'jonmac.ai/googlefb', 'https://jonmac.ai/googlefb', NULL, '{}', 'fb-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'googlefb') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'googlefb', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'fb' AND external_id = 'link:googlefb';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:googleig', 'jonmac.ai/googleig', 'https://jonmac.ai/googleig', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'googleig') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'googleig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:googleig';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'li', 'link:googleli', 'jonmac.ai/googleli', 'https://jonmac.ai/googleli', NULL, '{}', 'li-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'googleli') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'googleli', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'li' AND external_id = 'link:googleli';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'tt', 'link:googlett', 'jonmac.ai/googlett', 'https://jonmac.ai/googlett', NULL, '{}', 'tt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'googlett') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'googlett', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = 'link:googlett';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'x', 'link:googlex', 'jonmac.ai/googlex', 'https://jonmac.ai/googlex', NULL, '{}', 'x-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'googlex') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'googlex', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'x' AND external_id = 'link:googlex';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:gravity', 'jonmac.ai/gravity', 'https://jonmac.ai/gravity', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'gravity') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'gravity');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'gravity', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:gravity';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'fb', 'link:gravityfb', 'jonmac.ai/gravityfb', 'https://jonmac.ai/gravityfb', NULL, '{}', 'fb-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'gravityfb') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'gravity');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'gravityfb', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'fb' AND external_id = 'link:gravityfb';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:gravityig', 'jonmac.ai/gravityig', 'https://jonmac.ai/gravityig', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'gravityig') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'gravity');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'gravityig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:gravityig';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'li', 'link:gravityli', 'jonmac.ai/gravityli', 'https://jonmac.ai/gravityli', NULL, '{}', 'li-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'gravityli') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'gravity');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'gravityli', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'li' AND external_id = 'link:gravityli';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'tt', 'link:gravitytt', 'jonmac.ai/gravitytt', 'https://jonmac.ai/gravitytt', NULL, '{}', 'tt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'gravitytt') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'gravity');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'gravitytt', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = 'link:gravitytt';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'x', 'link:gravityx', 'jonmac.ai/gravityx', 'https://jonmac.ai/gravityx', NULL, '{}', 'x-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'gravityx') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'gravity');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'gravityx', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'x' AND external_id = 'link:gravityx';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:ig', 'jonmac.ai/ig', 'https://jonmac.ai/ig', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'ig') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'ig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:ig';
-- jonmac.ai/ig2 (@jonmacofficial, migration 0051): same piece and tie as 0051 makes, so either order ends tied, one row per account.
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:ig2', '@jonmacofficial bio link (jonmac.ai/ig2)', 'https://jonmac.ai/ig2', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'ig2') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'ig2', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:ig2';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:ig-affiliate-page', 'jonmac.ai/ig-affiliate-page', 'https://jonmac.ai/ig-affiliate-page', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'ig-affiliate-page') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_links WHERE slug = 'ig-affiliate-page');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'ig-affiliate-page', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:ig-affiliate-page';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:jonmacbiz', 'jonmac.ai/jonmacbiz', 'https://jonmac.ai/jonmacbiz', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'jonmacbiz') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_links WHERE slug = 'jonmacbiz');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'jonmacbiz', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:jonmacbiz';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:levels', 'jonmac.ai/levels', 'https://jonmac.ai/levels', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'levels') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'levels');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'levels', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:levels';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'fb', 'link:levelsfb', 'jonmac.ai/levelsfb', 'https://jonmac.ai/levelsfb', NULL, '{}', 'fb-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'levelsfb') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'levels');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'levelsfb', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'fb' AND external_id = 'link:levelsfb';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:levelsig', 'jonmac.ai/levelsig', 'https://jonmac.ai/levelsig', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'levelsig') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'levels');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'levelsig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:levelsig';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'li', 'link:levelsli', 'jonmac.ai/levelsli', 'https://jonmac.ai/levelsli', NULL, '{}', 'li-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'levelsli') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'levels');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'levelsli', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'li' AND external_id = 'link:levelsli';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'tt', 'link:levelstt', 'jonmac.ai/levelstt', 'https://jonmac.ai/levelstt', NULL, '{}', 'tt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'levelstt') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'levels');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'levelstt', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = 'link:levelstt';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'x', 'link:levelsx', 'jonmac.ai/levelsx', 'https://jonmac.ai/levelsx', NULL, '{}', 'x-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'levelsx') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'levels');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'levelsx', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'x' AND external_id = 'link:levelsx';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'li', 'link:li', 'jonmac.ai/li', 'https://jonmac.ai/li', NULL, '{}', 'li-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'li') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'li', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'li' AND external_id = 'link:li';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:lucyqa', 'jonmac.ai/lucyqa', 'https://jonmac.ai/lucyqa', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'lucyqa') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'lucyqa');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'lucyqa', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:lucyqa';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'fb', 'link:lucyqafb', 'jonmac.ai/lucyqafb', 'https://jonmac.ai/lucyqafb', NULL, '{}', 'fb-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'lucyqafb') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'lucyqa');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'lucyqafb', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'fb' AND external_id = 'link:lucyqafb';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:lucyqaig', 'jonmac.ai/lucyqaig', 'https://jonmac.ai/lucyqaig', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'lucyqaig') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'lucyqa');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'lucyqaig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:lucyqaig';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'li', 'link:lucyqali', 'jonmac.ai/lucyqali', 'https://jonmac.ai/lucyqali', NULL, '{}', 'li-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'lucyqali') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'lucyqa');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'lucyqali', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'li' AND external_id = 'link:lucyqali';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'tt', 'link:lucyqatt', 'jonmac.ai/lucyqatt', 'https://jonmac.ai/lucyqatt', NULL, '{}', 'tt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'lucyqatt') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'lucyqa');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'lucyqatt', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = 'link:lucyqatt';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'x', 'link:lucyqax', 'jonmac.ai/lucyqax', 'https://jonmac.ai/lucyqax', NULL, '{}', 'x-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'lucyqax') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'lucyqa');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'lucyqax', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'x' AND external_id = 'link:lucyqax';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:macframes', 'jonmac.ai/macframes', 'https://jonmac.ai/macframes', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'macframes') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_links WHERE slug = 'macframes');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'macframes', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:macframes';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:motion', 'jonmac.ai/motion', 'https://jonmac.ai/motion', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'motion') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'motion');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'motion', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:motion';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'fb', 'link:motionfb', 'jonmac.ai/motionfb', 'https://jonmac.ai/motionfb', NULL, '{}', 'fb-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'motionfb') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'motion');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'motionfb', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'fb' AND external_id = 'link:motionfb';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:motionig', 'jonmac.ai/motionig', 'https://jonmac.ai/motionig', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'motionig') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'motion');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'motionig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:motionig';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'li', 'link:motionli', 'jonmac.ai/motionli', 'https://jonmac.ai/motionli', NULL, '{}', 'li-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'motionli') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'motion');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'motionli', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'li' AND external_id = 'link:motionli';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'tt', 'link:motiontt', 'jonmac.ai/motiontt', 'https://jonmac.ai/motiontt', NULL, '{}', 'tt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'motiontt') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'motion');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'motiontt', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = 'link:motiontt';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'x', 'link:motionx', 'jonmac.ai/motionx', 'https://jonmac.ai/motionx', NULL, '{}', 'x-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'motionx') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'motion');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'motionx', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'x' AND external_id = 'link:motionx';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:mythos52', 'jonmac.ai/mythos52', 'https://jonmac.ai/mythos52', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'mythos52') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_links WHERE slug = 'mythos52');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'mythos52', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:mythos52';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:neon', 'jonmac.ai/neon', 'https://jonmac.ai/neon', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'neon') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'neon', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:neon';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'fb', 'link:neonfb', 'jonmac.ai/neonfb', 'https://jonmac.ai/neonfb', NULL, '{}', 'fb-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'neonfb') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'neonfb', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'fb' AND external_id = 'link:neonfb';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:neonig', 'jonmac.ai/neonig', 'https://jonmac.ai/neonig', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'neonig') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'neonig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:neonig';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'li', 'link:neonli', 'jonmac.ai/neonli', 'https://jonmac.ai/neonli', NULL, '{}', 'li-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'neonli') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'neonli', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'li' AND external_id = 'link:neonli';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'tt', 'link:neontt', 'jonmac.ai/neontt', 'https://jonmac.ai/neontt', NULL, '{}', 'tt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'neontt') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'neontt', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = 'link:neontt';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'x', 'link:neonx', 'jonmac.ai/neonx', 'https://jonmac.ai/neonx', NULL, '{}', 'x-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'neonx') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'neonx', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'x' AND external_id = 'link:neonx';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:openbot', 'jonmac.ai/openbot', 'https://jonmac.ai/openbot', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'openbot') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'openbot');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'openbot', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:openbot';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'fb', 'link:openbotfb', 'jonmac.ai/openbotfb', 'https://jonmac.ai/openbotfb', NULL, '{}', 'fb-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'openbotfb') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'openbot');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'openbotfb', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'fb' AND external_id = 'link:openbotfb';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:openbotig', 'jonmac.ai/openbotig', 'https://jonmac.ai/openbotig', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'openbotig') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'openbot');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'openbotig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:openbotig';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'li', 'link:openbotli', 'jonmac.ai/openbotli', 'https://jonmac.ai/openbotli', NULL, '{}', 'li-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'openbotli') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'openbot');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'openbotli', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'li' AND external_id = 'link:openbotli';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'tt', 'link:openbottt', 'jonmac.ai/openbottt', 'https://jonmac.ai/openbottt', NULL, '{}', 'tt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'openbottt') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'openbot');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'openbottt', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = 'link:openbottt';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'x', 'link:openbotx', 'jonmac.ai/openbotx', 'https://jonmac.ai/openbotx', NULL, '{}', 'x-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'openbotx') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'openbot');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'openbotx', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'x' AND external_id = 'link:openbotx';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:reanimate', 'jonmac.ai/reanimate', 'https://jonmac.ai/reanimate', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'reanimate') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'reanimate');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'reanimate', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:reanimate';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'fb', 'link:reanimatefb', 'jonmac.ai/reanimatefb', 'https://jonmac.ai/reanimatefb', NULL, '{}', 'fb-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'reanimatefb') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'reanimate');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'reanimatefb', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'fb' AND external_id = 'link:reanimatefb';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:reanimateig', 'jonmac.ai/reanimateig', 'https://jonmac.ai/reanimateig', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'reanimateig') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'reanimate');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'reanimateig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:reanimateig';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'li', 'link:reanimateli', 'jonmac.ai/reanimateli', 'https://jonmac.ai/reanimateli', NULL, '{}', 'li-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'reanimateli') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'reanimate');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'reanimateli', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'li' AND external_id = 'link:reanimateli';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'tt', 'link:reanimatett', 'jonmac.ai/reanimatett', 'https://jonmac.ai/reanimatett', NULL, '{}', 'tt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'reanimatett') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'reanimate');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'reanimatett', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = 'link:reanimatett';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'x', 'link:reanimatex', 'jonmac.ai/reanimatex', 'https://jonmac.ai/reanimatex', NULL, '{}', 'x-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'reanimatex') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'reanimate');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'reanimatex', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'x' AND external_id = 'link:reanimatex';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:skills', 'jonmac.ai/skills', 'https://jonmac.ai/skills', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'skills') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'skills');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'skills', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:skills';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'fb', 'link:skillsfb', 'jonmac.ai/skillsfb', 'https://jonmac.ai/skillsfb', NULL, '{}', 'fb-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'skillsfb') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'skills');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'skillsfb', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'fb' AND external_id = 'link:skillsfb';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:skillsig', 'jonmac.ai/skillsig', 'https://jonmac.ai/skillsig', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'skillsig') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'skills');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'skillsig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:skillsig';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'li', 'link:skillsli', 'jonmac.ai/skillsli', 'https://jonmac.ai/skillsli', NULL, '{}', 'li-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'skillsli') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'skills');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'skillsli', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'li' AND external_id = 'link:skillsli';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'tt', 'link:skillstt', 'jonmac.ai/skillstt', 'https://jonmac.ai/skillstt', NULL, '{}', 'tt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'skillstt') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'skills');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'skillstt', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = 'link:skillstt';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'x', 'link:skillsx', 'jonmac.ai/skillsx', 'https://jonmac.ai/skillsx', NULL, '{}', 'x-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'skillsx') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'skills');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'skillsx', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'x' AND external_id = 'link:skillsx';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:style', 'jonmac.ai/style', 'https://jonmac.ai/style', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'style') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'style');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'style', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:style';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'fb', 'link:stylefb', 'jonmac.ai/stylefb', 'https://jonmac.ai/stylefb', NULL, '{}', 'fb-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'stylefb') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'style');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'stylefb', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'fb' AND external_id = 'link:stylefb';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'ig', 'link:styleig', 'jonmac.ai/styleig', 'https://jonmac.ai/styleig', NULL, '{}', 'ig-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'styleig') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'style');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'styleig', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = 'link:styleig';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'li', 'link:styleli', 'jonmac.ai/styleli', 'https://jonmac.ai/styleli', NULL, '{}', 'li-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'styleli') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'style');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'styleli', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'li' AND external_id = 'link:styleli';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'tt', 'link:stylett', 'jonmac.ai/stylett', 'https://jonmac.ai/stylett', NULL, '{}', 'tt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'stylett') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'style');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'stylett', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = 'link:stylett';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'x', 'link:stylex', 'jonmac.ai/stylex', 'https://jonmac.ai/stylex', NULL, '{}', 'x-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'stylex') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA') AND EXISTS (SELECT 1 FROM skool_words WHERE word = 'style');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'stylex', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'x' AND external_id = 'link:stylex';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'tt', 'link:tt', 'jonmac.ai/tt', 'https://jonmac.ai/tt', NULL, '{}', 'tt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'tt') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'tt', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'tt' AND external_id = 'link:tt';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'x', 'link:x', 'jonmac.ai/x', 'https://jonmac.ai/x', NULL, '{}', 'x-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'x') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'x', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'x' AND external_id = 'link:x';
INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'yt', 'link:youtube', 'jonmac.ai/youtube', 'https://jonmac.ai/youtube', NULL, '{}', 'yt-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE NOT EXISTS (SELECT 1 FROM tr_slug_pieces WHERE slug = 'youtube') AND EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'youtube', id, '2026-12-01T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'link:youtube';

INSERT OR IGNORE INTO tr_pieces (id, platform, external_id, title, url, format, tags, short_code, target_url, created_at, updated_at)
  SELECT n, 'web', 'skool', 'jonmac.ai/skool (Skool join link)', 'https://jonmac.ai/skool', NULL, '{}', 'web-' || n, 'https://www.skool.com/jonmac/about', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z'
  FROM (SELECT COALESCE(MAX(id), 0) + 1 AS n FROM tr_pieces) WHERE EXISTS (SELECT 1 FROM tr_pieces WHERE platform = 'yt' AND external_id = 'U-QdgZM8RaA');

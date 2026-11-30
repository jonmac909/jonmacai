-- Track v2 (t_b186ff189c6741d1, 11-30). Additive only: two new tables and four link rows, nothing existing changes.
-- One daily insights doc per Vancouver day (markdown), posted by Sydney (POST /dashboard/api/track2/insights).
CREATE TABLE IF NOT EXISTS tr_insight_docs (
  date TEXT PRIMARY KEY, -- YYYY-MM-DD, America/Vancouver day
  text TEXT NOT NULL, -- markdown, shown escaped on #track/insights
  by TEXT, -- bot or 'jon'
  updated_at TEXT NOT NULL
);

-- A Skool short link (jonmac.ai/<slug>, skool_links or a one-word link) that belongs to a piece: its clicks and the sales
-- its 24 h last-click estimate credits count on that piece's row. Sales rows are never changed.
CREATE TABLE IF NOT EXISTS tr_slug_pieces (
  slug TEXT PRIMARY KEY,
  piece_id INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

-- Checked 11-30 against the live rows: link title or video URL is the piece's.
-- neon = 'Gemini 4 Neon' (yt-85), gravity = 'Master Antigravity + Gemini Neon in 15 min' (yt-82),
-- levels = youtube.com/watch?v=LE7vjHxGYCQ (yt-84), claude-editing = youtu.be/WOJU7SPvk3Y (yt-91).
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at)
  SELECT 'neon', id, '2026-11-30T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'TlZK_qF2qCI';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at)
  SELECT 'gravity', id, '2026-11-30T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'HH3A8PgYpwU';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at)
  SELECT 'levels', id, '2026-11-30T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'LE7vjHxGYCQ';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at)
  SELECT 'claude-editing', id, '2026-11-30T00:00:00Z' FROM tr_pieces WHERE platform = 'yt' AND external_id = 'WOJU7SPvk3Y';

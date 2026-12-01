-- Track IG per post (t_4b2d210fc3194eb0, 11-30). Additive only: link rows, nothing existing changes.
-- OpenReply automations (replies.jonmac.ai, read 11-30) name the reel each DM link belongs to:
-- SKILLS - 5 Claude Skills: reel DgIJ6V9u6_2 (media 18601739437069118) sends jonmac.ai/skillsig.
-- STYLE - Editing style skill: reel DgSwmUrOaEG (media 18291583174289688) sends jonmac.ai/styleig (no row until that reel is collected).
-- jonmac.ai/reanimateig needs no row: the reel's caption names it (src/trackv2_api.js linksOfPiece).
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at)
  SELECT 'skillsig', id, '2026-11-30T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = '18601739437069118';
INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at)
  SELECT 'styleig', id, '2026-11-30T00:00:00Z' FROM tr_pieces WHERE platform = 'ig' AND external_id = '18291583174289688';

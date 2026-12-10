-- Track attribution rule (t_892bb9d754cd4732, Jon 2026-12-10): a sale counts on the last click tied to a real content
-- piece (video or post id) before it; hub, bio and link-only links only as a fallback. Additive only: no DROP, no DELETE,
-- matched_piece / matched_click and click rows are left as they are. Written by src/trackv2_api.js saveAttribution and matchSale.
-- attributed_piece: the piece the sale counts on (Track's answer, read by MacFrames from D1).
-- attribution_rule: 'last_content_click' | 'last_click_fallback' | 'email_lead' | NULL (no piece).
-- raw_last_click_piece: the piece of the pure last click (audit). attributed_at: when it was computed.
ALTER TABLE tr_sales ADD COLUMN attributed_piece INTEGER;
ALTER TABLE tr_sales ADD COLUMN attribution_rule TEXT;
ALTER TABLE tr_sales ADD COLUMN raw_last_click_piece INTEGER;
ALTER TABLE tr_sales ADD COLUMN attributed_at TEXT;

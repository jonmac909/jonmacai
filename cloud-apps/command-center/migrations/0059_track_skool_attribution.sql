-- Per-buyer Skool attribution (Jon 2026-12-06). Additive only.
-- skool_clicks: the jm_vid cookie of a word-link click (jonmac.ai/<word>*, bio links) and Cloudflare's city, so a Skool
-- join can be matched to its own click (src/trackv2_api.js matchSale). tr_clicks: city on /go/ clicks too.
-- tr_skool_members: Skool's "requestLocation" ("austin (united states)") and the raw join survey (src/trackv2_collect.js parseMembers).
ALTER TABLE skool_clicks ADD COLUMN visitor_id TEXT;
ALTER TABLE skool_clicks ADD COLUMN city TEXT;
ALTER TABLE tr_clicks ADD COLUMN city TEXT;
ALTER TABLE tr_skool_members ADD COLUMN location TEXT;
ALTER TABLE tr_skool_members ADD COLUMN survey_json TEXT;
CREATE INDEX IF NOT EXISTS skool_clicks_vid ON skool_clicks(visitor_id);

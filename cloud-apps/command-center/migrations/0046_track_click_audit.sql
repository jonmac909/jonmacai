-- Track click audit (t_track-click-audit): Track /go clicks keep the visitor's IP and user agent like skool_clicks
-- (migration 0039), and both click tables mark a click from a signed-in dashboard browser (jm_team cookie) with team = 1.
-- Additive only: new nullable columns, no row is changed or deleted. Filtering happens at read time (src/trackfilter.js).
ALTER TABLE tr_clicks ADD COLUMN ip TEXT;
ALTER TABLE tr_clicks ADD COLUMN ua TEXT;
ALTER TABLE tr_clicks ADD COLUMN team INTEGER;
ALTER TABLE skool_clicks ADD COLUMN team INTEGER;

-- Callix (review e4a9d009): form identify and attribution read a visitor's clicks by visitor_id; without this index
-- each lookup scans tt_clicks. Additive only.
CREATE INDEX IF NOT EXISTS tt_clicks_visitor ON tt_clicks(visitor_id, at);

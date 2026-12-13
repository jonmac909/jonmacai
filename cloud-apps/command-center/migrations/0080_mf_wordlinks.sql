-- macframes.io/<word> links (card t_42ccb9cee22e4145, Jon 12-12): the jonmac.ai/<word> words, sent to the macframes.io VSL.
-- Additive only: new columns (NULL / 0 on every old row) and one index; nothing existing is changed.
-- skool_clicks.dest: where the word link sent the click. NULL = jonmac.ai/<word> (Skool, as before), 'macframes' = macframes.io/<word>.
-- skool_clicks.is_test: a QC click (macframes.io/<word>?qc=1), stored with team = 1 so Track never counts it.
ALTER TABLE skool_clicks ADD COLUMN dest TEXT;
ALTER TABLE skool_clicks ADD COLUMN is_test INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS skool_clicks_dest_at ON skool_clicks(dest, at);
-- mf_visits.word: the video word of a macframes.io/?v=<word> page view (the landing of macframes.io/<word>).
ALTER TABLE mf_visits ADD COLUMN word TEXT;
-- mf_lead_touch: the word of the visitor's first page view that had one, and of the last session's entry page.
ALTER TABLE mf_lead_touch ADD COLUMN first_word TEXT;
ALTER TABLE mf_lead_touch ADD COLUMN last_word TEXT;

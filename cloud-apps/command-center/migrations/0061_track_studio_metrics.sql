-- YouTube Studio numbers per video (t_084b33d2b8324c0c), pushed by the MacFrames Studio sync to POST /dash/__internal/track-ingest
-- as { metrics: [...] }. Additive only. Each studio_* value is the video's "since published" number as of tr_daily.date,
-- a snapshot, never summed over days (the per-day views/impressions/ctr/avd columns stay the collectors').
ALTER TABLE tr_daily ADD COLUMN studio_views INTEGER; -- lifetime views in Studio
ALTER TABLE tr_daily ADD COLUMN studio_impressions INTEGER; -- lifetime thumbnail impressions
ALTER TABLE tr_daily ADD COLUMN studio_ctr REAL; -- impressions click-through rate, percent 0-100 (4.7 = 4.7%)
ALTER TABLE tr_daily ADD COLUMN studio_avd REAL; -- average view duration, seconds
ALTER TABLE tr_daily ADD COLUMN studio_avp REAL; -- average percentage viewed, percent 0-100
ALTER TABLE tr_pieces ADD COLUMN duration_sec INTEGER; -- video length in seconds

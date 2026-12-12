-- macframes.io time on site (card t_bc7c6db6f5f24f36, src/mftrack.js mfEventApi n='time').
-- One row per page view: the visible (engaged) time the page beacon reports, a running total that only goes up,
-- capped at 60 minutes. Time on site of a visit = the sum over its session's rows. Additive only: no existing table changes.
CREATE TABLE IF NOT EXISTS mf_time (
  pv_id TEXT PRIMARY KEY,                -- random page-view id made by the page (32 hex)
  visitor_id TEXT NOT NULL,              -- mf_vid cookie
  session_id TEXT,                       -- mf_sid cookie (the visit)
  path TEXT,
  started_at TEXT NOT NULL,              -- UTC ISO, first beat stored
  updated_at TEXT NOT NULL,              -- UTC ISO, last beat stored
  active_ms INTEGER NOT NULL DEFAULT 0,  -- visible time so far, ms
  beats INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX IF NOT EXISTS idx_mf_time_session ON mf_time (session_id);
CREATE INDEX IF NOT EXISTS idx_mf_time_started ON mf_time (started_at);
CREATE INDEX IF NOT EXISTS idx_mf_time_visitor ON mf_time (visitor_id, started_at);

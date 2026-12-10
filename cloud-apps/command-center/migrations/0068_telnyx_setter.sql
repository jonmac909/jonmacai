-- Telnyx AI setter (card t_fe7bb2f41eb147f7, src/telnyx_setter.js). Additive only: new columns on b2b_leads, two new tables.
-- Call/SMS consent from /apply (unchecked by default), opt-out from an inbound STOP, the lead's time zone, and the
-- last AI call result (Telnyx insights + call events).
ALTER TABLE b2b_leads ADD COLUMN sms_consent_at TEXT;
ALTER TABLE b2b_leads ADD COLUMN sms_consent_version TEXT;
ALTER TABLE b2b_leads ADD COLUMN sms_opt_out_at TEXT;
ALTER TABLE b2b_leads ADD COLUMN tz TEXT;
ALTER TABLE b2b_leads ADD COLUMN call_summary TEXT;
ALTER TABLE b2b_leads ADD COLUMN call_outcome TEXT;
ALTER TABLE b2b_leads ADD COLUMN call_duration_s INTEGER;
ALTER TABLE b2b_leads ADD COLUMN call_recording_url TEXT;
ALTER TABLE b2b_leads ADD COLUMN call_insight_at TEXT;
ALTER TABLE b2b_leads ADD COLUMN call_conversation_id TEXT;
-- Bumped by every setter cancel; a booking flow or retry that sees it change stops and cancels what it just scheduled.
ALTER TABLE b2b_leads ADD COLUMN setter_cancel_seq INTEGER NOT NULL DEFAULT 0;

-- Every setter step for a booking: confirmation SMS/email, AI confirmation call attempts (max 3), show-up SMS.
-- telnyx_event_id = the Telnyx scheduled event, cancelled on cancel/reschedule/STOP.
CREATE TABLE IF NOT EXISTS b2b_setter_jobs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT NOT NULL,
  booking_uid TEXT,
  kind TEXT NOT NULL,
  attempt INTEGER NOT NULL DEFAULT 1,
  channel TEXT NOT NULL,
  due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  telnyx_event_id TEXT,
  cancel_seq INTEGER NOT NULL DEFAULT 0,
  telnyx_assistant_id TEXT,
  outcome TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS b2b_setter_jobs_lead ON b2b_setter_jobs (lead_id, status);

-- Small audit trail: dashboard test calls (rate limit), tool calls, refusals.
CREATE TABLE IF NOT EXISTS b2b_setter_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  at TEXT NOT NULL,
  lead_id TEXT,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS b2b_setter_log_kind ON b2b_setter_log (kind, at);

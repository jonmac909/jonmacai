-- Two-way conversational SMS for the MacFrames AI setter (sms-flow-1210, src/sms_flow.js). Additive only: two new tables
-- and one new column; nothing existing is changed.
-- Every bubble in and out, per lead. idem_key is unique: a bubble is inserted once and sent only after a compare-and-set
-- claim (queued -> sending), so webhook retries, the cron and the inline runner can never send it twice.
-- mode: 'live' (Telnyx send) or 'dry_run' (recorded only, never sent). status: queued, sending, sent, failed, dry_run,
-- cancelled, skipped (out); received (in).
CREATE TABLE IF NOT EXISTS b2b_sms_thread (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT,
  direction TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL,
  mode TEXT,
  idem_key TEXT UNIQUE,
  send_at TEXT,
  sent_at TEXT,
  telnyx_message_id TEXT,
  event_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_b2b_sms_thread_lead ON b2b_sms_thread (lead_id, id);
CREATE INDEX IF NOT EXISTS idx_b2b_sms_thread_due ON b2b_sms_thread (status, send_at);

-- Conversation state per lead: new | burst | await_pick | await_ack | closed, automated reply turns (max 3), the bookings
-- seen, the duplicate-booking flag for Jon (never cancelled automatically) and the needs_jon flag with the message.
CREATE TABLE IF NOT EXISTS b2b_sms_conv (
  lead_id TEXT PRIMARY KEY,
  state TEXT NOT NULL DEFAULT 'new',
  turns INTEGER NOT NULL DEFAULT 0,
  tz TEXT,
  bookings_json TEXT,
  chosen_uid TEXT,
  dup_flag_json TEXT,
  needs_jon_at TEXT,
  needs_jon_why TEXT,
  needs_jon_text TEXT,
  updated_at TEXT
);

-- STOP turns off AI calls too; START/UNSTOP turns SMS back on but leaves calls off.
ALTER TABLE b2b_leads ADD COLUMN voice_opt_out_at TEXT;

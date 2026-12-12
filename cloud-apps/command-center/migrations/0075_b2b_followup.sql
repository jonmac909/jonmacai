-- Booking follow-up funnel (Jon 2026-12-12): Email 1 (on booking), Email 2 (day of the call), the post-booking SMS
-- (1, 2a, 2b, 3, 4, day-before, moved) and the email reply inbox (src/b2b_followup.js). Additive only: three new tables
-- and three new b2b_leads columns; nothing existing is changed.

-- One row per Cal.com booking uid. chain_uid = the first booking of a reschedule chain (Email 1 and SMS 1/2a/2b are sent
-- once per chain). status: booked | rescheduled (replaced by a newer uid) | cancelled. A cancelled or rescheduled uid is a
-- tombstone: a late or retried CREATED/RESCHEDULED for it never queues anything again.
CREATE TABLE IF NOT EXISTS b2b_bookings (
  uid TEXT PRIMARY KEY,
  chain_uid TEXT NOT NULL,
  lead_id TEXT,
  status TEXT NOT NULL,
  start_at TEXT,
  end_at TEXT,
  minutes INTEGER,
  tz TEXT,
  attendee_email TEXT,
  attendee_name TEXT,
  host_name TEXT,
  meet_url TEXT,
  token TEXT NOT NULL,
  booked_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  confirmed_at TEXT,
  confirmed_via TEXT,
  email_opt_out_at TEXT,
  sms_answer_at TEXT,
  quiet INTEGER NOT NULL DEFAULT 0,
  is_test INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_b2b_bookings_chain ON b2b_bookings (chain_uid);
CREATE INDEX IF NOT EXISTS idx_b2b_bookings_lead ON b2b_bookings (lead_id, status);
CREATE INDEX IF NOT EXISTS idx_b2b_bookings_email ON b2b_bookings (attendee_email);
CREATE INDEX IF NOT EXISTS idx_b2b_bookings_token ON b2b_bookings (token);

-- Every follow-up message. idem_key is unique; a send happens only after a compare-and-set claim (queued -> sending).
-- status: queued | sending | sent | delivered | failed | cancelled | skipped | unknown (a send that may or may not have
-- left; never re-sent automatically for SMS). attempts counts tries; a failed email is retried (same Resend idempotency key).
CREATE TABLE IF NOT EXISTS b2b_followup (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chain_uid TEXT NOT NULL,
  booking_uid TEXT NOT NULL,
  lead_id TEXT,
  kind TEXT NOT NULL,
  channel TEXT NOT NULL,
  due_at TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  idem_key TEXT NOT NULL UNIQUE,
  to_addr TEXT,
  subject TEXT,
  body TEXT,
  html TEXT,
  provider_id TEXT,
  delivery TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT,
  sent_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_b2b_followup_due ON b2b_followup (status, due_at);
CREATE INDEX IF NOT EXISTS idx_b2b_followup_chain ON b2b_followup (chain_uid, status);
CREATE INDEX IF NOT EXISTS idx_b2b_followup_lead ON b2b_followup (lead_id, id);
CREATE INDEX IF NOT EXISTS idx_b2b_followup_provider ON b2b_followup (provider_id);

-- Replies to jon@macframes.io (Cloudflare Email Routing -> this Worker): forwarded to Jon, a "yes" confirms the lead.
CREATE TABLE IF NOT EXISTS b2b_inbound_email (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  message_id TEXT NOT NULL UNIQUE,
  received_at TEXT NOT NULL,
  from_addr TEXT,
  subject TEXT,
  lead_id TEXT,
  booking_uid TEXT,
  intent TEXT,
  forward_id TEXT,
  status TEXT,
  error TEXT
);

ALTER TABLE b2b_leads ADD COLUMN confirmed_at TEXT;
ALTER TABLE b2b_leads ADD COLUMN confirmed_via TEXT;
ALTER TABLE b2b_leads ADD COLUMN email_opt_out_at TEXT;

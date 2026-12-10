-- MacFrames B2B funnel (card t_0c46d691255e42dd, Jon approved 2026-12-10): /apply, /apply/booked, /demo/<slug>,
-- POST /api/b2b/demos, booking + Stripe webhooks and the CRM view at /dash/b2b (src/b2b.js).
-- Additive only: new b2b_* tables and indexes, IF NOT EXISTS. No ALTER, no DROP, no DELETE; no existing table is touched.

-- One row per prospect (applied on /apply, published by the demo API, or paid through Stripe).
-- stage: 'New Lead' | 'Demo Sent' | 'Demo Viewed' | 'Applied' | 'Call Booked' | 'Showed' | 'Closed Won' | 'Closed Lost'.
-- tier (from the /apply revenue gate): 'downsell' (under $15k/mo) | 'waitlist' ($15k-$30k) | 'qualified' ($30k+) | NULL.
-- Attribution (utm_*, ref, v, click_id, visitor_id) is first touch: a later submit never overwrites a value already set.
CREATE TABLE IF NOT EXISTS b2b_leads (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'New Lead',
  stage_at TEXT,
  name TEXT,
  email TEXT,
  company TEXT,
  website TEXT,
  social_url TEXT,
  revenue_band TEXT,
  tier TEXT,
  video_spend TEXT,
  bottleneck TEXT,
  readiness TEXT,
  phone TEXT,
  source TEXT,
  utm_source TEXT,
  utm_medium TEXT,
  utm_campaign TEXT,
  utm_content TEXT,
  utm_term TEXT,
  ref TEXT,
  v TEXT,
  click_id TEXT,
  visitor_id TEXT,
  landing TEXT,
  referrer TEXT,
  ip_hash TEXT,
  edit_key TEXT,
  booked_at TEXT,
  call_at TEXT,
  showed_at TEXT,
  won_at TEXT,
  notes TEXT,
  is_test INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS b2b_leads_email ON b2b_leads (email);
CREATE INDEX IF NOT EXISTS b2b_leads_stage ON b2b_leads (stage);
CREATE INDEX IF NOT EXISTS b2b_leads_ip ON b2b_leads (ip_hash, created_at);

-- One personalised demo page per slug (jonmac.ai/demo/<slug>), written by POST /api/b2b/demos.
CREATE TABLE IF NOT EXISTS b2b_demo_pages (
  slug TEXT PRIMARY KEY,
  lead_id TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  first_name TEXT,
  company TEXT,
  built_minutes INTEGER,
  outlier_json TEXT,
  thumbs_json TEXT,
  hook TEXT,
  bullets_json TEXT,
  note TEXT,
  views INTEGER NOT NULL DEFAULT 0,
  first_viewed_at TEXT,
  last_viewed_at TEXT,
  last_alert_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS b2b_demo_pages_lead ON b2b_demo_pages (lead_id);

-- One row per human open of a demo page (bots, prefetches and team visits are skipped).
CREATE TABLE IF NOT EXISTS b2b_demo_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL,
  lead_id TEXT,
  at TEXT NOT NULL,
  country TEXT,
  ua TEXT,
  referrer TEXT,
  visitor_id TEXT
);
CREATE INDEX IF NOT EXISTS b2b_demo_views_slug ON b2b_demo_views (slug, at);

-- Deals: Stripe checkout.session.completed writes a won deal (idempotent on the Checkout Session id).
CREATE TABLE IF NOT EXISTS b2b_deals (
  id TEXT PRIMARY KEY,
  lead_id TEXT,
  status TEXT NOT NULL DEFAULT 'won',
  amount_cents INTEGER,
  currency TEXT,
  stripe_session_id TEXT UNIQUE,
  email TEXT,
  source TEXT,
  ref TEXT,
  v TEXT,
  created_at TEXT NOT NULL,
  closed_at TEXT,
  is_test INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS b2b_deals_lead ON b2b_deals (lead_id);

-- Booking reminders (T+0 email, T-24h email, T-2h SMS). Written queued; sent only when b2b_config SEND_ENABLED = '1'
-- and the send keys exist (src/b2b.js sendDueReminders).
CREATE TABLE IF NOT EXISTS b2b_reminders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT,
  booking_uid TEXT NOT NULL,
  kind TEXT NOT NULL,
  channel TEXT NOT NULL,
  due_at TEXT NOT NULL,
  call_at TEXT,
  to_addr TEXT,
  subject TEXT,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  created_at TEXT NOT NULL,
  sent_at TEXT,
  error TEXT,
  is_test INTEGER NOT NULL DEFAULT 0,
  UNIQUE (booking_uid, kind)
);
CREATE INDEX IF NOT EXISTS b2b_reminders_due ON b2b_reminders (status, due_at);

-- Day-0 onboarding record per won deal.
CREATE TABLE IF NOT EXISTS b2b_onboarding (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lead_id TEXT,
  deal_id TEXT NOT NULL,
  day TEXT NOT NULL DEFAULT 'Day-0',
  status TEXT NOT NULL DEFAULT 'queued',
  items_json TEXT,
  created_at TEXT NOT NULL,
  is_test INTEGER NOT NULL DEFAULT 0,
  UNIQUE (deal_id, day)
);

-- Non-secret settings, edited in the CRM Settings panel: VSL_URL, PRECALL_VIDEO_URL, BOOKING_URL, STRIPE_PAYMENT_LINKS,
-- SKOOL_URL, SEND_ENABLED, RESEND_FROM, TWILIO_FROM, EXAMPLE_URLS. A missing key uses the code default.
CREATE TABLE IF NOT EXISTS b2b_config (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT NOT NULL
);

-- Every signed webhook accepted (Cal.com, Calendly, Stripe); the UNIQUE key makes a retried event a no-op.
CREATE TABLE IF NOT EXISTS b2b_webhook_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT,
  received_at TEXT NOT NULL,
  lead_id TEXT,
  status TEXT,
  summary TEXT,
  UNIQUE (provider, event_id)
);

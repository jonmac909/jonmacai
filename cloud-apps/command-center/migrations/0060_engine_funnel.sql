-- Webinar funnel /engine (card t_51596096fe1444e6, src/engine.js). Additive only: new tables and indexes, nothing existing changes.
-- engine_registrations: one row per email (POST /engine). engine_applications: one row per application (POST /engine/apply).
-- Read by D:\AgentTeam\tools\engine_apps.py. test = 1 marks a test row (hidden test=1 or an @example.com email).
CREATE TABLE IF NOT EXISTS engine_registrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  first_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  whatsapp TEXT,
  v TEXT,
  ip TEXT,
  ua TEXT,
  test INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_engine_registrations_ip_last ON engine_registrations (ip, last_at);
CREATE INDEX IF NOT EXISTS idx_engine_registrations_created ON engine_registrations (created_at);

CREATE TABLE IF NOT EXISTS engine_applications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  business TEXT NOT NULL,
  website TEXT,
  revenue TEXT NOT NULL,
  content_links TEXT,
  want TEXT NOT NULL,
  why_now TEXT NOT NULL,
  ip TEXT,
  ua TEXT,
  test INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_engine_applications_ip_created ON engine_applications (ip, created_at);
CREATE INDEX IF NOT EXISTS idx_engine_applications_created ON engine_applications (created_at);

-- Callix / traffic P0 (card t_a2a30b7660d24d8f, TDD section 9.2.1 base tables + tt_workspaces): settings, members, sites, workspaces.
-- Additive only: new tt_ tables and seed rows in them. DDL copied from TDD section 9 as written.
CREATE TABLE tt_settings (
  ws TEXT NOT NULL DEFAULT 'jonmac',
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (ws, key)
);

-- roles (section 1.4, F22)
CREATE TABLE tt_members (
  ws TEXT NOT NULL DEFAULT 'jonmac',
  -- user id, or bot name
  id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('human',
    'bot')),
  name TEXT NOT NULL,
  -- Account settings (F72); name = first + last
  first_name TEXT, last_name TEXT,
  -- profile photo in R2 (F72)
  image_key TEXT,
  email TEXT,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role
    IN ('owner', 'admin', 'member')),
  created_at INTEGER NOT NULL,
  disabled_at INTEGER,
  PRIMARY KEY (ws, id)
);

-- pixel install and status (section 2, F1-F5)
CREATE TABLE tt_sites (
  id TEXT PRIMARY KEY,
  ws TEXT NOT NULL DEFAULT 'jonmac',
  name TEXT NOT NULL,
  -- data-tt-id, 32 chars a-z0-9
  site_key TEXT NOT NULL UNIQUE,
  -- hosts the tag may run on
  domains TEXT NOT NULL CHECK
    (json_valid(domains)),
  -- registrable domain = cookie scope (section 6)
  reg_domain TEXT NOT NULL,
  host_mode TEXT NOT NULL DEFAULT 'default' CHECK
    (host_mode IN ('default', 'path',
    'subdomain')),
  -- viralview.io (path mode) or m.macframes.io
  -- (subdomain mode)
  tracking_host TEXT,
  -- "last session 10s ago" (F5)
  last_session_at INTEGER,
  last_hit_at INTEGER,
  created_at INTEGER NOT NULL
);

-- workspace switcher and view-as (F78, F79)
CREATE TABLE tt_workspaces (
  -- 'jonmac' by default; every other table's ws
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

-- Seeds (INSERT OR IGNORE: later parts may add keys of their own the same way).
INSERT OR IGNORE INTO tt_workspaces (id, name, created_at) VALUES ('jonmac', 'Jon Mac', CAST(strftime('%s','now') AS INTEGER) * 1000);
INSERT OR IGNORE INTO tt_members (ws, id, kind, name, first_name, last_name, role, created_at)
  VALUES ('jonmac', 'jon', 'human', 'Jon Mac', 'Jon', 'Mac', 'owner', CAST(strftime('%s','now') AS INTEGER) * 1000);
-- Safe defaults (TST-13): every switch that sends data out, runs jobs or opens access starts off; turning one on is Jon's click.
INSERT OR IGNORE INTO tt_settings (ws, key, value, updated_at) VALUES
  ('jonmac', 'timezone', 'America/Vancouver', 0),
  ('jonmac', 'default_model', 'last_click', 0),
  ('jonmac', 'rules_version', '1', 0),
  ('jonmac', 'session_idle_min', '30', 0),
  ('jonmac', 'time_decay_half_life_days', '7', 0),
  ('jonmac', 'fallback_url', 'https://jonmac.ai/', 0),
  ('jonmac', 'retention_enabled', '0', 0),
  ('jonmac', 'jobs_enabled', '0', 0),
  ('jonmac', 'capi_send_enabled', '0', 0),
  ('jonmac', 'meta_test_mode', '1', 0),
  ('jonmac', 'share_links_public', '0', 0),
  ('jonmac', 'custom_domain_verified', '0', 0),
  ('jonmac', 'webhooks_registered', '0', 0),
  ('jonmac', 'affiliate_subtitle', '', 0),
  ('jonmac', 'affiliate_url', '', 0),
  ('jonmac', 'docs_url', '/traffic/docs', 0);

-- Callix traffic tracker, part attr: identity (TDD v3 section 6, 9.2). People, normalised identities, merge log.
-- Additive only: new tt_ tables, DDL copied from the TDD. Writers: src/traffic/identity.js.

CREATE TABLE IF NOT EXISTS tt_people (
  id TEXT PRIMARY KEY,
  ws TEXT NOT NULL DEFAULT 'jonmac',
  -- arrival time, "Callix Leads" (F48)
  first_seen_at INTEGER NOT NULL,
  -- first identify or source-reported lead (F48
  -- "Leads")
  lead_at INTEGER,
  created_via TEXT NOT NULL CHECK (created_via IN
    ('pixel', 'form', 'import', 'crm_sync',
    'call_attendee', 'dial', 'payment')),
  name TEXT, first_name TEXT, last_name TEXT,
  -- display copies; matching uses tt_identities
  email TEXT, phone TEXT, ig TEXT, company TEXT,
  -- stage badge and Pipeline stage (F69)
  stage TEXT,
  -- "Set by a matched event" | "Set by call
  -- analysis" (section 8)
  stage_set_by TEXT,
  first_purchase_at INTEGER,
  -- team email match (section 10)
  team INTEGER NOT NULL DEFAULT 0,
  is_test INTEGER NOT NULL DEFAULT 0,
  -- GPC seen on any session: never sent to ad
  -- platforms (section 11, Our addition)
  ad_share_optout INTEGER NOT NULL DEFAULT 0,
  -- set on the losing row of a merge; never
  -- deleted (section 6)
  merged_into TEXT,
  -- b2b | b2c (F92); set by call_analysis or
  -- closer; a closer grade is never overwritten
  buyer_type TEXT CHECK (buyer_type IS NULL OR
    buyer_type IN ('b2b', 'b2c')),
  buyer_type_by TEXT,
  buyer_type_at INTEGER,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tt_people_seen ON tt_people(ws,
  first_seen_at);
CREATE INDEX IF NOT EXISTS tt_people_lead ON tt_people(ws,
  lead_at);
CREATE INDEX IF NOT EXISTS tt_people_merged ON
  tt_people(merged_into);

-- normalised keys that resolve to a person
-- (section 6)
CREATE TABLE IF NOT EXISTS tt_identities (
  ws TEXT NOT NULL DEFAULT 'jonmac',
  -- email | phone | ig | skool_member | vv_user |
  -- commas_customer | hgp_customer | ...
  kind TEXT NOT NULL,
  -- email lower+trim, phone E.164, ig lower
  -- without @
  value TEXT NOT NULL,
  person_id TEXT NOT NULL,
  -- form | cal | skool | zapier | commas | vv |
  -- hgp | macframes | import
  source TEXT NOT NULL,
  first_seen_at INTEGER NOT NULL,
  PRIMARY KEY (ws, kind, value)
);
CREATE INDEX IF NOT EXISTS tt_identities_person ON
  tt_identities(person_id);

-- audit of merges, older person wins (section 6)
CREATE TABLE IF NOT EXISTS tt_person_merges (
  id TEXT PRIMARY KEY,
  ws TEXT NOT NULL DEFAULT 'jonmac',
  winner_id TEXT NOT NULL,
  loser_id TEXT NOT NULL,
  matched_kind TEXT NOT NULL,
  matched_value TEXT NOT NULL,
  repointed_rows INTEGER,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS tt_person_merges_loser ON
  tt_person_merges(loser_id);

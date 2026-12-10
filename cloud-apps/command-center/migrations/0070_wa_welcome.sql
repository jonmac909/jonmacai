-- WhatsApp welcome for new Skool members (card t_b9b675e27feb49b6, src/whatsapp.js). Create only: nothing is deleted or rewritten.
-- One row per normalized number (E.164, unique). A number that needs a look has number NULL and is kept once per email + raw answer.
-- status: pending | sending | sent | failed | needs_look | opted_out | existing (from before; listed only, never sent to).
CREATE TABLE IF NOT EXISTS wa_contacts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number TEXT UNIQUE,
  raw TEXT,
  name TEXT,
  email TEXT,
  country TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  wamid TEXT,
  delivery TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS wa_contacts_look ON wa_contacts (email, raw) WHERE number IS NULL;
CREATE INDEX IF NOT EXISTS wa_contacts_wamid ON wa_contacts (wamid);
CREATE INDEX IF NOT EXISTS wa_contacts_email ON wa_contacts (email);
-- Backfill: WhatsApp-looking answers already stored become 'existing' (listed only). Links (which-video answers) are skipped.
INSERT OR IGNORE INTO wa_contacts (raw, email, status, created_at, updated_at)
  SELECT answer, email, 'existing', at, at FROM skool_answers
  WHERE answer GLOB '*[0-9][0-9][0-9][0-9][0-9][0-9][0-9]*' AND answer NOT LIKE '%http%' AND answer NOT LIKE '%youtu%' AND answer NOT LIKE '%.%/%';

-- Callix part pay (TDD v3 9.2 tt_payments, 14.3 ING-PAY-COMMAS / ING-PAY-SKOOL / ING-PAY-MANUAL). Additive only.
-- Money rows behind revenue, cash and refunds (F48, F68, F77). Money is INTEGER cents plus the source's currency;
-- totals are per currency, never summed across currencies (9.0, TST-17).
-- A refund or chargeback is its own row: negative gross/cash/net, refund_of = the payment it reverses. A purchase row
-- keeps its own net; net revenue of an order = p.net_cents + SUM(refund rows' net_cents) (PQ-6 SQL).
CREATE TABLE IF NOT EXISTS tt_payments (
  id TEXT PRIMARY KEY,
  ws TEXT NOT NULL DEFAULT 'jonmac',
  -- matching tt_events row
  event_id TEXT,
  person_id TEXT,
  -- commas | skool | hgp | vv | manual | ...
  source TEXT NOT NULL,
  external_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('purchase',
    'renewal', 'upsell', 'rebill', 'refund',
    'chargeback')),
  at INTEGER NOT NULL,
  day_local TEXT NOT NULL,
  -- Product column (F68)
  product TEXT,
  gross_cents INTEGER NOT NULL DEFAULT 0,
  -- cash collected
  cash_cents INTEGER NOT NULL DEFAULT 0,
  refund_cents INTEGER NOT NULL DEFAULT 0,
  -- after refunds: "Total Revenue" (F48)
  net_cents INTEGER NOT NULL DEFAULT 0,
  -- refund and chargeback rows (negative
  -- gross_cents): id of the payment they reverse
  -- (section 14.3)
  refund_of TEXT,
  -- test purchase; clean reads use is_test = 0
  -- (section 10)
  is_test INTEGER NOT NULL DEFAULT 0,
  currency TEXT,
  -- Payment Method column (F68)
  method TEXT,
  -- manual payments count in Total Revenue (F48)
  is_manual INTEGER NOT NULL DEFAULT 0,
  -- renewals use the first purchase's credits
  -- (section 7)
  first_purchase_id TEXT,
  -- macframes | viralview | hgp | clone |
  -- untagged, from tt_settings key
  -- commas_business_map (section 14.3)
  business TEXT,
  UNIQUE (ws, source, external_id)
);
CREATE INDEX IF NOT EXISTS tt_payments_person ON
  tt_payments(person_id, at);
CREATE INDEX IF NOT EXISTS tt_payments_day ON tt_payments(ws,
  day_local);

-- Part pay additions (not in TDD 9.2, additive): the buyer's email as the source gave it (lower case), so the identity
-- part (attr) can resolve person_id later; the source's product id, the key commas_business_map is matched on.
ALTER TABLE tt_payments ADD COLUMN email TEXT;
ALTER TABLE tt_payments ADD COLUMN product_id TEXT;
CREATE INDEX IF NOT EXISTS tt_payments_refund_of ON tt_payments(refund_of);
CREATE INDEX IF NOT EXISTS tt_payments_business ON tt_payments(ws, business, day_local);

-- Settings: product -> business map (filled by the team from the Commas product list; keys are Commas product ids or
-- exact product names), and the jobs, all OFF (switching on is Jon's click, JC-06).
INSERT OR IGNORE INTO tt_settings (ws, key, value, updated_at) VALUES
  ('jonmac', 'commas_business_map', '{}', 0),
  ('jonmac', 'job.ING-PAY-COMMAS', '0', 0),
  ('jonmac', 'job.ING-PAY-COMMAS-RECONCILE', '0', 0),
  ('jonmac', 'job.ING-PAY-SKOOL', '0', 0);

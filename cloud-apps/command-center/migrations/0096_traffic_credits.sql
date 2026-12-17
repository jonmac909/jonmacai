-- Callix traffic tracker, part attr: attribution credits (TDD v3 sections 7.2, 7.5, 9.2).
-- Additive only: new tt_ tables, DDL copied from the TDD. Writer: ATTR-RECALC (src/traffic/attribution.js).
-- tt_order_credits is insert-only: frozen at the first payment of an order (7.2, fault 2).


-- precomputed attribution, window "none" (section
-- 7, F52, F53)
CREATE TABLE IF NOT EXISTS tt_credits (
  ws TEXT NOT NULL DEFAULT 'jonmac',
  -- tt_events.id of the conversion
  conversion_id TEXT NOT NULL,
  -- lead | call_booked | purchase | cash
  conversion_kind TEXT NOT NULL,
  model TEXT NOT NULL CHECK (model IN
    ('last_click', 'first_click', 'linear',
    'time_decay', 'u_shaped')),
  -- 'none' = "No tracked clicks"; a click with
  -- no session: clk:<tt_clicks.id>
  touch_session_id TEXT NOT NULL,
  person_id TEXT,
  touch_at INTEGER,
  -- "Revenue by click date" buckets
  touch_day_local TEXT,
  conv_at INTEGER NOT NULL,
  conv_day_local TEXT NOT NULL,
  -- sums to 1 per conversion and model
  weight REAL NOT NULL,
  -- label cache: ATTR-RECALC refreshes it after
  -- every RULES-APPLY
  -- (section 14.9); source = 'No tracked clicks'
  -- when touch_session_id = 'none'
  platform TEXT, channel TEXT, source TEXT,
  -- from tt_session_class, tt_sessions and
  -- tt_ad_entities at recalc time
  campaign_id TEXT, adset_id TEXT, ad_id TEXT,
    creative_key TEXT,
  -- conversion value x weight: purchase =
  -- net_cents, cash = cash_cents, lead and
  -- call_booked = 0 (section 7.5)
  value_cents INTEGER,
  -- high: the buyer visitor id, cx or click id, or
  -- a visitor tied by email or handle; medium:
  -- evidence only (PRD N4)
  confidence TEXT CHECK (confidence IN ('high',
    'medium')),
  computed_at INTEGER NOT NULL,
  PRIMARY KEY (ws, conversion_id, model,
    touch_session_id)
);
CREATE INDEX IF NOT EXISTS tt_credits_conv_day ON tt_credits(ws,
  model, conv_day_local);
CREATE INDEX IF NOT EXISTS tt_credits_touch_day ON
  tt_credits(ws, model, touch_day_local);
CREATE INDEX IF NOT EXISTS tt_credits_touch ON
  tt_credits(touch_session_id);

-- frozen order credits (section 7.2): written
-- once at the first payment of an order, never
-- rewritten by ATTR-RECALC
CREATE TABLE IF NOT EXISTS tt_order_credits (
  ws TEXT NOT NULL DEFAULT 'jonmac',
  -- COALESCE(first_purchase_id, id) of tt_payments
  order_id TEXT NOT NULL,
  model TEXT NOT NULL,
  touch_session_id TEXT NOT NULL,
  weight REAL NOT NULL,
  frozen_at INTEGER NOT NULL,
  PRIMARY KEY (ws, order_id, model,
    touch_session_id)
);

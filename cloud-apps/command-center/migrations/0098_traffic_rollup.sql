-- Callix / traffic part "view" (P1a): ROLLUP and JOURNEYS outputs (TDD 9.2 DDL, section 14.9). Additive only.
-- Our addition: tt_rollup_daily.currency (part of dims_hash) so money totals stay per currency (TDD 9.0, TST-17).

CREATE TABLE IF NOT EXISTS tt_rollup_daily (
  ws TEXT NOT NULL,
  day_local TEXT NOT NULL,
  -- last_click | first_click | linear | time_decay | u_shaped
  model TEXT NOT NULL,
  -- hash of the dimension values below (currency included)
  dims_hash TEXT NOT NULL,
  platform TEXT, channel TEXT,
  -- 'No tracked clicks' (platform NULL) for payments with no touch
  source TEXT,
  campaign_id TEXT, adset_id TEXT, ad_id TEXT, creative_key TEXT,
  currency TEXT,
  visits INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0, uniques INTEGER NOT NULL DEFAULT 0,
  -- people_new = "Callix Leads" (F48)
  leads INTEGER NOT NULL DEFAULT 0, people_new INTEGER NOT NULL DEFAULT 0,
  calls_booked INTEGER NOT NULL DEFAULT 0, shows INTEGER NOT NULL DEFAULT 0, sales REAL NOT NULL DEFAULT 0,
  revenue_cents INTEGER NOT NULL DEFAULT 0, refunds_cents INTEGER NOT NULL DEFAULT 0, cash_cents INTEGER NOT NULL DEFAULT 0,
  -- spend per model: ROLLUP copies the same spend into every model's rows
  spend_cents INTEGER NOT NULL DEFAULT 0,
  mrr_cents INTEGER NOT NULL DEFAULT 0,
  -- JSON: count per conversion or tag key
  custom_counts TEXT,
  computed_at INTEGER NOT NULL,
  PRIMARY KEY (ws, day_local, model, dims_hash)
);
CREATE INDEX IF NOT EXISTS tt_rollup_model_day ON tt_rollup_daily (ws, model, day_local);

-- one row per buyer (PQ-12)
CREATE TABLE IF NOT EXISTS tt_journeys (
  ws TEXT NOT NULL,
  person_id TEXT NOT NULL,
  -- touch path; NULL shows "No tracked clicks"
  path_label TEXT,
  -- JSON list of steps, each with its `at` (PQ-12 regrouping)
  path TEXT,
  clicks INTEGER NOT NULL DEFAULT 0,
  days_to_buy REAL,
  first_touch_at INTEGER, first_purchase_at INTEGER,
  computed_at INTEGER NOT NULL,
  PRIMARY KEY (ws, person_id)
);

-- Jobs registered OFF (switching on is Jon's click, JC-06).
INSERT OR IGNORE INTO tt_settings (ws, key, value, updated_at) VALUES
  ('jonmac', 'job.TT-ROLLUP', '0', 0),
  ('jonmac', 'job.TT-JOURNEYS', '0', 0),
  ('jonmac', 'traced_target_pct', '90', 0);

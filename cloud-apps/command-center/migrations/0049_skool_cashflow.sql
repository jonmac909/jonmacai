-- Skool's own Cashflow chart, one row a month (t_4e68c68a24c444f7). Additive only: a new table, nothing existing changes.
-- Filled daily by the skool_cashflow collector (src/trackv2_collect.js) from Skool's API; amounts in cents, as Skool shows them
-- (affiliates, fees, refunds and disputes are negative). Read by the Track "Skool cash" card (src/skoolcash.js skoolCashflowFor).
CREATE TABLE IF NOT EXISTS tr_skool_cashflow (
  ym TEXT PRIMARY KEY,           -- 'YYYY-MM'
  one_time INTEGER NOT NULL DEFAULT 0,
  year INTEGER NOT NULL DEFAULT 0,
  month INTEGER NOT NULL DEFAULT 0,
  affiliates INTEGER NOT NULL DEFAULT 0,
  fees INTEGER NOT NULL DEFAULT 0,
  refunds INTEGER NOT NULL DEFAULT 0,
  disputes INTEGER NOT NULL DEFAULT 0,
  net INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

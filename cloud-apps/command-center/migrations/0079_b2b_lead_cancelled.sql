-- A cancelled Cal.com booking (Jon 2026-12-12): the lead leaves Call Booked / Confirmed for the stage 'Cancelled'
-- (src/b2b.js CANCELLED_STAGE) and this column holds when the lead's current booking was cancelled (the last cancel).
-- Additive only: one new nullable column; no existing column or row changes, no backfill.
ALTER TABLE b2b_leads ADD COLUMN cancelled_at TEXT;

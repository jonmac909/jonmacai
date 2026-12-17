-- Callix / traffic job framework (TDD section 14.0): a 10-minute lease and a failure streak on the existing tr_collectors rows.
-- Additive only: two new nullable columns. tr_collectors.status keeps its CHECK (live, blocked): a failed traffic job is
-- written as 'blocked' with last_error set and reason 'error', so today's collector health view flags it.
ALTER TABLE tr_collectors ADD COLUMN lease_until TEXT; -- UTC ISO; a run holds the row until then
ALTER TABLE tr_collectors ADD COLUMN fail_streak INTEGER; -- failures in a row (3 = Issue card for Olivia)

-- Emily's post-call capture (Neon "Ask My Alpha" spec, 2026-12-10): 5 fields from the call, shown on /dash/b2b.
-- Add-only: no existing row or column is changed.
ALTER TABLE b2b_leads ADD COLUMN call_goal TEXT;
ALTER TABLE b2b_leads ADD COLUMN call_channels TEXT;
ALTER TABLE b2b_leads ADD COLUMN call_decision TEXT;
ALTER TABLE b2b_leads ADD COLUMN call_heard TEXT;
ALTER TABLE b2b_leads ADD COLUMN call_questions TEXT;

-- Post-booking confirmation flow (Jon 2026-12-13): the Cal.com event type of each booking, so the lead emails say
-- "MacFrames Demo" / "demo" for bookings on the MacFrames Demo event (8270130) and keep "MacFrames Strategy Call" for the
-- 30 min event (8246369). NULL = booked before this column (treated as the 30 min event's wording). Additive only.
ALTER TABLE b2b_bookings ADD COLUMN event_type_id TEXT;

-- Emily's demo call notes (business type, why they booked, invite, prep) per call job, shown on /dash/b2b.
ALTER TABLE b2b_setter_jobs ADD COLUMN notes TEXT;

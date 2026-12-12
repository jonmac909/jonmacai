-- macframes.io one-question-at-a-time application popup (card 4164a222) and the /go ad page (card 6176a161).
-- Additive only: new nullable columns, no change to any existing column or row. Apply before deploying the Worker.
--
-- b2b_leads: every popup answer, stored as the label the applicant saw (CRM, Emily the setter, the confirmation email
-- prep and Jon's call prep read them as they are). The existing fields keep their meaning: name/first+last, email,
-- phone (E.164), sms_consent_at, revenue_band est_yes/est_no (established = Q1 is not "just getting started"),
-- social_url = Q4 link, tier qualified/downsell. Stage 'Started' = a partial application saved once the email is in;
-- 'Not a fit' = Q1 "just getting started" or Q10 "No, not right now". Neither stage ever triggers a call, text or email.
ALTER TABLE b2b_leads ADD COLUMN app_role TEXT;        -- Q1 What best describes you?
ALTER TABLE b2b_leads ADD COLUMN app_revenue TEXT;     -- Q2 monthly revenue (scored only, never disqualifies)
ALTER TABLE b2b_leads ADD COLUMN app_platforms TEXT;   -- Q3 where they post, comma separated
ALTER TABLE b2b_leads ADD COLUMN app_presence TEXT;    -- Q5 AI clone / own clips / faceless / not sure
ALTER TABLE b2b_leads ADD COLUMN app_blocker TEXT;     -- Q6 biggest thing holding content back
ALTER TABLE b2b_leads ADD COLUMN app_invest TEXT;      -- Q10 ready to invest in the install
ALTER TABLE b2b_leads ADD COLUMN app_timeline TEXT;    -- Q11 how soon they want videos live
ALTER TABLE b2b_leads ADD COLUMN app_showup_at TEXT;   -- Q12 "I'll show up on time, or reschedule 24 h ahead" ticked (UTC ISO)
ALTER TABLE b2b_leads ADD COLUMN app_score INTEGER;    -- 0-100 from Q2 + Q10 + Q11 (src/b2b_pages.js appScore)
ALTER TABLE b2b_leads ADD COLUMN app_step TEXT;        -- last question answered (q01_role .. q12_showup)
ALTER TABLE b2b_leads ADD COLUMN app_done_at TEXT;     -- application finished (qualified or not a fit)
ALTER TABLE b2b_leads ADD COLUMN app_page TEXT;        -- where it was filled in: / or /go
ALTER TABLE b2b_leads ADD COLUMN app_variant TEXT;     -- /go headline variant a|b|c (null on the homepage)

-- /go headline A/B test: the variant on every page view and event, plus the event's own UTMs and referrer.
ALTER TABLE mf_visits ADD COLUMN variant TEXT;
ALTER TABLE mf_events ADD COLUMN variant TEXT;
ALTER TABLE mf_events ADD COLUMN utm_source TEXT;
ALTER TABLE mf_events ADD COLUMN utm_medium TEXT;
ALTER TABLE mf_events ADD COLUMN utm_campaign TEXT;
ALTER TABLE mf_events ADD COLUMN utm_content TEXT;
ALTER TABLE mf_events ADD COLUMN utm_term TEXT;
ALTER TABLE mf_events ADD COLUMN referrer TEXT;
CREATE INDEX IF NOT EXISTS mf_events_name_at ON mf_events (name, at);

-- jonmac.ai/free and /waitlist (card t_fdf764ab90b54efd, src/signup.js): sign-ups go in the existing skool_leads table
-- with slug 'free' or 'waitlist'. v = the ?v=<word> the visitor came in with (which video), first visit kept. Additive only.
ALTER TABLE skool_leads ADD COLUMN v TEXT;

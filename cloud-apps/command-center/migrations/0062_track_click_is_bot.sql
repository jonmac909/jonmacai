-- Stored bot flag per click (t_9eb850bfd6ec4fbe, Jon 2026-12-09: only real human clicks count). Additive only: no DROP, no DELETE.
-- is_bot = 1: a bot, link-preview fetcher, publish-time scanner or self-test (bot_reason names the rule, src/trackfilter.js
-- BOT_REASONS). Kept click = COALESCE(team, 0) = 0 AND is_bot = 0. Old rows are flagged by scripts/botfilter-backfill.mjs.
ALTER TABLE skool_clicks ADD COLUMN is_bot INTEGER NOT NULL DEFAULT 0;
ALTER TABLE skool_clicks ADD COLUMN bot_reason TEXT;
ALTER TABLE tr_clicks ADD COLUMN is_bot INTEGER NOT NULL DEFAULT 0;
ALTER TABLE tr_clicks ADD COLUMN bot_reason TEXT;

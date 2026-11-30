-- Track v2: public lifetime likes and comments read that day (YouTube feed / yt-dlp import), next to views_total.
ALTER TABLE tr_daily ADD COLUMN likes INTEGER;
ALTER TABLE tr_daily ADD COLUMN comments INTEGER;

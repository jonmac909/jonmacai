-- Edge signals per click (t_591fa4f4590c4e60, YouTube tracking audit 2026-12-08). Additive only.
-- asn / as_org: Cloudflare's request.cf.asn and request.cf.asOrganization (datacenter clicks are not counted, src/trackfilter.js).
-- sec_fetch_mode: the Sec-Fetch-Mode header. placement: ?p=desc|pin|dm|bio on the link (any other value: NULL).
ALTER TABLE skool_clicks ADD COLUMN asn INTEGER;
ALTER TABLE skool_clicks ADD COLUMN as_org TEXT;
ALTER TABLE skool_clicks ADD COLUMN sec_fetch_mode TEXT;
ALTER TABLE skool_clicks ADD COLUMN placement TEXT;
ALTER TABLE tr_clicks ADD COLUMN asn INTEGER;
ALTER TABLE tr_clicks ADD COLUMN as_org TEXT;
ALTER TABLE tr_clicks ADD COLUMN sec_fetch_mode TEXT;
ALTER TABLE tr_clicks ADD COLUMN placement TEXT;

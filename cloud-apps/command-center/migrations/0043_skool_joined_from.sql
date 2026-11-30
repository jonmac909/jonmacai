-- t_ba3f6a651f894329: Skool's "Joined from" per member (members page metadata attrComp:attrSrcComp, e.g. external:youtube.com).
-- Additive only: a new nullable column, nothing rewritten.
ALTER TABLE tr_skool_members ADD COLUMN joined_from TEXT;

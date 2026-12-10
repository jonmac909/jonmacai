-- Annotated frames on comments (Jon via Neon, 2026-12-10). Additive only.
-- image_key: R2 key review/<slug>/frames/<comment id>.<jpg|png> of the paused frame with the drawing burnt in
-- (the drawing's vector JSON stays in comments.drawing). image_type: image/jpeg or image/png. NULL = no frame image
-- (a text comment, or the browser could not capture the frame, so only the vector drawing was saved).
ALTER TABLE comments ADD COLUMN image_key TEXT;
ALTER TABLE comments ADD COLUMN image_type TEXT;
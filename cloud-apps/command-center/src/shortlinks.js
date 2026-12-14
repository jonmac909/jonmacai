// Every jonmac.ai short link is a tracked link (Jon 2026-12-01, t_ed1892c74ff14862: "all short links are tracking links,
// always"). A root short link (skool_links slug, one-word link and its platform variants, social bio link) is tracked when
// a tr_slug_pieces row ties it to a piece on its own Track platform: its clicks then count on that piece (src/trackv2_api.js
// linkOwners). /go/<code>, /agenthq, /chat, /hq and /skool are pieces themselves and log tr_clicks (src/trackv2.js).
// Registration (POST /track/api/words, the /track add-link form) calls ensureTracked first and refuses the link if it fails;
// the Track health check (GET /dashboard/api/track2/insights) lists any link no piece owns (untracked_links).
import { createLink, upsertPiece } from './trackv2.js';
import { syncScannerFlags } from './trackfilter.js';
import { ytAutoTags } from './trackv2_collect.js';

export const LINK_TARGET = 'https://www.skool.com/jonmac/about'; // where a link-named piece's own /go code sends clicks
// A piece made for a link with no post of its own: external id "link:<slug>", title "jonmac.ai/<slug>". A real post that
// claims the link (video id, title, or a reel caption that names it) wins over it (linkOwners).
export const PLACEHOLDER = 'link:';
export const isPlaceholder = (p) => String(p?.external_id || '').startsWith(PLACEHOLDER);
const ytId = (u) => (String(u || '').match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i) || [])[1] || '';

// The piece a link is tied to on its own platform, or null.
export async function tiedPiece(db, slug, code) {
  return db.prepare('SELECT p.* FROM tr_slug_pieces s JOIN tr_pieces p ON p.id = s.piece_id WHERE s.slug = ? AND p.platform = ?').bind(slug, code).first();
}

// Tie jonmac.ai/<slug> to a piece before the link is made. link: { slug, code (tr_platforms code), title, youtube_url }.
// A YouTube link with a video URL gets that video's piece (made now if the collector has not seen it yet); anything else
// gets a piece named after the link. Throws when the link ends up with no piece, so the caller refuses the link.
// Runs before the link row is written: if that write then loses a race, the tie is left in place on purpose (harmless,
// the health check only reads links that exist, and a retry reuses it).
export async function ensureTracked(db, link, nowMs = Date.now()) {
  const slug = String(link?.slug || '').toLowerCase(), code = String(link?.code || '');
  if (!db) throw new Error('no database, so the link cannot be tracked');
  if (!slug || !/^[a-z]{1,8}$/.test(code)) throw new Error(`jonmac.ai/${slug} has no Track platform`);
  const have = await tiedPiece(db, slug, code);
  if (have) return have;
  const byId = (platform, externalId) => db.prepare('SELECT * FROM tr_pieces WHERE platform = ? AND external_id = ?').bind(platform, externalId).first();
  const vid = code === 'yt' ? ytId(link.youtube_url) : '';
  let piece = vid ? await byId('yt', vid) : null;
  // A video Track has not seen yet (often an older one the hourly feed never lists): tagged from its title now, as the feed
  // tags (a /shorts/ URL is a Short, else long: a description word link sits under a long video); its posted date and views come from the next GPU1 import, which
  // reads every undated video by id from the YouTube Data API (ingestPublic counts.bare, t_6753680821b64fa7).
  if (!piece && vid) piece = await upsertPiece(db, { platform: 'yt', external_id: vid, title: link.title || null, url: `https://www.youtube.com/watch?v=${vid}`, tags: ytAutoTags(link.title, /\/shorts\//i.test(String(link.youtube_url || '')) ? 'short' : 'long') }, nowMs);
  if (!piece) piece = await byId(code, PLACEHOLDER + slug) || await upsertPiece(db, { platform: code, external_id: PLACEHOLDER + slug, title: `jonmac.ai/${slug}`, url: `https://jonmac.ai/${slug}` }, nowMs);
  if (!piece.short_code) await createLink(db, piece.id, LINK_TARGET, nowMs);
  await db.prepare('INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) VALUES (?, ?, ?)').bind(slug, piece.id, new Date(nowMs).toISOString()).run();
  await syncScannerFlags(db, { pieceIds: [piece.id], max: 0 }).catch((err) => console.error('scanner sync', err?.message || err)); // the slug now follows its posted_at
  const tied = await tiedPiece(db, slug, code);
  if (!tied) throw Object.assign(new Error(`jonmac.ai/${slug} is already tied to a piece on another platform`), { status: 409 });
  return tied;
}

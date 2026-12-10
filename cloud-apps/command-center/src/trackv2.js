// Track v2 (spec t_b186ff189c6741d1): jonmac.ai/go/<platform>-<id> short links, click log with a visitor cookie,
// piece and link helpers, and last-click sale attribution. Tables: migrations/0040_track_v2.sql.
import { isBotUA, hasTeamCookie, isPrefetch, edgeCols, clickFlags, postInsertCheck, syncScannerFlags } from './trackfilter.js';

export const TZ = 'America/Vancouver';
export const VID_COOKIE = 'jm_vid';
export const WINDOW_DAYS = 30;
const YEAR_S = 365 * 24 * 3600;
const PLATFORM_RE = /^[a-z]{1,8}$/;
const SHORT_RE = /^([a-z]{1,8})-([1-9][0-9]{0,11})$/;
const VID_RE = /^[0-9a-f]{32}$/;
const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const iso = (ms = Date.now()) => new Date(ms).toISOString();

// Names the posting flow may send, to our short codes. Any other name becomes its own code the first time.
const PLATFORM_NAMES = { youtube: 'yt', instagram: 'ig', tiktok: 'tt', linkedin: 'li', facebook: 'fb', x: 'x', twitter: 'x', threads: 'th' };
export const PLATFORM_LABEL = { yt: 'YouTube', ig: 'Instagram', tt: 'TikTok', li: 'LinkedIn', fb: 'Facebook', x: 'X', th: 'Threads', web: 'Web' };

export function platformCode(p) {
  const s = String(p || '').trim().toLowerCase();
  if (Object.hasOwn(PLATFORM_NAMES, s)) return PLATFORM_NAMES[s];
  if (Object.hasOwn(PLATFORM_LABEL, s)) return s;
  const code = s.replace(/[^a-z]/g, '').slice(0, 8);
  return PLATFORM_RE.test(code) ? code : null;
}

// https only, no credentials: a stored target is the only place /go sends anyone.
export function safeTarget(u) {
  try {
    const t = new URL(String(u || ''));
    return t.protocol === 'https:' && !t.username && !t.password && t.hostname.includes('.') ? t.href : null;
  } catch { return null; }
}

// Insert or update a piece by (platform, external id); its platform row is made the first time.
export async function upsertPiece(db, p, nowMs = Date.now()) {
  const platform = platformCode(p.platform);
  const externalId = String(p.external_id || '').trim().slice(0, 200);
  if (!platform || !externalId) throw new Error('platform and external_id are required');
  const now = iso(nowMs);
  const tags = JSON.stringify(p.tags && typeof p.tags === 'object' ? p.tags : {});
  const url = p.url ? (safeTarget(p.url) || null) : null;
  const thumb = p.thumbnail ? (safeTarget(p.thumbnail) || null) : null;
  await db.prepare('INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES (?, ?, ?)')
    .bind(platform, PLATFORM_LABEL[platform] || String(p.platform).trim().slice(0, 40), now).run();
  await db.prepare(`INSERT INTO tr_pieces (platform, external_id, title, url, thumbnail, posted_at, format, tags, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (platform, external_id) DO UPDATE SET title = COALESCE(excluded.title, title), url = COALESCE(excluded.url, url),
      thumbnail = COALESCE(excluded.thumbnail, thumbnail), posted_at = COALESCE(excluded.posted_at, posted_at),
      format = COALESCE(excluded.format, format), tags = CASE WHEN excluded.tags = '{}' THEN tags ELSE excluded.tags END,
      updated_at = excluded.updated_at`)
    .bind(platform, externalId, p.title ?? null, url, thumb, p.posted_at ?? null, p.format ?? null, tags, now, now).run();
  const piece = await db.prepare('SELECT * FROM tr_pieces WHERE platform = ? AND external_id = ?').bind(platform, externalId).first();
  // posted_at set or changed: the stored scanner flags of this piece's clicks follow it (t_9eb850bfd6ec4fbe).
  if (p.posted_at != null && piece) await syncScannerFlags(db, { pieceIds: [piece.id] }).catch((err) => console.error('scanner sync', err?.message || err));
  return piece;
}

// Give a piece its short link <platform>-<id> and the https target it sends clicks to. Same code on every call.
export async function createLink(db, pieceId, target, nowMs = Date.now()) {
  const to = safeTarget(target);
  if (!to) throw new Error('target must be an https URL');
  const piece = await db.prepare('SELECT id, platform FROM tr_pieces WHERE id = ?').bind(pieceId).first();
  if (!piece) throw new Error('no such piece');
  const code = `${piece.platform}-${piece.id}`;
  await db.prepare('UPDATE tr_pieces SET short_code = ?, target_url = ?, updated_at = ? WHERE id = ?').bind(code, to, iso(nowMs), piece.id).run();
  return { code, path: `/go/${code}`, target: to };
}

export async function pieceByCode(db, code) {
  if (!SHORT_RE.test(String(code || ''))) return null;
  return db.prepare('SELECT * FROM tr_pieces WHERE short_code = ?').bind(code).first();
}

const notFound = () => new Response('<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex,nofollow"><title>Link not found</title>'
  + '<p style="font-family:system-ui,sans-serif;margin:3em auto;max-width:30em">This link is not active. <a href="https://jonmac.ai/">Go to jonmac.ai</a></p>',
  { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', ...NO_STORE } });

export function readVid(request) {
  const m = /(?:^|;\s*)jm_vid=([^;]*)/.exec(request.headers.get('Cookie') || '');
  return m && VID_RE.test(m[1]) ? m[1] : null;
}
// The visitor's jm_vid (1 year, all of .jonmac.ai): the one they have, else a new one set on these response headers.
export function visitorCookie(request, headers) {
  let vid = readVid(request);
  if (!vid) {
    vid = crypto.randomUUID().replace(/-/g, '');
    headers.append('Set-Cookie', `${VID_COOKIE}=${vid}; Max-Age=${YEAR_S}; Domain=.jonmac.ai; Path=/; Secure; HttpOnly; SameSite=Lax`);
  }
  return vid;
}
export const cfCity = (request) => (typeof request.cf?.city === 'string' && request.cf.city.trim() ? request.cf.city.trim().slice(0, 100) : null);

// An IG handle from a handle, @handle or instagram.com link (apps/openreply/lib/skool/roster.ts parseRosterUser). null = not one.
export function igHandle(link) {
  const m = String(link || '').trim().match(/^(?:https?:\/\/)?(?:www\.)?(?:instagram\.com\/)?@?([A-Za-z0-9._]{1,30})\/?(?:[?#].*)?$/i);
  return m && !/^(www\.)?instagram\.com$/i.test(m[1]) ? m[1].toLowerCase() : null; // bare instagram.com is no handle
}

// One click row; before migration 0060 (no edge columns) the row without them, before 0059 (no visitor_id/city) without those too.
export function insertClick(db, table, row, added = ['visitor_id', 'city'], platform = row.platform) {
  // team (cookie, team IP, Studio/dashboard), is_bot + bot_reason: the one-row rules (src/trackfilter.js clickFlags). A flagged
  // click is stored for the audit and never counted; the neighbour rules run right after (postInsertCheck).
  row = { ...row, ...clickFlags(row) };
  const put = (cols) => db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...cols.map((k) => row[k] ?? null)).run();
  const flag = ['is_bot', 'bot_reason'], edge = ['asn', 'as_org', 'sec_fetch_mode', 'placement', ...flag];
  const keys = Object.keys(row);
  let flagged = true; // the neighbour check only once migration 0062 is in (else one quiet skip, no error per click)
  return put(keys).catch(() => { flagged = false; return put(keys.filter((k) => !flag.includes(k))); }).catch(() => put(keys.filter((k) => !edge.includes(k))))
    .catch(() => put(keys.filter((k) => !added.includes(k) && !edge.includes(k))))
    .then(async (r) => { if (flagged) await postInsertCheck(db, table, row, platform); return r; });
}

// ?ig=<handle> on a word link or /go/ link: tie the visitor to that IG handle. A plain upsert, no re-match of old sales.
export function saveIg(db, request, vid) {
  const raw = new URL(request.url).searchParams.get('ig');
  const h = raw ? igHandle(raw) : null;
  if (!h || !VID_RE.test(vid || '')) return null;
  return db.prepare(`INSERT INTO tr_visitors (visitor_id, ig_handle, updated_at) VALUES (?, ?, ?)
    ON CONFLICT (visitor_id) DO UPDATE SET ig_handle = excluded.ig_handle, updated_at = excluded.updated_at`).bind(vid, h, iso()).run();
}

// GET /go/<platform>-<id>: 302 to the piece's stored target with UTM tags, one click row unless it is a bot or ?qc=1.
export async function goRedirect(request, env, ctx) {
  const url = new URL(request.url);
  const code = url.pathname.slice('/go/'.length).replace(/\/$/, '').toLowerCase();
  if (!['GET', 'HEAD'].includes(request.method) || !SHORT_RE.test(code) || !env.DB) return notFound();
  let piece;
  try { piece = await pieceByCode(env.DB, code); } catch (err) { console.error('go link', err); return notFound(); }
  return pieceRedirect(request, env, ctx, piece, true);
}

// jonmac.ai/hq: the AgentHQ DFY checkout piece (platform 'web', external id 'hq', migration 0048). Same click log and
// cookie as /go; the checkout URL is sent as stored, no UTM tags.
export async function hqRedirect(request, env, ctx) {
  // Hardening: /hq only ever sends people to a Commas checkout; any other stored target is a 404.
  return fixedRedirect(request, env, ctx, 'web', 'hq', ['commas.com']);
}

// jonmac.ai/agenthq: same checkout and rules as /hq, counted on its own web piece 'agenthq' (migration 0054).
export async function agenthqRedirect(request, env, ctx) {
  return fixedRedirect(request, env, ctx, 'web', 'agenthq', ['commas.com']);
}

// jonmac.ai/chat: the WhatsApp chat link for Skool DMs, same rules as /hq, web piece 'chat' (migration 0056). wa.me only.
export async function chatRedirect(request, env, ctx) {
  return fixedRedirect(request, env, ctx, 'web', 'chat', ['wa.me']);
}

// jonmac.ai/dfy: Jon's DFY offer Google Doc, same rules as /chat, web piece 'dfy' (migration 0066). docs.google.com only.
export async function dfyRedirect(request, env, ctx) {
  return fixedRedirect(request, env, ctx, 'web', 'dfy', ['docs.google.com']);
}

// jonmac.ai/call: Jon's Cal.com booking page, same rules as /dfy, web piece 'call' (migration 0067). cal.com only.
export async function callRedirect(request, env, ctx) {
  return fixedRedirect(request, env, ctx, 'web', 'call', ['cal.com']);
}

// jonmac.ai/checkout: the Commas close link for Skool DM sales, same rules as /call, web piece 'checkout' (migration 0068). commas.com only.
export async function checkoutRedirect(request, env, ctx) {
  return fixedRedirect(request, env, ctx, 'web', 'checkout', ['commas.com']);
}

// jonmac.ai/threads: the Threads bio link for @jonmacofficial (platform 'th', external id 'bio', migration 0049).
// Same as /hq: click logged, jm_vid cookie, stored target sent as is (no UTM). Only Skool targets redirect.
export async function threadsRedirect(request, env, ctx) {
  return fixedRedirect(request, env, ctx, 'th', 'bio', ['www.skool.com', 'skool.com']);
}

async function fixedRedirect(request, env, ctx, platform, externalId, hosts) {
  if (!['GET', 'HEAD'].includes(request.method) || !env.DB) return notFound();
  let piece;
  try { piece = await env.DB.prepare('SELECT * FROM tr_pieces WHERE platform = ? AND external_id = ?').bind(platform, externalId).first(); } catch (err) { console.error(`${externalId} link`, err); return notFound(); }
  const target = piece && safeTarget(piece.target_url);
  if (!target || !hosts.includes(new URL(target).hostname)) return notFound();
  return pieceRedirect(request, env, ctx, piece, false);
}

// jonmac.ai/skool (migration 0050): the web piece 'skool' logs the click like /go; `location` is the Skool URL skoolHome
// built (its UTM tags), never anything else from the request. No piece (before 0050) = plain forward, never a dead link.
export async function pieceForward(request, env, ctx, externalId, location) {
  let piece = null;
  if (env?.DB && ['GET', 'HEAD'].includes(request.method)) {
    try { piece = await env.DB.prepare("SELECT * FROM tr_pieces WHERE platform = 'web' AND external_id = ?").bind(externalId).first(); } catch (err) { console.error('piece link', err); }
  }
  if (!piece) return new Response(null, { status: 302, headers: { Location: location, ...NO_STORE } });
  return pieceRedirect(request, env, ctx, piece, false, location);
}

// jonmac.ai/r/<code>: one resources-page link per account (migration 0052, t_4aa9d1b07c5c4708). Each click is logged under
// its own piece, so Track shows clicks per account. Always sends to this host's /resources?src=<code>, whatever is stored.
export const RESOURCE_LINKS = {
  ig: { platform: 'web', external_id: 'resources-ig', label: 'Main IG' },
  tt: { platform: 'web', external_id: 'resources-tt', label: 'Main TikTok' },
  yts: { platform: 'web', external_id: 'resources-yts', label: 'YouTube Shorts' },
  yt: { platform: 'web', external_id: 'resources-yt', label: 'Jon Mac YouTube' },
  ytai: { platform: 'web', external_id: 'resources-ytai', label: '@JonMacAI YouTube' },
};
// null = not one of our codes (the caller passes the path on).
export async function resourcesRedirect(request, env, ctx) {
  const url = new URL(request.url);
  const code = url.pathname.slice('/r/'.length).replace(/\/$/, '').toLowerCase();
  if (!Object.hasOwn(RESOURCE_LINKS, code)) return null;
  if (!['GET', 'HEAD'].includes(request.method)) return notFound();
  const to = new URL(`/resources?src=${code}`, url.origin).href;
  const l = RESOURCE_LINKS[code];
  let piece = null;
  try { piece = env.DB ? await env.DB.prepare('SELECT * FROM tr_pieces WHERE platform = ? AND external_id = ?').bind(l.platform, l.external_id).first() : null; } catch (err) { console.error('resources link', err); }
  if (!piece) return new Response(null, { status: 302, headers: { Location: to, ...NO_STORE } }); // never a dead link; no row = no count
  return pieceRedirect(request, env, ctx, piece, false, to);
}

async function pieceRedirect(request, env, ctx, piece, utm, location = null) {
  const url = new URL(request.url);
  const target = location || (piece && safeTarget(piece.target_url));
  if (!target) return notFound();
  const to = new URL(target);
  if (utm) {
    to.searchParams.set('utm_source', piece.platform);
    to.searchParams.set('utm_medium', 'social');
    to.searchParams.set('utm_campaign', String(piece.id));
  }
  const headers = new Headers({ Location: to.href, ...NO_STORE });
  const vid = visitorCookie(request, headers);
  const ua = request.headers.get('User-Agent') || '';
  if (request.method === 'GET' && !url.searchParams.has('qc') && !isBotUA(ua) && !isPrefetch(request)) {
    let ref = null;
    try { const r = new URL(request.headers.get('Referer') || ''); ref = (r.host + r.pathname).slice(0, 200); } catch { /* none */ }
    const country = typeof request.cf?.country === 'string' ? request.cf.country.slice(0, 2) : null;
    // ip, ua and team (jm_team cookie) let /track hide team and own-tool clicks at read time (src/trackfilter.js clickFilter).
    const ip = (request.headers.get('CF-Connecting-IP') || '').slice(0, 64) || null;
    try { // logging never blocks the redirect, even if D1 throws at once
      ctx.waitUntil(insertClick(env.DB, 'tr_clicks', { at: iso(), piece_id: piece.id, platform: piece.platform, referrer: ref, visitor_id: vid, country, ip, ua: ua.slice(0, 300) || null,
        team: hasTeamCookie(request) ? 1 : null, city: cfCity(request), ...edgeCols(request) }, ['city']).catch((err) => console.error('go click', err)));
      const ig = saveIg(env.DB, request, vid);
      if (ig) ctx.waitUntil(ig.catch((err) => console.error('go ig', err)));
    } catch (err) { console.error('go click', err); }
  }
  return new Response(null, { status: 302, headers });
}

// Track attribution rule (Jon 2026-12-10, t_892bb9d754cd4732): a sale goes to the LAST click tied to a real content piece
// (a video or post with its own id) before the sale, not the pure last click. Hub, bio and link-only pieces (external_id
// 'link:<slug>', the 'bio' piece, platform 'web' pages such as /skool or /resources) only win when the buyer has no content
// click at all. The pure last click is kept beside it (raw_last_click_piece) for audit.
export const RULE_CONTENT = 'last_content_click';
export const RULE_FALLBACK = 'last_click_fallback';
export const isContentPiece = (p) => {
  const ext = String(p?.external_id || '');
  return !!p && !!ext && p.platform !== 'web' && !ext.startsWith('link:') && ext !== 'bio';
};

// Last tracked click within 30 days before the sale wins. Match by visitor id, then email, then IG handle.
// clicks: [{ id, at, piece_id, visitor_id, email?, ig_handle? }] (email and IG handle known for that visitor).
// isContent(piece_id): when given, the newest of the buyer's clicks (any key) on a content piece wins (rule above), and
// the pure last click comes back as raw_piece_id / raw_click_id; no content click = the pure last click (fallback).
// Returns { piece_id, click_id, by } or { piece_id: null, click_id: null, by: null, source: 'No source', flagged: true }.
export function attributeSale(sale, clicks, windowDays = WINDOW_DAYS, isContent = null) {
  const raw = lastClickOf(sale, clicks, windowDays);
  if (!isContent) return raw;
  const out = { ...raw, raw_piece_id: raw.piece_id, raw_click_id: raw.click_id, rule: raw.piece_id == null ? null : RULE_FALLBACK };
  if (raw.by == null) return out; // no click of the buyer's at all
  if (raw.piece_id != null && isContent(raw.piece_id)) return { ...out, rule: RULE_CONTENT };
  const saleMs = Date.parse(sale?.at);
  const low = (s) => String(s || '').trim().toLowerCase().replace(/^@/, '');
  const keys = [['visitor', 'visitor_id', (s) => String(s || '')], ['email', 'email', low], ['ig', 'ig_handle', low]];
  let best = null;
  for (const c of clicks || []) {
    const t = Date.parse(c.at);
    if (!Number.isFinite(t) || t > saleMs || saleMs - t > windowDays * 864e5 || !isContent(c.piece_id)) continue;
    const k = keys.find(([, f, norm]) => norm(sale[f]) && norm(c[f]) === norm(sale[f]));
    if (k && (!best || t > best.t)) best = { t, c, by: k[0] };
  }
  return best ? { ...out, piece_id: best.c.piece_id, click_id: best.c.id ?? null, by: best.by, rule: RULE_CONTENT } : out;
}
function lastClickOf(sale, clicks, windowDays) {
  const saleMs = Date.parse(sale?.at);
  const low = (s) => String(s || '').trim().toLowerCase().replace(/^@/, '');
  const inWindow = Number.isFinite(saleMs) ? (clicks || []).filter((c) => {
    const t = Date.parse(c.at);
    return Number.isFinite(t) && t <= saleMs && saleMs - t <= windowDays * 864e5;
  }) : [];
  const keys = [['visitor', 'visitor_id', (s) => String(s || '')], ['email', 'email', low], ['ig', 'ig_handle', low]];
  for (const [by, field, norm] of keys) {
    const want = norm(sale[field]);
    if (!want) continue;
    const hits = inWindow.filter((c) => norm(c[field]) === want);
    if (!hits.length) continue;
    const last = hits.reduce((a, b) => (Date.parse(b.at) > Date.parse(a.at) ? b : a));
    return { piece_id: last.piece_id, click_id: last.id ?? null, by, source: null, flagged: false };
  }
  return { piece_id: null, click_id: null, by: null, source: 'No source', flagged: true };
}

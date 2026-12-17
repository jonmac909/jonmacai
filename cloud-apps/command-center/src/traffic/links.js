// Callix traffic tracker, part links (card t_a2a30b7660d24d8f; TDD section 4, F6-F9, F84).
// UTM links (F6), smart links /l/<code> with a counted 302 (F7), the Saved links list (F8), YouTube auto links (F9),
// ManyChat keyword links (F84) and the Meta ads URL-parameter template. Tables: tt_links, tt_clicks (migration 0087).
// Codes, cx ids and destinations never change after creation (Jon's brief + FIX8 fault 7); delete is soft.
import { clickFlags, hasTeamCookie, isPrefetch, edgeCols } from '../trackfilter.js';
import { RESERVED, BUILT_IN_SLUGS, WIDE_SLUG_ROUTES, APEX_PREFIXES, OTHER_ROUTES, listRoutes, routeRefusal } from '../skoolroutes.js';
import { SIGNUP_PATHS } from '../signup.js';
import { dayLocal } from './time.js';

export const WS = 'jonmac';
export const LINK_HOST = 'jonmac.ai';
export const MEDIUMS = ['organic', 'paid', 'social', 'email', 'sms', 'whatsapp', 'dm', 'referral', 'cpc'];
export const PLACEMENTS = ['desc', 'pin', 'dm', 'bio'];
export const LINK_RESERVED = new Set(['l', 't', 'pixel', 'traffic', 'dashboard', 'api']);
export const CLICK_ID_PARAMS = ['fbclid', 'gclid', 'gbraid', 'wbraid', 'ttclid', 'msclkid', 'li_fat_id', 'twclid'];
export const FALLBACK_URL = 'https://jonmac.ai/';
const UTM = ['source', 'medium', 'campaign', 'content', 'term'];

// Meta ads "URL parameters" field (JC-05: Jon approves putting it on the ads). Mapping per TDD 5.7 starter rules:
// Source utm_source > Campaign utm_campaign > Ad set utm_content > Ad utm_term; medium paid (starter rule 1).
// Names can be renamed in Ads Manager, so the ids ride along: utm_id = campaign id, tt_adset_id, tt_ad_id; tt_placement and
// tt_site (fb, ig, msg, an) say where the ad ran. Meta fills {{...}} at click time.
export const META_UTM_TEMPLATE = 'utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_content={{adset.name}}'
  + '&utm_term={{ad.name}}&utm_id={{campaign.id}}&tt_adset_id={{adset.id}}&tt_ad_id={{ad.id}}&tt_placement={{placement}}&tt_site={{site_source_name}}';

const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function ulid(now = Date.now()) {
  let t = '';
  for (let i = 0, n = now; i < 10; i++) { t = B32[n % 32] + t; n = Math.floor(n / 32); }
  const r = crypto.getRandomValues(new Uint8Array(16));
  return t + [...r].map((b) => B32[b % 32]).join('');
}
const ALNUM = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
// 7 characters [A-Za-z0-9], unbiased (bytes >= 248 are redrawn).
export function randomCode(len = 7) {
  let out = '';
  while (out.length < len) for (const b of crypto.getRandomValues(new Uint8Array(len * 2))) if (b < 248 && out.length < len) out += ALNUM[b % 62];
  return out;
}

const clean = (v) => { const s = String(v ?? '').trim(); return s ? s : null; };
const NAME_MAX = 200;
const DEST_MAX = 2048;
function nameOf(v) {
  const n = clean(v);
  if (n && n.length > NAME_MAX) throw new LinkError(`Name is at most ${NAME_MAX} characters`);
  return n;
}
function parseHttp(u) {
  let url;
  try { url = new URL(String(u || '').trim()); } catch { return null; }
  return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
}
// F6: destination + utm_*; other params and #fragment kept; a same-name UTM is replaced; empty fields left out.
export function utmUrl(destination, labels = {}) {
  const url = parseHttp(destination);
  if (!url) throw new LinkError('Destination must be an http or https URL');
  for (const k of UTM) {
    const v = clean(labels[k]);
    if (v) url.searchParams.set(`utm_${k}`, v);
  }
  return url.toString();
}
export class LinkError extends Error {}

function labelsOf(input) {
  const medium = clean(input.medium);
  const m = medium && medium.toLowerCase() !== 'none' ? medium : null;
  if (m && !MEDIUMS.includes(m)) throw new LinkError(`Medium must be one of ${MEDIUMS.join(', ')}`);
  return { source: clean(input.source), medium: m, campaign: clean(input.campaign), content: clean(input.content), term: clean(input.term) };
}

// Vanity path: [a-z0-9_/-], 3-64, lower-case, never a hub route, word link or reserved name (TDD 4.3). A saved path gets
// its own route jonmac.ai/<path>* (links_api.js, src/skoolroutes.js), so it is also refused when worker.js passes it
// to the main site first (APEX prefixes, sign-up pages) or another worker's route / an apex page holds it (env given).
export async function vanityProblem(db, path, env = null) {
  const p = String(path || '').trim().toLowerCase().replace(/^\/+|\/+$/g, '');
  const routes = await listRoutes(env);
  const clash = await vanityClash(db, p, routes);
  if (clash) return clash;
  const used = await db.prepare('SELECT id FROM tt_links WHERE host = ? AND path = ?').bind(LINK_HOST, p).first();
  if (used) return `"${p}" is taken`;
  return routeRefusal(env, p, routes);
}
// The checks a stored path must still pass before the route sync (src/skoolroutes.js) makes its jonmac.ai/<path>* route.
export async function vanityClash(db, p, routes) {
  if (!/^[a-z0-9_/-]{3,64}$/.test(p)) return 'Path must be 3-64 characters a-z, 0-9, _, - or /';
  const first = p.split('/')[0];
  if (LINK_RESERVED.has(first) || RESERVED.has(first)) return `"${first}" is a reserved path`;
  // Built-in short/social links and widened slug routes are wildcards matched first in worker.js (jonmac.ai/<slug>*).
  const built = [...BUILT_IN_SLUGS, ...WIDE_SLUG_ROUTES].find((w) => p.startsWith(w));
  if (built) return `"${p}" would clash with the link /${built}`;
  const apex = [...APEX_PREFIXES, ...SIGNUP_PATHS].find((w) => p.startsWith(w));
  if (apex) return `"${p}" would go to the jonmac.ai/${apex} pages, not the link`;
  const words = await db.prepare('SELECT word AS w FROM skool_words UNION SELECT slug AS w FROM skool_links').all().catch(() => ({ results: [] }));
  // Word links are wildcard routes (jonmac.ai/<word>*), so any path that starts with a word is that word's.
  const hit = (words.results || []).find((r) => r.w && p.startsWith(String(r.w).toLowerCase()));
  if (hit) return `"${p}" would clash with the link /${hit.w}`;
  // Its route is jonmac.ai/<path>*, so it must not be the start of a known page, link or other app's route either.
  const known = [...LINK_RESERVED, ...RESERVED, ...BUILT_IN_SLUGS, ...WIDE_SLUG_ROUTES, ...APEX_PREFIXES, ...SIGNUP_PATHS,
    ...(words.results || []).map((r) => String(r.w || '').toLowerCase()),
    ...[...OTHER_ROUTES, ...(routes || [])].map((r) => String(r?.pattern ?? r)).filter((x) => x.startsWith(`${LINK_HOST}/`)).map((x) => x.slice(LINK_HOST.length + 1).replace(/\*$/, ''))];
  const under = known.find((k) => k !== p && k.startsWith(p));
  return under ? `"${p}" would catch jonmac.ai/${under}` : null;
}

// Create one link. input: { type: 'utm'|'smart', destination, source, medium, campaign, content, term, path, name, placement,
// piece_id, keyword, made_by }. Returns { link, url } (url = the UTM URL or the short link).
export async function createLink(db, input, { now = Date.now(), user = null, ws = WS, env = null } = {}) {
  const type = input.type === 'smart' ? 'smart' : input.type === 'utm' ? 'utm' : null;
  if (!type) throw new LinkError('Type must be utm or smart');
  if (String(input.destination ?? '').trim().length > DEST_MAX) throw new LinkError(`Destination is at most ${DEST_MAX} characters`);
  const dest = parseHttp(input.destination);
  if (!dest) throw new LinkError('Destination must be an http or https URL');
  const l = labelsOf(input);
  if (type === 'utm' && !l.source) throw new LinkError('Source is required');
  const placement = clean(input.placement);
  if (placement && !PLACEMENTS.includes(placement)) throw new LinkError(`Placement must be one of ${PLACEMENTS.join(', ')}`);
  const row = {
    id: ulid(now), ws, kind: type, name: nameOf(input.name), host: type === 'utm' ? dest.host : LINK_HOST, code: null, path: null, cx: null,
    destination_url: null, utm_source: l.source, utm_medium: l.medium, utm_campaign: l.campaign, utm_content: l.content, utm_term: l.term,
    made_by: clean(input.made_by) || 'manual', piece_id: input.piece_id == null ? null : String(input.piece_id), placement,
    keyword: clean(input.keyword), created_by: user, created_at: now,
  };
  if (type === 'utm') {
    row.destination_url = utmUrl(dest.toString(), l);
  } else {
    if (clean(input.path)) {
      const why = await vanityProblem(db, input.path, env);
      if (why) throw new LinkError(why);
      row.path = String(input.path).trim().toLowerCase().replace(/^\/+|\/+$/g, '');
    }
  }
  const cols = Object.keys(row);
  const sql = `INSERT INTO tt_links (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
  for (let tries = 0; ; tries++) {
    if (type === 'smart') {
      row.code = randomCode();
      row.cx = randomCode();
      const d = new URL(dest.toString());
      d.searchParams.set('cx', row.cx);
      row.destination_url = d.toString();
    }
    try {
      await db.prepare(sql).bind(...cols.map((c) => row[c])).run();
      break;
    } catch (err) {
      const msg = String(err?.message || err);
      if (type === 'smart' && tries < 5 && /UNIQUE/i.test(msg) && /code|cx/.test(msg)) continue; // code or cx clash: draw again
      if (/UNIQUE/i.test(msg) && /piece_id|placement/.test(msg)) throw new LinkError('This piece already has a link for that placement');
      if (/UNIQUE/i.test(msg) && /path/.test(msg)) throw new LinkError('That path is taken');
      throw err;
    }
  }
  return { link: row, url: shortUrl(row) };
}
export const shortUrl = (l) => (l.kind === 'smart' ? `https://${l.host}/l/${l.code}` : l.kind === 'legacy' && l.path ? `https://${l.host}/${l.path}` : l.destination_url);

// Edit: name, vanity path and labels only. Code, cx and destination never change (Jon's brief, FIX8 fault 7).
export async function updateLink(db, id, input, { now = Date.now(), ws = WS, env = null } = {}) {
  const link = await db.prepare('SELECT * FROM tt_links WHERE id = ? AND ws = ?').bind(id, ws).first();
  if (!link) return null;
  if (link.kind === 'legacy') throw new LinkError('Legacy links are edited where they live');
  for (const k of ['destination', 'destination_url', 'code', 'cx', 'type', 'kind', 'piece_id']) if (k in input) throw new LinkError(`${k} never changes after a link is made`);
  const set = {};
  if ('name' in input) set.name = nameOf(input.name);
  if ('placement' in input) {
    const p = clean(input.placement);
    if (p && !PLACEMENTS.includes(p)) throw new LinkError(`Placement must be one of ${PLACEMENTS.join(', ')}`);
    set.placement = p;
  }
  const labels = labelsOf({ ...Object.fromEntries(UTM.map((k) => [k, link[`utm_${k}`]])), ...input });
  for (const k of UTM) if (k in input) set[`utm_${k}`] = labels[k];
  if (link.kind === 'utm' && 'source' in input && !labels.source) throw new LinkError('Source is required');
  if ('path' in input) {
    if (link.kind !== 'smart') throw new LinkError('Only smart links have a path');
    const p = clean(input.path);
    if (p && p.toLowerCase().replace(/^\/+|\/+$/g, '') !== link.path) {
      const why = await vanityProblem(db, p, env);
      if (why) throw new LinkError(why);
    }
    set.path = p ? p.toLowerCase().replace(/^\/+|\/+$/g, '') : null;
  }
  if (link.kind === 'utm' && UTM.some((k) => k in input)) throw new LinkError('A UTM link is its URL: make a new one to change labels');
  set.updated_at = now;
  const cols = Object.keys(set);
  await db.prepare(`UPDATE tt_links SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`).bind(...cols.map((c) => set[c]), id).run();
  return db.prepare('SELECT * FROM tt_links WHERE id = ?').bind(id).first();
}
// Archives the link; returns its row (null when there is no live link with that id).
export async function deleteLink(db, id, { now = Date.now(), ws = WS } = {}) {
  const link = await db.prepare('SELECT * FROM tt_links WHERE id = ? AND ws = ? AND deleted_at IS NULL').bind(id, ws).first();
  if (!link) return null;
  const r = await db.prepare('UPDATE tt_links SET deleted_at = ? WHERE id = ? AND deleted_at IS NULL').bind(now, id).run();
  return (r.meta?.changes ?? 0) > 0 ? link : null;
}

// The section 10 filter for clicks (no bots, no team, no tests).
export const CLEAN_CLICK = 'COALESCE(c.team, 0) = 0 AND COALESCE(c.is_bot, 0) = 0 AND COALESCE(c.is_test, 0) = 0';
// F8 Saved links: count of live links, newest first, live stats (clicks, unique, last).
export async function listLinks(db, { q = '', offset = 0, limit = 50, ws = WS } = {}) {
  const lim = Math.min(Math.max(Number(limit) || 50, 1), 200);
  const off = Math.max(Number(offset) || 0, 0);
  const where = ['l.ws = ?', 'l.deleted_at IS NULL'];
  const args = [ws];
  const s = String(q || '').trim();
  if (s) {
    where.push("(l.name LIKE ?1x OR l.code LIKE ?1x OR l.path LIKE ?1x OR l.destination_url LIKE ?1x OR l.utm_source LIKE ?1x OR l.utm_campaign LIKE ?1x OR l.utm_content LIKE ?1x OR l.legacy_ref LIKE ?1x)".replace(/\?1x/g, '?'));
    for (let i = 0; i < 8; i++) args.push(`%${s}%`);
  }
  const w = where.join(' AND ');
  const total = (await db.prepare(`SELECT COUNT(*) AS n FROM tt_links l WHERE ${w}`).bind(...args).first()).n;
  const rows = (await db.prepare(`SELECT l.*,
      (SELECT COUNT(*) FROM tt_clicks c WHERE c.link_id = l.id AND ${CLEAN_CLICK}) AS clicks,
      (SELECT COUNT(DISTINCT COALESCE(c.visitor_id, c.day_local || '|' || COALESCE(c.ip, '') || '|' || COALESCE(c.ua, ''))) FROM tt_clicks c WHERE c.link_id = l.id AND ${CLEAN_CLICK}) AS uniq,
      (SELECT MAX(c.at) FROM tt_clicks c WHERE c.link_id = l.id AND ${CLEAN_CLICK}) AS last_at
    FROM tt_links l WHERE ${w} ORDER BY l.created_at DESC, l.id DESC LIMIT ? OFFSET ?`).bind(...args, lim, off).all()).results;
  return { total, offset: off, limit: lim, links: rows.map((r) => ({ ...r, url: shortUrl(r), chips: chipsOf(r) })) };
}
export const chipsOf = (r) => [r.kind === 'legacy' ? 'Legacy' : r.kind === 'smart' ? 'Smart' : 'UTM',
  ...UTM.filter((k) => r[`utm_${k}`]).map((k) => `${k}: ${r[`utm_${k}`]}`)];

// ---- Redirect (GET/HEAD /l/<code> and vanity paths) ----
const cache = new Map(); // isolate cache, 60 s (TDD 4.3)
const CACHE_MS = 60_000;
async function findLink(db, code) {
  const k = `code:${code}`;
  const hit = cache.get(k);
  if (hit && hit.until > Date.now()) return hit.link;
  const link = await db.prepare(`SELECT * FROM tt_links WHERE host = ? AND code = ? AND kind = 'smart'`).bind(LINK_HOST, code).first();
  cache.set(k, { link, until: Date.now() + CACHE_MS });
  if (cache.size > 2000) cache.delete(cache.keys().next().value);
  return link;
}
// Vanity links (live and archived), per isolate: re-read from D1 every 60 s. A failed read keeps the last copy, so a
// vanity URL and the main-site pages under its route work while D1 is down; null when this isolate never read them.
let vanity = null;
export async function vanityLinks(db) {
  if (vanity && vanity.until > Date.now()) return vanity.links;
  try {
    const { results } = await db.prepare("SELECT * FROM tt_links WHERE host = ? AND kind = 'smart' AND path IS NOT NULL").bind(LINK_HOST).all();
    vanity = { links: new Map((results || []).map((l) => [l.path, l])), until: Date.now() + CACHE_MS };
  } catch (err) { console.error('tt vanity links', String(err?.message || err).slice(0, 200)); }
  return vanity?.links || null;
}
export const clearLinkCache = () => { cache.clear(); vanity = null; };

export const PREVIEW_UA_RE = /facebookexternalhit|facebot|twitterbot|slackbot|discordbot|linkedinbot|whatsapp|telegrambot|skypeuripreview|redditbot|applebot|embedly|iframely|pinterest|vkshare|google-structured|bingpreview|snapchat|viber|line-poker|mastodon/i;

// Where a click goes: the stored destination (with ?cx=); the link's UTMs when it has no utm_source; incoming click ids passed on.
export function targetOf(link, incoming) {
  const d = new URL(link.destination_url);
  if (!d.searchParams.has('utm_source') && link.utm_source) for (const k of UTM) if (link[`utm_${k}`]) d.searchParams.set(`utm_${k}`, link[`utm_${k}`]);
  for (const p of CLICK_ID_PARAMS) { const v = incoming.searchParams.get(p); if (v && !d.searchParams.has(p)) d.searchParams.set(p, v); }
  return d.toString();
}
const TT_VID_RE = /^[A-Za-z0-9_-]{16,64}$/;
function cookieVal(request, name) {
  const m = new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(request.headers.get('Cookie') || '');
  return m && TT_VID_RE.test(m[1]) ? m[1] : null;
}

async function fallbackUrl(db) {
  const r = await db.prepare("SELECT value FROM tt_settings WHERE ws = ? AND key = 'fallback_url'").bind(WS).first().catch(() => null);
  return parseHttp(r?.value) ? r.value : FALLBACK_URL;
}

// True when a vanity path is a prefix of the URL path, so its route jonmac.ai/<path>* brought it here; null when unknown
// (links = vanityLinks(), null when D1 was never read in this isolate).
export function underVanity(links, pathname) {
  if (!links) return null;
  const p = String(pathname || '').slice(1).toLowerCase();
  return [...links.keys()].some((k) => p.startsWith(k));
}

// GET/HEAD /l/<code> (or a vanity path when vanity = true). null when the path is not a link (vanity only).
export async function linkRedirect(request, env, ctx, url, { vanity = false } = {}) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return vanity ? null : new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  const db = env.DB;
  let link = null;
  if (vanity) {
    const p = url.pathname.slice(1).replace(/\/$/, '').toLowerCase(); // only /<path> or /<path>/
    if (!/^[a-z0-9_/-]{1,64}$/.test(p)) return null;
    link = (await vanityLinks(db))?.get(p);
    if (!link) return null;
  } else {
    const m = /^\/l\/([A-Za-z0-9]{7})\/?$/.exec(url.pathname);
    try { link = m ? await findLink(db, m[1]) : null; } catch { link = null; }
    if (!link) return new Response(null, { status: 302, headers: { Location: await fallbackUrl(db), 'Cache-Control': 'no-store' } }); // not stored as a click
  }
  const headers = new Headers({ Location: targetOf(link, url), 'Cache-Control': 'no-store' });
  // tt_vid on the registrable domain; a jm_vid already on .jonmac.ai is adopted (TDD 2.3 legacy adoption).
  let vid = cookieVal(request, 'tt_vid');
  if (!vid) {
    vid = cookieVal(request, 'jm_vid') || crypto.randomUUID().replace(/-/g, '');
    headers.append('Set-Cookie', `tt_vid=${vid}; Max-Age=31536000; Domain=.${LINK_HOST}; Path=/; Secure; HttpOnly; SameSite=Lax`);
  }
  const write = recordClick(db, request, url, link, vid).catch((err) => console.error('tt click', String(err?.message || err).slice(0, 200)));
  if (ctx?.waitUntil) ctx.waitUntil(write); else await write;
  return new Response(null, { status: 302, headers });
}

export async function recordClick(db, request, url, link, vid, now = Date.now()) {
  if (request.method === 'HEAD' || isPrefetch(request)) return; // a HEAD or prefetch is no click
  const ua = request.headers.get('User-Agent') || '';
  const ip = request.headers.get('CF-Connecting-IP') || null;
  const cf = request.cf || {};
  const edge = edgeCols(request);
  const row = { ip, ua, asn: edge.asn, as_org: edge.as_org, referrer: request.headers.get('Referer') || null };
  const flags = clickFlags(row);
  let isBot = flags.is_bot, reason = flags.bot_reason;
  if (PREVIEW_UA_RE.test(ua)) { isBot = 1; reason = reason || 'bot_ua'; } // link previews get the redirect but are bots
  const team = flags.team || hasTeamCookie(request) ? 1 : 0;
  const isTest = /\btestbot\b/i.test(ua) || url.searchParams.get('qc') === '1' ? 1 : 0;
  const id = ulid(now);
  const c = {
    id, ws: link.ws || WS, link_id: link.id, origin: 'tt', origin_id: id, at: now, day_local: dayLocal(now), host: url.host,
    path: url.pathname.slice(1), cx: link.cx, dest_url: link.destination_url, visitor_id: vid, referrer: row.referrer,
    placement: link.placement || edge.placement || null, ip, ua: ua.slice(0, 400), country: typeof cf.country === 'string' ? cf.country : null,
    city: typeof cf.city === 'string' ? cf.city.slice(0, 100) : null, asn: edge.asn, as_org: edge.as_org,
    device_type: /Mobi|Android|iPhone/i.test(ua) ? 'mobile' : /iPad|Tablet/i.test(ua) ? 'tablet' : 'desktop', sec_fetch_mode: edge.sec_fetch_mode,
    team, is_bot: isBot ? 1 : 0, bot_reason: reason, is_test: isTest,
  };
  const cols = Object.keys(c);
  await db.prepare(`INSERT OR IGNORE INTO tt_clicks (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...cols.map((k) => c[k])).run();
}

// ---- F9 YouTube auto links (job yt_links, OFF by default) ----
export const slugOf = (title) => String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
// pieces: [{ id, title, posted_at, target_url, channel_slug }]. One 'desc' link per piece, made once; a rerun makes none.
// No video description is edited: pasting is the team's step after Jon's click (JC-08).
export async function autoLinks(db, pieces, { now = Date.now(), defaultDestination = null, dryRun = false } = {}) {
  const made = [];
  for (const p of pieces) {
    const have = await db.prepare("SELECT id FROM tt_links WHERE ws = ? AND piece_id = ? AND placement = 'desc'").bind(WS, String(p.id)).first();
    if (have) continue;
    const dest = (p.target_url && /^https:\/\//.test(p.target_url) ? p.target_url : null) || defaultDestination;
    if (!dest) continue;
    const posted = Date.parse(p.posted_at || '') || now;
    if (dryRun) { made.push({ piece_id: p.id }); continue; }
    try {
      const r = await createLink(db, {
        type: 'smart', destination: dest, source: 'youtube', medium: 'organic', campaign: `${dayLocal(posted)}-${slugOf(p.title)}`,
        content: 'yt-desc', term: p.channel_slug || null, placement: 'desc', piece_id: p.id, made_by: 'youtube_auto', name: p.title || null,
      }, { now });
      made.push({ piece_id: p.id, code: r.link.code });
    } catch (err) {
      if (err instanceof LinkError) continue; // the UNIQUE (ws, piece_id, placement) row won a race: nothing new
      throw err;
    }
  }
  return made;
}

// ---- F84 Instagram DM keyword link (ManyChat replies with it) ----
export async function keywordLink(db, keyword, destination, { content = null, now = Date.now() } = {}) {
  const kw = String(keyword || '').trim().toLowerCase();
  if (!/^[a-z0-9_-]{1,40}$/.test(kw)) throw new LinkError('Keyword must be 1-40 characters a-z, 0-9, _ or -');
  const have = await db.prepare("SELECT * FROM tt_links WHERE ws = ? AND keyword = ? AND made_by = 'manychat' AND deleted_at IS NULL").bind(WS, kw).first();
  if (have) return { link: have, url: shortUrl(have) };
  return createLink(db, { type: 'smart', destination, source: 'instagram', medium: 'dm', campaign: kw, content, keyword: kw, made_by: 'manychat', placement: 'dm' }, { now });
}

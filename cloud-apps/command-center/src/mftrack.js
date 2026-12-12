// macframes.io visit tracking (card t_12cd15251a88451a, Jon 12-12: "make sure tracking is set up so we know the source,
// countries, time, everything"). First party only, stored in our own D1 (migrations/0074_mf_tracking.sql):
// - mf_visits: one row per macframes.io page view (server side, src/b2b.js macframesSite) and per jonmac.ai/apply 301 hop
//   (kind 'redirect', never counted as a visit). Source = utm first, then click ids, then referrer (sourceLabel).
// - mf_events: the page beacon (POST macframes.io/api/mf/e, navigator.sendBeacon) plus booked_view and lead from the server.
// - mf_lead_touch: each new lead's first and last touch (side table; b2b_leads is unchanged).
// Cookies (host-only on macframes.io, random ids, nothing personal): mf_vid 1 year, mf_sid 30 min (sliding), mf_team
// (?team=1, a year: Jon's own browsers). No raw IP is stored: team IPs are checked per request and kept only as team = 1.
// Bots (src/trackfilter.js UA lists, prefetch, Cloudflare bot management when present) and team visits are stored flagged
// and left out of Track by default. Logging never slows or breaks a page: ctx.waitUntil, every error swallowed and counted
// in mf_log_errors.
import { isBotUA, CRAWLER_UA_RE, isFakeUA, isPrefetch, hasTeamCookie, isTeamIp, TEAM_REFERRER_RE } from './trackfilter.js';

export const TZ = 'America/Vancouver';
export const MF_EVENT_PATH = '/api/mf/e';
const ORIGIN = 'https://macframes.io';
const YEAR_S = 365 * 24 * 3600;
export const SESSION_S = 30 * 60;
const ID_RE = /^[0-9a-f]{32}$/;
// The beacon: these names only; once-per-session ones are stored once per (session, name, value).
// app_open / app_step (value = the question's step id) / app_end (value = qualified, not_fit_role, not_fit_invest, saved):
// the application popup (card 4164a222). vsl_100: the /go video watched to the end (card 6176a161).
export const EVENTS = new Set(['vsl_play', 'vsl_25', 'vsl_50', 'vsl_75', 'vsl_95', 'vsl_100', 'vsl_unmute', 'form_start', 'form_submit', 'cta_click', 'cal_shown', 'book_click', 'cal_booked', 'out_skool', 'out_whatsapp', 'out_other', 'app_open', 'app_step', 'app_end']);
const ONCE = new Set(['vsl_play', 'vsl_25', 'vsl_50', 'vsl_75', 'vsl_95', 'vsl_100', 'vsl_unmute', 'form_start', 'cal_shown', 'app_open', 'app_step']);
// The /go headline variant (a|b|c) a page view or event belongs to.
export const GO_VARIANT_RE = /^[abc]$/;
export const EVENT_MAX = 60; // per visitor per EVENT_WINDOW_MS
const EVENT_WINDOW_MS = 10 * 60 * 1000;
const EVENT_MAX_BYTES = 2048; // name + value + path + variant + the UTMs and referrer the beacon carries
const VISITOR_TTL_MS = 24 * 3600 * 1000; // an event needs a page view of that visitor within this time

const iso = (ms = Date.now()) => new Date(ms).toISOString();
const clip = (s, n) => { const t = s == null ? '' : String(s).replace(/[\u0000-\u001f\u007f]/g, '').trim(); return t ? t.slice(0, n) : null; };
const newId = () => crypto.randomUUID().replace(/-/g, '');
export function cookieVal(request, name) {
  const m = new RegExp(`(?:^|;\\s*)${name}=([^;]*)`).exec(request.headers.get('Cookie') || '');
  return m ? m[1] : null;
}
const idCookie = (request, name) => { const v = cookieVal(request, name); return v && ID_RE.test(v) ? v : null; };
const setCookie = (name, value, maxAge) => `${name}=${value}; Max-Age=${maxAge}; Path=/; Secure; HttpOnly; SameSite=Lax`;
export function hostOf(u) {
  try { return new URL(String(u)).hostname.toLowerCase().replace(/\.$/, '') || null; } catch { return null; }
}

// ---- source label ----
// utm_source (or utm_medium=email) first, then click ids (fbclid, gclid/wbraid/gbraid, ttclid), then the referrer host.
// Labels: instagram, facebook, youtube, tiktok, google, skool, x, email, whatsapp, direct, other. An utm_source that is
// none of these is kept as typed (lower case, e.g. "qc", "linkedin", "demo"). Instagram links carry fbclid too, so fbclid
// with an Instagram referrer reads as instagram.
const UTM_MAP = [
  ['instagram', /instagram|^ig$/], ['facebook', /facebook|^fb$|^meta$|messenger/], ['youtube', /youtube|^yt$/], ['tiktok', /tiktok|^tt$/],
  ['google', /google|adwords|^gads$/], ['skool', /skool/], ['x', /^x$|twitter|^x\.com$/], ['whatsapp', /whatsapp|^wa$/],
  ['email', /e-?mail|newsletter|mailchimp|convertkit|kit\.com|beehiiv|klaviyo|resend|waitlist/],
];
const REF_MAP = [
  ['instagram', /(^|\.)instagram\.com$/], ['facebook', /(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$/], ['youtube', /(^|\.)(youtube\.com|youtu\.be)$/],
  ['tiktok', /(^|\.)tiktok\.com$/], ['google', /(^|\.)google\.[a-z.]{2,8}$|(^|\.)googleadservices\.com$/], ['skool', /(^|\.)skool\.com$/],
  ['x', /^t\.co$|(^|\.)(x\.com|twitter\.com)$/], ['whatsapp', /^wa\.me$|(^|\.)whatsapp\.(com|net)$/],
  ['email', /^mail\.google\.com$|(^|\.)outlook\.(live|office)\.com$|^mail\.yahoo\.com$|(^|\.)mail\.proton\.me$/],
];
const OWN_HOST = /(^|\.)macframes\.io$/;
export function sourceLabel(v = {}) {
  const us = String(v.utm_source || '').trim().toLowerCase();
  if (us) { const hit = UTM_MAP.find(([, re]) => re.test(us)); return hit ? hit[0] : us.replace(/[^a-z0-9._-]/g, '').slice(0, 40) || 'other'; }
  if (/^e-?mail$|newsletter/i.test(String(v.utm_medium || ''))) return 'email';
  const rh = String(v.referrer_host || '').toLowerCase();
  if (v.fbclid) return /(^|\.)instagram\.com$/.test(rh) ? 'instagram' : 'facebook';
  if (v.gclid || v.wbraid || v.gbraid) return 'google';
  if (v.ttclid) return 'tiktok';
  if (!rh || OWN_HOST.test(rh)) return 'direct';
  const hit = REF_MAP.find(([, re]) => re.test(rh));
  return hit ? hit[0] : 'other';
}

// ---- device, browser, OS from the user agent ----
export function parseUa(ua, mobileHint = '') {
  const s = String(ua || '');
  const tablet = /iPad|Tablet|PlayBook|Silk|Kindle|Android(?!.*Mobile)/i.test(s);
  const phone = !tablet && (/Mobi|iPhone|iPod|Android|Windows Phone/i.test(s) || mobileHint === '?1');
  const os = /iPhone|iPad|iPod/.test(s) ? 'iOS' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows' : /CrOS/.test(s) ? 'ChromeOS'
    : /Mac OS X|Macintosh/.test(s) ? 'macOS' : /Linux/.test(s) ? 'Linux' : 'other';
  const browser = /Instagram/.test(s) ? 'Instagram app' : /FBAN|FBAV|FB_IAB/.test(s) ? 'Facebook app' : /musical_ly|TikTok|BytedanceWebview/i.test(s) ? 'TikTok app'
    : /Edg(A|iOS)?\//.test(s) ? 'Edge' : /OPR\/|Opera/.test(s) ? 'Opera' : /SamsungBrowser/.test(s) ? 'Samsung' : /CriOS|Chrome\//.test(s) ? 'Chrome'
      : /FxiOS|Firefox\//.test(s) ? 'Firefox' : /Safari\//.test(s) ? 'Safari' : 'other';
  return { device: tablet ? 'tablet' : phone ? 'phone' : 'desktop', browser, os };
}

// Bot reason of a request, or null: our UA lists, the edge's fake-UA rules, prefetch, Cloudflare bot management if present.
export function botReason(request) {
  const ua = request.headers.get('User-Agent') || '';
  if (!ua) return 'no_ua';
  if (isBotUA(ua) || CRAWLER_UA_RE.test(ua)) return 'bot_ua';
  if (isFakeUA(ua)) return 'fake_ua';
  const bm = request.cf?.botManagement;
  if (bm && (bm.verifiedBot === true || (typeof bm.score === 'number' && bm.score > 0 && bm.score < 30))) return 'cf_bot';
  if (isPrefetch(request)) return 'prefetch';
  return null;
}
// Team: ?team=1 now, the mf_team cookie (macframes.io) or jm_team (jonmac.ai), a team IP, or a dashboard/Studio referrer.
export function isTeam(request, url) {
  if (url?.searchParams.get('team') === '1') return true;
  if (url?.searchParams.get('team') === '0') return false;
  if (cookieVal(request, 'mf_team') === '1' || hasTeamCookie(request)) return true;
  if (isTeamIp(request.headers.get('CF-Connecting-IP') || '')) return true;
  const ref = String(request.headers.get('Referer') || '').replace(/^https?:\/\//i, '');
  return TEAM_REFERRER_RE.test(ref);
}
const cfStr = (request, k, n = 100) => clip(typeof request.cf?.[k] === 'string' ? request.cf[k] : null, n);

// The visit row for one request (no DB). ids: { vid, sid, newVisitor, newSession }.
export function visitRow(request, url, ids, kind = 'page', nowMs = Date.now()) {
  const sp = url.searchParams;
  const q = url.search.length > 1 ? url.search.slice(1) : '';
  const referrer = clip(request.headers.get('Referer'), 300);
  const referrerHost = referrer ? hostOf(referrer) : null;
  const ua = request.headers.get('User-Agent') || '';
  const u = parseUa(ua, request.headers.get('Sec-CH-UA-Mobile') || '');
  const p = (k, n = 200) => clip(sp.get(k), n);
  const row = {
    at: iso(nowMs), kind, host: url.hostname.replace(/\.$/, '').slice(0, 60), path: url.pathname.slice(0, 200), query: clip(q, 500),
    utm_source: p('utm_source'), utm_medium: p('utm_medium'), utm_campaign: p('utm_campaign'), utm_content: p('utm_content'), utm_term: p('utm_term'),
    fbclid: p('fbclid', 300), gclid: p('gclid', 300) || p('wbraid', 300) || p('gbraid', 300), ttclid: p('ttclid', 300), lead: p('lead', 60), ref: p('ref', 60),
    referrer, referrer_host: referrerHost,
    country: cfStr(request, 'country', 8), region: cfStr(request, 'region'), city: cfStr(request, 'city'), timezone: cfStr(request, 'timezone', 60),
    device: u.device, browser: u.browser, os: u.os, ua: clip(ua, 300),
    visitor_id: ids.vid, session_id: ids.sid, new_visitor: ids.newVisitor ? 1 : 0, new_session: ids.newSession ? 1 : 0,
  };
  row.source = sourceLabel({ ...row, wbraid: sp.get('wbraid'), gbraid: sp.get('gbraid') });
  const reason = botReason(request);
  row.is_bot = reason ? 1 : 0; row.bot_reason = reason; row.team = isTeam(request, url) ? 1 : 0;
  return row;
}
const VISIT_COLS = ['at', 'kind', 'host', 'path', 'query', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid', 'ttclid', 'lead', 'ref',
  'referrer', 'referrer_host', 'source', 'country', 'region', 'city', 'timezone', 'device', 'browser', 'os', 'ua', 'visitor_id', 'session_id', 'new_visitor', 'new_session', 'is_bot', 'bot_reason', 'team', 'variant'];
const insertVisit = (db, row) => db.prepare(`INSERT INTO mf_visits (${VISIT_COLS.join(', ')}) VALUES (${VISIT_COLS.map(() => '?').join(', ')})`).bind(...VISIT_COLS.map((k) => row[k] ?? null)).run();
const insertEvent = (db, e) => db.prepare('INSERT INTO mf_events (at, name, value, path, visitor_id, session_id, is_bot, team) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
  .bind(e.at, e.name, e.value ?? null, e.path ?? null, e.visitor_id ?? null, e.session_id ?? null, e.is_bot ? 1 : 0, e.team ? 1 : 0).run();

// A logging error: counted per UTC day (and logged), never thrown.
export async function countError(env, err) {
  const msg = String(err?.message || err).slice(0, 200);
  console.error('mf tracking', msg);
  try {
    await env?.DB?.prepare('INSERT INTO mf_log_errors (day, n, last_error) VALUES (?, 1, ?) ON CONFLICT (day) DO UPDATE SET n = n + 1, last_error = excluded.last_error')
      .bind(iso().slice(0, 10), msg).run();
  } catch { /* the database itself is down: the console line is all we can keep */ }
}
// Runs a logging promise after the response (ctx.waitUntil), errors swallowed and counted.
function later(ctx, env, fn) {
  let p;
  try { p = Promise.resolve(fn()).catch((err) => countError(env, err)); } catch (err) { p = countError(env, err); }
  try { if (ctx?.waitUntil) ctx.waitUntil(p); } catch { /* no ctx: the promise runs on its own */ }
}

// A macframes.io HTML page response: the visitor/session cookies on it and the visit logged after it is sent. GET only.
// Any error here returns the page unchanged.
export function trackPage(request, env, ctx, url, res, page, extra = {}) {
  if (request.method !== 'GET') return res;
  try {
    const oldVid = idCookie(request, 'mf_vid'); const oldSid = idCookie(request, 'mf_sid');
    const ids = { vid: oldVid || newId(), sid: oldSid || newId(), newVisitor: !oldVid, newSession: !oldSid };
    const h = new Headers(res.headers);
    if (!oldVid) h.append('Set-Cookie', setCookie('mf_vid', ids.vid, YEAR_S));
    h.append('Set-Cookie', setCookie('mf_sid', ids.sid, SESSION_S)); // sliding 30 minutes
    const team = url.searchParams.get('team');
    if (team === '1') h.append('Set-Cookie', setCookie('mf_team', '1', YEAR_S));
    else if (team === '0' && cookieVal(request, 'mf_team')) h.append('Set-Cookie', setCookie('mf_team', '', 0));
    const out = new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
    later(ctx, env, async () => {
      if (!env?.DB) return;
      const row = visitRow(request, url, ids);
      if (GO_VARIANT_RE.test(extra.variant || '')) row.variant = extra.variant;
      await insertVisit(env.DB, row);
      if (page === 'booked') await insertEvent(env.DB, { at: row.at, name: 'booked_view', value: row.lead, path: row.path, visitor_id: ids.vid, session_id: ids.sid, is_bot: row.is_bot, team: row.team });
    });
    return out;
  } catch (err) {
    later(ctx, env, () => countError(env, err));
    return res;
  }
}

// The jonmac.ai/apply* 301 hop (no cookies can be set for macframes.io here): one kind 'redirect' row, never a visit.
export function trackRedirect(request, env, ctx, url) {
  if (request.method !== 'GET') return;
  later(ctx, env, async () => {
    if (!env?.DB) return;
    await insertVisit(env.DB, visitRow(request, url, { vid: null, sid: null, newVisitor: false, newSession: false }, 'redirect'));
  });
}

// ---- POST macframes.io/api/mf/e: { n: name, v?: value, p?: path, x?: /go variant, a?: { utm_*, referrer } }, text/plain (sendBeacon) or JSON ----
const EVENT_ATTR = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
const ejson = (status, body, extra = {}) => new Response(body ? JSON.stringify(body) : null, { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', ...extra } });
export async function mfEventApi(request, env) {
  if (request.method !== 'POST') return ejson(405, { ok: false, error: 'method' }, { Allow: 'POST' });
  // Browsers send Origin on every beacon POST: no Origin or another site's = not our page.
  if (request.headers.get('Origin') !== ORIGIN) return ejson(403, { ok: false, error: 'origin' });
  if (Number(request.headers.get('Content-Length') || 0) > EVENT_MAX_BYTES) return ejson(413, { ok: false, error: 'too_large' });
  let text = '';
  try { text = await request.text(); } catch { return ejson(400, { ok: false, error: 'body' }); }
  if (text.length > EVENT_MAX_BYTES) return ejson(413, { ok: false, error: 'too_large' });
  let b = null;
  try { b = JSON.parse(text); } catch { /* junk */ }
  if (!b || typeof b !== 'object' || Array.isArray(b)) return ejson(400, { ok: false, error: 'invalid_json' });
  const name = String(b.n || '');
  if (!EVENTS.has(name)) return ejson(400, { ok: false, error: 'unknown_event' });
  const vid = idCookie(request, 'mf_vid'); let sid = idCookie(request, 'mf_sid');
  if (!vid) return ejson(400, { ok: false, error: 'no_visitor' });
  const value = clip(b.v, 120);
  const path = typeof b.p === 'string' && /^\/[\w\-/.]{0,99}$/.test(b.p) ? b.p : null;
  const variant = GO_VARIANT_RE.test(String(b.x || '')) ? String(b.x) : null;
  const a = b.a && typeof b.a === 'object' && !Array.isArray(b.a) ? b.a : {};
  const extra = [variant, ...EVENT_ATTR.map((k) => clip(typeof a[k] === 'string' ? a[k] : null, 120)), clip(typeof a.referrer === 'string' ? a.referrer : null, 300)];
  if (!env?.DB) return ejson(204, null);
  let h = {};
  try {
    const now = Date.now();
    // Only a visitor id the server gave out (a stored page view in the last day): a made-up cookie stores nothing, so the
    // per-visitor limit below cannot be dodged with fresh random ids. No session cookie (30 min away): their latest session.
    const seen = await env.DB.prepare("SELECT session_id FROM mf_visits WHERE visitor_id = ? AND kind = 'page' AND at >= ? ORDER BY at DESC LIMIT 1").bind(vid, iso(now - VISITOR_TTL_MS)).first();
    if (!seen) return ejson(400, { ok: false, error: 'unknown_visitor' });
    if (!sid) sid = seen.session_id || null;
    if (sid) h = { 'Set-Cookie': setCookie('mf_sid', sid, SESSION_S) };
    const bot = botReason(request) ? 1 : 0; const team = isTeam(request, null) ? 1 : 0;
    const once = ONCE.has(name) ? ' AND NOT EXISTS (SELECT 1 FROM mf_events WHERE session_id IS ? AND name = ? AND COALESCE(value, \'\') = ?)' : '';
    const args = [iso(now), name, value, path, vid, sid, bot, team, ...extra, vid, iso(now - EVENT_WINDOW_MS), EVENT_MAX, ...(once ? [sid, name, value || ''] : [])];
    const r = await env.DB.prepare(`INSERT INTO mf_events (at, name, value, path, visitor_id, session_id, is_bot, team, variant, ${EVENT_ATTR.join(', ')}, referrer) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE (SELECT COUNT(*) FROM mf_events WHERE visitor_id = ? AND at >= ?) < ?${once}`).bind(...args).run();
    if (!r?.meta?.changes && !once) return ejson(429, { ok: false, error: 'rate_limited' }, h);
  } catch (err) { await countError(env, err); }
  return ejson(204, null, h);
}

// ---- the lead's first and last touch (src/b2b.js applyApi, after the lead row is in). Never throws. ----
const TOUCH = ['at', 'source', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid', 'ttclid', 'landing', 'referrer_host'];
const touchOf = (v) => v && { ...v, landing: v.landing ?? clip(`${v.path || ''}${v.query ? `?${v.query}` : ''}`, 300) };
export async function mfLeadTouch(env, request, leadId, nowIso, attr = {}) {
  try {
    const db = env?.DB; if (!db) return;
    const vid = idCookie(request, 'mf_vid'); const sid = idCookie(request, 'mf_sid');
    let first = null; let last = null; let visits = 0;
    if (vid) {
      first = await db.prepare("SELECT * FROM mf_visits WHERE visitor_id = ? AND kind = 'page' ORDER BY at, id LIMIT 1").bind(vid).first();
      last = await db.prepare("SELECT * FROM mf_visits WHERE visitor_id = ? AND kind = 'page' AND new_session = 1 ORDER BY at DESC, id DESC LIMIT 1").bind(vid).first();
      visits = (await db.prepare("SELECT COUNT(*) AS n FROM mf_visits WHERE visitor_id = ? AND kind = 'page' AND new_session = 1").bind(vid).first())?.n || 0;
    }
    // No stored visit (cookies blocked, logging failed): the form's own attribution, as the lead row has it.
    const landing = clip(attr.landing, 300); let lq = null;
    try { lq = landing ? new URL(landing, ORIGIN).searchParams : null; } catch { lq = null; }
    const fallback = { at: nowIso, utm_source: attr.utm_source, utm_medium: attr.utm_medium, utm_campaign: attr.utm_campaign, utm_content: attr.utm_content, utm_term: attr.utm_term,
      fbclid: clip(lq?.get('fbclid'), 300), gclid: clip(lq?.get('gclid'), 300), ttclid: clip(lq?.get('ttclid'), 300), landing, referrer_host: attr.referrer ? hostOf(attr.referrer) : null };
    fallback.source = sourceLabel(fallback);
    const f = touchOf(first) || fallback; const l = touchOf(last) || touchOf(first) || fallback;
    const cols = ['lead_id', 'created_at', 'visitor_id', 'session_id', 'country', 'region', 'city', 'visits', ...TOUCH.map((k) => `first_${k}`), ...TOUCH.map((k) => `last_${k}`)];
    const vals = [leadId, nowIso, vid, sid, cfStr(request, 'country', 8), cfStr(request, 'region'), cfStr(request, 'city'), visits, ...TOUCH.map((k) => f[k] ?? null), ...TOUCH.map((k) => l[k] ?? null)];
    await db.prepare(`INSERT OR IGNORE INTO mf_lead_touch (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...vals).run();
    if (vid) await insertEvent(db, { at: nowIso, name: 'lead', value: leadId, path: '/', visitor_id: vid, session_id: sid, is_bot: botReason(request) ? 1 : 0, team: isTeam(request, null) ? 1 : 0 });
  } catch (err) { await countError(env, err); }
}

// ---- Track: the macframes.io section (GET /dashboard/api/track2/macframes, src/trackv2_api.js) ----
const partsFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' });
export function kelowna(at) {
  const p = Object.fromEntries(partsFmt.formatToParts(new Date(at)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, minute: p.minute, weekday: p.weekday, time: `${p.year}-${p.month}-${p.day} ${String(Number(p.hour) % 24).padStart(2, '0')}:${p.minute}` };
}
export const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const byAt = (a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : (a.id || 0) - (b.id || 0));
const addDay = (ymd, n) => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const pctOf = (n, d) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);
export const FUNNEL = [['visitors', 'Visitors'], ['vsl_play', 'Played the video'], ['vsl_50', 'Watched half'], ['form_start', 'Started the form'], ['lead', 'Became a lead'], ['booked', 'Booked a call']];

// data: { visits, events, leads } (rows as stored; leads: { lead_id, visitor_id, created_at, booked_at, is_test }).
// opts: { from, to (Kelowna YYYY-MM-DD, for the daily axis), source, bots, team }. A visit = a session (its first page).
export function mfAggregate(data = {}, opts = {}) {
  const keep = (r) => !Number(r.is_test) && (opts.bots || !Number(r.is_bot)) && (opts.team || !Number(r.team));
  const allPages = (data.visits || []).filter((r) => (r.kind || 'page') === 'page' && !Number(r.is_test)).sort(byAt);
  const sessions = new Map();
  for (const r of allPages) {
    const k = r.session_id || `v${r.id}`;
    if (!sessions.has(k)) sessions.set(k, { id: k, entry: r, pages: [] });
    sessions.get(k).pages.push(r);
  }
  const excluded = { bots: 0, team: 0 };
  for (const s of sessions.values()) { if (Number(s.entry.is_bot)) excluded.bots++; else if (Number(s.entry.team)) excluded.team++; }
  let list = [...sessions.values()].filter((s) => keep(s.entry));
  const sources = [...new Set(list.map((s) => s.entry.source || 'direct'))].sort();
  if (opts.source) list = list.filter((s) => (s.entry.source || 'direct') === opts.source);
  const sids = new Set(list.map((s) => s.id));
  const visitors = new Set(list.map((s) => s.entry.visitor_id).filter(Boolean));
  const events = (data.events || []).filter((e) => sids.has(e.session_id) && !Number(e.is_test)).sort(byAt);
  const evBy = new Map();
  for (const e of events) { if (!evBy.has(e.session_id)) evBy.set(e.session_id, []); evBy.get(e.session_id).push(e); }
  const leads = (data.leads || []).filter((l) => !Number(l.is_test) && visitors.has(l.visitor_id));
  const leadVisitors = new Set(leads.map((l) => l.visitor_id));
  // A lead counts for the source/campaign/country/device of the visitor's session it came in (latest one started before it).
  const leadSession = (l) => {
    const mine = list.filter((s) => s.entry.visitor_id === l.visitor_id);
    return mine.filter((s) => s.entry.at <= l.created_at).pop() || mine[0];
  };
  const leadsBySession = new Map();
  for (const l of leads) { const s = leadSession(l); if (s) leadsBySession.set(s.id, (leadsBySession.get(s.id) || 0) + 1); }
  const booked = new Set();
  for (const s of list) {
    if (s.pages.some((p) => /^\/booked\/?$/.test(p.path || ''))) booked.add(s.entry.visitor_id);
    if ((evBy.get(s.id) || []).some((e) => e.name === 'cal_booked')) booked.add(s.entry.visitor_id);
  }
  for (const l of leads) if (l.booked_at) booked.add(l.visitor_id);
  booked.delete(undefined); booked.delete(null);

  for (const s of list) s.k = kelowna(s.entry.at);
  const group = (keyOf, top = 0) => {
    const m = new Map();
    for (const s of list) {
      const k = keyOf(s.entry);
      const g = m.get(k) || { key: k, visits: 0, v: new Set(), leads: 0 };
      g.visits++; if (s.entry.visitor_id) g.v.add(s.entry.visitor_id); g.leads += leadsBySession.get(s.id) || 0;
      m.set(k, g);
    }
    const out = [...m.values()].map((g) => ({ key: g.key, visits: g.visits, visitors: g.v.size, leads: g.leads }))
      .sort((a, b) => b.visits - a.visits || (a.key < b.key ? -1 : 1));
    return top ? out.slice(0, top) : out;
  };
  // Daily, Kelowna days, from..to (empty days as 0).
  const dayMap = new Map();
  for (const s of list) { const d = dayMap.get(s.k.date) || { visits: 0, v: new Set() }; d.visits++; if (s.entry.visitor_id) d.v.add(s.entry.visitor_id); dayMap.set(s.k.date, d); }
  const dates = [...dayMap.keys()].sort();
  const from = opts.from || dates[0]; const to = opts.to || dates[dates.length - 1];
  const daily = [];
  if (from && to) for (let d = from, i = 0; d <= to && i < 4000; d = addDay(d, 1), i++) { const x = dayMap.get(d); daily.push({ date: d, visits: x?.visits || 0, visitors: x?.v.size || 0 }); }
  const byHour = Array(24).fill(0);
  const byWd = WEEKDAYS.map((d) => ({ day: d, visits: 0 }));
  for (const s of list) { byHour[s.k.hour]++; const i = WEEKDAYS.indexOf(s.k.weekday); if (i >= 0) byWd[i].visits++; }
  // Funnel: distinct visitors that reached each step in the range.
  const withEvent = (name, val) => new Set(events.filter((e) => e.name === name && (!val || !e.value || e.value === val)).map((e) => e.visitor_id).filter((v) => visitors.has(v)));
  const steps = { visitors: visitors.size, vsl_play: withEvent('vsl_play', 'hero').size, vsl_50: withEvent('vsl_50', 'hero').size, form_start: withEvent('form_start').size, lead: leadVisitors.size, booked: booked.size };
  const funnel = FUNNEL.map(([key, label], i) => ({ key, label, n: steps[key], rate: i ? pctOf(steps[key], steps[FUNNEL[i - 1][0]]) : null, of_first: i ? pctOf(steps[key], steps.visitors) : null }));
  const recent = [...list].sort((a, b) => byAt(b.entry, a.entry)).slice(0, 50).map((s) => {
    const e = s.entry;
    return { session_id: s.id, at: e.at, time: s.k.time, source: e.source || 'direct', campaign: e.utm_campaign || null, country: e.country || null, city: e.city || null,
      device: e.device || null, browser: e.browser || null, os: e.os || null, pages: s.pages.map((p) => p.path), events: (evBy.get(s.id) || []).map((x) => x.name),
      lead: leadVisitors.has(e.visitor_id), new_visitor: !!Number(e.new_visitor), is_bot: !!Number(e.is_bot), team: !!Number(e.team) };
  });
  const pageviews = list.reduce((a, s) => a + s.pages.length, 0);
  return {
    tz: TZ, sources, excluded, filters: { source: opts.source || '', bots: !!opts.bots, team: !!opts.team },
    totals: { visits: list.length, visitors: visitors.size, pageviews, new_visitors: list.filter((s) => Number(s.entry.new_visitor)).length, leads: leads.length, booked: booked.size },
    daily, by_source: group((e) => e.source || 'direct'), by_campaign: group((e) => e.utm_campaign || '(no campaign)'),
    by_country: group((e) => e.country || '??', 15), by_device: group((e) => e.device || 'unknown'), by_hour: byHour, by_weekday: byWd, funnel, recent,
  };
}

const ROW_CAP = 50000;
// range: src/trackv2_api.js parseRange ({ from, to, fromUtc, toUtc }); sp: source, bots=1, team=1.
export async function mfTrackView(db, sp, range) {
  const opts = { from: range.from, to: range.to, source: clip(sp.get('source'), 40) || '', bots: sp.get('bots') === '1', team: sp.get('team') === '1' };
  const lo = range.fromUtc || ''; const hi = range.toUtc;
  // Newest first, so a range over the row cap drops the oldest rows (and says so: capped), never the latest.
  try {
    // Leads: not the half-finished applications (stage Started, popup card 4164a222).
    const [v, e, l, err] = await Promise.all([
      db.prepare(`SELECT id, at, kind, path, source, utm_campaign, country, city, device, browser, os, visitor_id, session_id, new_visitor, new_session, is_bot, team, is_test
        FROM mf_visits WHERE at >= ? AND at < ? ORDER BY at DESC LIMIT ${ROW_CAP}`).bind(lo, hi).all(),
      db.prepare(`SELECT id, at, name, value, visitor_id, session_id, is_bot, team, is_test FROM mf_events WHERE at >= ? AND at < ? ORDER BY at DESC LIMIT ${ROW_CAP * 2}`).bind(lo, hi).all(),
      db.prepare(`SELECT t.lead_id, t.visitor_id, t.created_at, l.booked_at, COALESCE(l.is_test, 0) AS is_test FROM mf_lead_touch t LEFT JOIN b2b_leads l ON l.id = t.lead_id
        WHERE t.created_at >= ? AND t.created_at < ? AND COALESCE(l.stage, '') <> 'Started'`).bind(lo, hi).all(),
      db.prepare('SELECT COALESCE(SUM(n), 0) AS n FROM mf_log_errors WHERE day >= ? AND day <= ?').bind(lo.slice(0, 10), hi.slice(0, 10)).first().catch(() => null),
    ]);
    const out = mfAggregate({ visits: v.results || [], events: e.results || [], leads: l.results || [] }, opts);
    return { ok: true, range: { range: range.range, from: range.from, to: range.to }, ...out, log_errors: err?.n || 0, capped: (v.results || []).length >= ROW_CAP };
  } catch (err) {
    console.error('mf track view', String(err?.message || err).slice(0, 160));
    return { ok: true, range: { range: range.range, from: range.from, to: range.to }, ...mfAggregate({}, opts), note: 'No macframes.io visit data yet (the tracking tables are not in this database).' };
  }
}

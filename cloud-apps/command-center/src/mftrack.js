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
import { isBotUA, CRAWLER_UA_RE, isFakeUA, isPrefetch, hasTeamCookie, isTeamIp, TEAM_REFERRER_RE, clickFilter } from './trackfilter.js';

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
// The /go headline variant (a|b|c, or d: the default on /go and on the root) a page view or event belongs to.
export const GO_VARIANT_RE = /^[abcd]$/;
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
  row.word = wordOfLanding(row.path, sp);
  const reason = botReason(request);
  row.is_bot = reason ? 1 : 0; row.bot_reason = reason; row.team = isTeam(request, url) ? 1 : 0;
  return row;
}
// The video word of a landing: ?v=<word> on the root page (where macframes.io/<word> sends people, src/mfwords.js). On /go
// ?v= is the headline variant, so only the root counts.
const WORD_RE = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/;
export function wordOfLanding(path, sp) {
  if (path !== '/') return null;
  const w = String(sp?.get('v') || '').trim().toLowerCase();
  return WORD_RE.test(w) ? w : null;
}
const VISIT_COLS = ['at', 'kind', 'host', 'path', 'query', 'utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'fbclid', 'gclid', 'ttclid', 'lead', 'ref',
  'referrer', 'referrer_host', 'source', 'country', 'region', 'city', 'timezone', 'device', 'browser', 'os', 'ua', 'visitor_id', 'session_id', 'new_visitor', 'new_session', 'is_bot', 'bot_reason', 'team', 'variant', 'word'];
const putVisit = (db, row, cols) => db.prepare(`INSERT INTO mf_visits (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).bind(...cols.map((k) => row[k] ?? null)).run();
// Before migration 0080 (no word column) the row without the word.
const insertVisit = (db, row) => putVisit(db, row, VISIT_COLS).catch((err) => { if (!NO_WORD_COL.test(String(err?.message || err))) throw err; return putVisit(db, row, VISIT_COLS.filter((k) => k !== 'word')); });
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
      if (page === 'booked' || (page === 'prep' && url.searchParams.get('booked') === '1')) await insertEvent(env.DB, { at: row.at, name: 'booked_view', value: row.lead, path: row.path, visitor_id: ids.vid, session_id: ids.sid, is_bot: row.is_bot, team: row.team });
    });
    return out;
  } catch (err) {
    later(ctx, env, () => countError(env, err));
    return res;
  }
}

// The jonmac.ai/apply* 301 hop (no cookies can be set for macframes.io here) and the macframes.io/pay|plan 302 to Commas
// (src/b2b.js MF_CHECKOUTS, host macframes.io, path /pay or /plan): one kind 'redirect' row, never a visit.
export function trackRedirect(request, env, ctx, url) {
  if (request.method !== 'GET') return;
  later(ctx, env, async () => {
    if (!env?.DB) return;
    await insertVisit(env.DB, visitRow(request, url, { vid: null, sid: null, newVisitor: false, newSession: false }, 'redirect'));
  });
}

// ---- POST macframes.io/api/mf/e: { n: name, v?: value, p?: path, x?: /go variant, a?: { utm_*, referrer } }, text/plain (sendBeacon) or JSON ----
// Video progress steps of one video can only happen in this order. The page sends each as its own beacon, so a jump past
// 25% and 50% in one instant sends two at once; they reach the server in parallel and were stamped a few ms apart in
// either order (prod 12-12: 50% at .470, 25% at .475). The stored time is kept in step order instead: a step is stamped
// at least 1 ms after the latest earlier step of the same video and visit already stored, and at least 1 ms before the
// earliest later one. One INSERT ... SELECT, so D1 runs it atomically against the other beacon's row.
const PROGRESS = ['vsl_play', 'vsl_25', 'vsl_50', 'vsl_75', 'vsl_95', 'vsl_100'];
const ISO_FMT = "'%Y-%m-%dT%H:%M:%fZ'";
function stepAt(name, sid, value, nowIso) {
  const r = PROGRESS.indexOf(name);
  if (r < 0 || !sid) return { sql: '?', args: [nowIso] };
  const lower = PROGRESS.slice(0, r); const higher = PROGRESS.slice(r + 1);
  const q = (agg, names) => `(SELECT ${agg}(at) FROM mf_events WHERE session_id = ? AND COALESCE(value, '') = ? AND name IN (${names.map((n) => `'${n}'`).join(', ')}))`;
  const parts = []; const args = [];
  if (lower.length) { parts.push(`WHEN ${q('MAX', lower)} >= ? THEN strftime(${ISO_FMT}, julianday(${q('MAX', lower)}) + 1.0 / 86400000)`); args.push(sid, value || '', nowIso, sid, value || ''); }
  if (higher.length) { parts.push(`WHEN ${q('MIN', higher)} <= ? THEN strftime(${ISO_FMT}, julianday(${q('MIN', higher)}) - 1.0 / 86400000)`); args.push(sid, value || '', nowIso, sid, value || ''); }
  return { sql: `CASE ${parts.join(' ')} ELSE ? END`, args: [...args, nowIso] };
}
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
  if (name === 'time') return mfTimeBeat(request, env, b);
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
    const st = stepAt(name, sid, value, iso(now));
    const args = [...st.args, name, value, path, vid, sid, bot, team, ...extra, vid, iso(now - EVENT_WINDOW_MS), EVENT_MAX, ...(once ? [sid, name, value || ''] : [])];
    const r = await env.DB.prepare(`INSERT INTO mf_events (at, name, value, path, visitor_id, session_id, is_bot, team, variant, ${EVENT_ATTR.join(', ')}, referrer) SELECT ${st.sql}, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
      WHERE (SELECT COUNT(*) FROM mf_events WHERE visitor_id = ? AND at >= ?) < ?${once}`).bind(...args).run();
    if (!r?.meta?.changes && !once) return ejson(429, { ok: false, error: 'rate_limited' }, h);
  } catch (err) { await countError(env, err); }
  return ejson(204, null, h);
}

// ---- time on site: { n: 'time', pv: page-view id (32 hex, made by the page), ms: visible time so far, p?: path } ----
// The page (src/b2b_pages.js TIME_JS) counts only while the tab is visible and sends the running total about every 15 s
// and once more when the tab is hidden or closed. Stored per page view in mf_time (migrations/0077_mf_time.sql), a
// total that only goes up, capped at 60 minutes. Same checks as the events (origin, size, a visitor the server gave
// out) plus:
// - refused (400, nothing stored): junk, a total smaller than the stored one, a total longer than the visit so far (its
//   first page view + a little clock slack), another visitor's page view;
// - a jump bigger than the time since the last stored beat (+ slack) is cut to that (a late beat costs a few seconds,
//   then the next beats catch up); a page view's first total is at most FIRST_MAX (the first beat is due at about 3 s visible, then every 15 s);
// - a page view takes at most one write a second and BEATS_MAX writes; a visitor starts at most EVENT_MAX page views a window.
export const TIME_CAP_MS = 60 * 60 * 1000;
const TIME_SLACK_MS = 2000;
const FIRST_MAX_MS = 20000;
const BEATS_MAX = 400; // 60 min of 15 s heartbeats is 240, plus hide/show sends
async function mfTimeBeat(request, env, b) {
  const pv = typeof b.pv === 'string' && ID_RE.test(b.pv) ? b.pv : null;
  const raw = typeof b.ms === 'number' ? b.ms : NaN;
  if (!pv || !Number.isFinite(raw) || raw < 0) return ejson(400, { ok: false, error: 'bad_time' });
  const ms = Math.min(Math.round(raw), TIME_CAP_MS);
  const vid = idCookie(request, 'mf_vid'); let sid = idCookie(request, 'mf_sid');
  if (!vid) return ejson(400, { ok: false, error: 'no_visitor' });
  const path = typeof b.p === 'string' && /^\/[\w\-/.]{0,99}$/.test(b.p) ? b.p : null;
  if (!env?.DB) return ejson(204, null);
  let h = {};
  try {
    const db = env.DB; const now = Date.now();
    const seen = await db.prepare("SELECT session_id FROM mf_visits WHERE visitor_id = ? AND kind = 'page' AND at >= ? ORDER BY at DESC LIMIT 1").bind(vid, iso(now - VISITOR_TTL_MS)).first();
    if (!seen) return ejson(400, { ok: false, error: 'unknown_visitor' });
    if (!sid) sid = seen.session_id || null;
    if (sid) h = { 'Set-Cookie': setCookie('mf_sid', sid, SESSION_S) };
    const old = await db.prepare('SELECT visitor_id, session_id, active_ms, updated_at, beats FROM mf_time WHERE pv_id = ?').bind(pv).first();
    if (old && old.visitor_id !== vid) return ejson(400, { ok: false, error: 'not_yours' }, h);
    const was = Number(old?.active_ms) || 0;
    if (old && ms === was) return ejson(204, null, h);
    if (old && ms < was) return ejson(400, { ok: false, error: 'backwards' }, h);
    // The visit (session) this page view belongs to started at its first page view: visible time cannot be longer.
    const vsid = old?.session_id || sid;
    const start = await db.prepare("SELECT MIN(at) AS t FROM mf_visits WHERE visitor_id = ? AND session_id IS ? AND kind = 'page'").bind(vid, vsid).first();
    const t0 = Date.parse(start?.t || '');
    if (!Number.isFinite(t0) || ms > now - t0 + TIME_SLACK_MS) return ejson(400, { ok: false, error: 'too_big' }, h);
    if (old) {
      const since = now - (Date.parse(old.updated_at) || now);
      if (since < 1000 || Number(old.beats) >= BEATS_MAX) return ejson(429, { ok: false, error: 'rate_limited' }, h);
      const keep = Math.min(ms, was + since + Math.min(TIME_SLACK_MS, since / 5)); // slack grows with the gap: no gain from fast writes
      await db.prepare('UPDATE mf_time SET active_ms = ?, updated_at = ?, beats = beats + 1 WHERE pv_id = ? AND visitor_id = ? AND active_ms < ?').bind(keep, iso(now), pv, vid, keep).run();
    } else {
      const r = await db.prepare(`INSERT INTO mf_time (pv_id, visitor_id, session_id, path, started_at, updated_at, active_ms) SELECT ?, ?, ?, ?, ?, ?, ?
        WHERE (SELECT COUNT(*) FROM mf_time WHERE visitor_id = ? AND started_at >= ?) < ? ON CONFLICT (pv_id) DO NOTHING`)
        .bind(pv, vid, vsid, path, iso(now), iso(now), Math.min(ms, FIRST_MAX_MS), vid, iso(now - EVENT_WINDOW_MS), EVENT_MAX).run();
      // no row written: the per-visitor limit, or the same page view's other first beat won a race (then all is fine)
      if (!r?.meta?.changes && !(await db.prepare('SELECT 1 AS x FROM mf_time WHERE pv_id = ? AND visitor_id = ?').bind(pv, vid).first())) return ejson(429, { ok: false, error: 'rate_limited' }, h);
    }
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
    let first = null; let last = null; let visits = 0; let firstWord = null;
    if (vid) {
      first = await db.prepare("SELECT * FROM mf_visits WHERE visitor_id = ? AND kind = 'page' ORDER BY at, id LIMIT 1").bind(vid).first();
      last = await db.prepare("SELECT * FROM mf_visits WHERE visitor_id = ? AND kind = 'page' AND new_session = 1 ORDER BY at DESC, id DESC LIMIT 1").bind(vid).first();
      visits = (await db.prepare("SELECT COUNT(*) AS n FROM mf_visits WHERE visitor_id = ? AND kind = 'page' AND new_session = 1").bind(vid).first())?.n || 0;
      // The first word: the visitor's earliest page view that came with one (macframes.io/<word>), even after a direct visit.
      try { firstWord = (await db.prepare("SELECT word FROM mf_visits WHERE visitor_id = ? AND kind = 'page' AND word IS NOT NULL ORDER BY at, id LIMIT 1").bind(vid).first())?.word || null; } catch { /* before migration 0080 */ }
    }
    // No stored visit (cookies blocked, logging failed): the form's own attribution, as the lead row has it.
    const landing = clip(attr.landing, 300); let lq = null;
    try { lq = landing ? new URL(landing, ORIGIN).searchParams : null; } catch { lq = null; }
    const fallback = { at: nowIso, utm_source: attr.utm_source, utm_medium: attr.utm_medium, utm_campaign: attr.utm_campaign, utm_content: attr.utm_content, utm_term: attr.utm_term,
      fbclid: clip(lq?.get('fbclid'), 300), gclid: clip(lq?.get('gclid'), 300), ttclid: clip(lq?.get('ttclid'), 300), landing, referrer_host: attr.referrer ? hostOf(attr.referrer) : null };
    fallback.source = sourceLabel(fallback);
    fallback.word = lq ? wordOfLanding(new URL(landing, ORIGIN).pathname, lq) : null;
    const f = touchOf(first) || fallback; const l = touchOf(last) || touchOf(first) || fallback;
    const cols = ['lead_id', 'created_at', 'visitor_id', 'session_id', 'country', 'region', 'city', 'visits', ...TOUCH.map((k) => `first_${k}`), ...TOUCH.map((k) => `last_${k}`)];
    const vals = [leadId, nowIso, vid, sid, cfStr(request, 'country', 8), cfStr(request, 'region'), cfStr(request, 'city'), visits, ...TOUCH.map((k) => f[k] ?? null), ...TOUCH.map((k) => l[k] ?? null)];
    const wcols = ['first_word', 'last_word']; const wvals = [firstWord || fallback.word || null, l.word ?? null];
    const put = (c, v) => db.prepare(`INSERT OR IGNORE INTO mf_lead_touch (${c.join(', ')}) VALUES (${c.map(() => '?').join(', ')})`).bind(...v).run();
    await put([...cols, ...wcols], [...vals, ...wvals]).catch((err) => { if (!NO_WORD_COL.test(String(err?.message || err))) throw err; return put(cols, vals); }); // before migration 0080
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
// Video steps of one video, in the order they can only happen. Two beacons sent in the same instant (a jump past 25% and
// 50% at once) reach the server in parallel and can be stamped a few ms apart in either order (prod 12-12: 50% at .470,
// 25% at .475), so the visit's list keeps every event at its time but puts these back in this order among themselves.
export const VIDEO_STEPS = ['vsl_play', 'vsl_unmute', 'vsl_25', 'vsl_50', 'vsl_75', 'vsl_95', 'vsl_100'];
export function orderEvents(list) {
  const out = [...list].sort(byAt);
  const slots = new Map(); // video (value) -> positions of its steps
  out.forEach((e, i) => { if (VIDEO_STEPS.includes(e.name)) { const k = e.value || ''; if (!slots.has(k)) slots.set(k, []); slots.get(k).push(i); } });
  for (const pos of slots.values()) {
    const steps = pos.map((i) => out[i]).sort((a, b) => VIDEO_STEPS.indexOf(a.name) - VIDEO_STEPS.indexOf(b.name) || byAt(a, b));
    pos.forEach((i, j) => { out[i] = steps[j]; });
  }
  return out;
}
// Time on site buckets (upper bound in ms, exclusive).
export const TIME_BUCKETS = [['0-10 s', 10000], ['10-30 s', 30000], ['30 s-1 min', 60000], ['1-3 min', 180000], ['3-10 min', 600000], ['10 min+', Infinity]];
const avgOf = (xs) => (xs.length ? Math.round(xs.reduce((a, x) => a + x, 0) / xs.length) : null);
const medianOf = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2); };
export const FUNNEL = [['visitors', 'Visitors'], ['vsl_play', 'Played the video'], ['vsl_50', 'Watched half'], ['form_start', 'Started the form'], ['lead', 'Became a lead'], ['booked', 'Booked a call']];

// Booked (card t_53249e10f15642c0, Jon 12-12: "leads is just filling out the form and Booked is they scheduled a call"):
// only a real Cal.com booking, i.e. the signed Cal.com webhook (src/b2b.js webhookRoute -> b2b_bookings, one row per booking
// uid, matched to the lead by metadata lead_id or email). A /booked page view, its refresh, a Cal.com click or the page's own
// cal_booked beacon is not a booking. Per lead: 'booked' = at least one live booking (status 'booked'; a reschedule keeps the
// call live, so one call counts once), booked_at = when the first live call was booked; 'cancelled' = every booking of the
// lead was cancelled. Test bookings never count. rows: b2b_bookings { lead_id, uid, chain_uid, status, booked_at, is_test }.
export function bookingByLead(rows = []) {
  const chains = new Map();
  for (const b of rows) {
    if (Number(b.is_test) || !b.lead_id) continue;
    const k = `${b.lead_id}|${b.chain_uid || b.uid}`;
    const c = chains.get(k) || { lead_id: b.lead_id, live: false, at: null, confirmed: false };
    if (b.status === 'booked') { c.live = true; if (b.confirmed_at) c.confirmed = true; }
    if (b.booked_at && (!c.at || b.booked_at < c.at)) c.at = b.booked_at;
    chains.set(k, c);
  }
  const out = new Map();
  for (const c of chains.values()) {
    const o = out.get(c.lead_id) || { status: 'cancelled', booked_at: null, first_at: null, confirmed: false };
    if (c.at && (!o.first_at || c.at < o.first_at)) o.first_at = c.at;
    if (c.live) { o.status = 'booked'; if (c.confirmed) o.confirmed = true; if (c.at && (!o.booked_at || c.at < o.booked_at)) o.booked_at = c.at; }
    out.set(c.lead_id, o);
  }
  for (const o of out.values()) if (o.status === 'cancelled') o.booked_at = o.first_at;
  return out;
}

// data: { visits, events, leads, bookings, times, time_since } (rows as stored; leads: mf_lead_touch { lead_id, visitor_id,
// created_at, is_test }; bookings: see bookingByLead; times: mf_time { session_id, active_ms }; time_since: when time counting started (the first mf_time row)).
// A visit's time on site = the sum of its page views' visible time; null ("no data") for a visit with no time row, at any
// date. opts: { from, to (Kelowna YYYY-MM-DD, for the daily axis), source, bots, team }. A visit = a session (its first page).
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
  const pre = list; // before Track's filter: a lead's own visit is looked up here
  if (opts.visitIn) list = list.filter((s) => opts.visitIn(s.entry)); // Track's Platform / Account filter (src/trackv2_api.js mfScope)
  const sids = new Set(list.map((s) => s.id));
  const visitors = new Set(list.map((s) => s.entry.visitor_id).filter(Boolean));
  const events = (data.events || []).filter((e) => sids.has(e.session_id) && !Number(e.is_test)).sort(byAt);
  const evBy = new Map();
  for (const e of events) { if (!evBy.has(e.session_id)) evBy.set(e.session_id, []); evBy.get(e.session_id).push(e); }
  for (const [k, v] of evBy) evBy.set(k, orderEvents(v));
  const timeBy = new Map();
  for (const t of data.times || []) if (sids.has(t.session_id)) timeBy.set(t.session_id, (timeBy.get(t.session_id) || 0) + Math.max(0, Math.min(Number(t.active_ms) || 0, TIME_CAP_MS)));
  const since = data.time_since || null;
  // No time row = no time ("no data") at any date, and left out of every time stat (QC 12-12: such visits read 0s and
  // pulled the average to 0). A stored 0 ms beat is data.
  for (const s of list) s.ms = timeBy.has(s.id) ? timeBy.get(s.id) : null;
  const timed = (ss) => ss.map((s) => s.ms).filter((x) => x != null);
  // With Track's filter a lead is in it by its own visit (the latest started before it) and its first word, so it counts
  // under one channel only and channels never add up to more than their platform.
  const ownVisit = (l, ss) => { const mine = ss.filter((s) => s.entry.visitor_id === l.visitor_id); return mine.filter((s) => s.entry.at <= l.created_at).pop() || mine[0]; };
  const leadIn = (l) => { if (!opts.visitIn) return visitors.has(l.visitor_id); const s = ownVisit(l, pre); return !!s && opts.visitIn({ ...s.entry, word: l.first_word || s.entry.word || null }); };
  const leads = (data.leads || []).filter((l) => !Number(l.is_test) && leadIn(l)).map((l) => ({ ...l }));
  const leadVisitors = new Set(leads.map((l) => l.visitor_id));
  // A lead counts for the source/campaign/country/device of the visitor's session it came in (latest one started before it).
  const leadSession = (l) => {
    const mine = list.filter((s) => s.entry.visitor_id === l.visitor_id);
    return mine.filter((s) => s.entry.at <= l.created_at).pop() || mine[0];
  };
  const leadsBySession = new Map();
  for (const l of leads) { l.session = leadSession(l); if (l.session) leadsBySession.set(l.session.id, (leadsBySession.get(l.session.id) || 0) + 1); }
  const bk = bookingByLead(data.bookings || []);
  for (const l of leads) { const b = bk.get(l.lead_id); l.bk = b ? b.status : null; l.bk_at = b ? b.booked_at : null; l.bk_ok = !!b?.confirmed; }
  const bookedLeads = leads.filter((l) => l.bk === 'booked');
  const booked = new Set(bookedLeads.map((l) => l.visitor_id));
  const bookedBySession = new Map();
  for (const l of bookedLeads) if (l.session) bookedBySession.set(l.session.id, (bookedBySession.get(l.session.id) || 0) + 1);
  // A visit row shows the visitor's booking (their first live call; else a cancelled one).
  const bookOfVisitor = new Map();
  for (const l of leads) {
    if (!l.bk) continue;
    const o = bookOfVisitor.get(l.visitor_id);
    if (!o || (o.bk !== 'booked' && l.bk === 'booked') || (o.bk === l.bk && l.bk_at && l.bk_at < o.bk_at)) bookOfVisitor.set(l.visitor_id, l);
  }

  for (const s of list) s.k = kelowna(s.entry.at);
  const group = (keyOf, top = 0) => {
    const m = new Map();
    for (const s of list) {
      const k = keyOf(s.entry);
      const g = m.get(k) || { key: k, visits: 0, v: new Set(), leads: 0, booked: 0, t: [] };
      g.visits++; if (s.entry.visitor_id) g.v.add(s.entry.visitor_id); g.leads += leadsBySession.get(s.id) || 0; g.booked += bookedBySession.get(s.id) || 0; if (s.ms != null) g.t.push(s.ms);
      m.set(k, g);
    }
    const out = [...m.values()].map((g) => ({ key: g.key, visits: g.visits, visitors: g.v.size, leads: g.leads, booked: g.booked, timed: g.t.length, avg_ms: avgOf(g.t), median_ms: medianOf(g.t) }))
      .sort((a, b) => b.visits - a.visits || (a.key < b.key ? -1 : 1));
    return top ? out.slice(0, top) : out;
  };
  // Daily, Kelowna days, from..to (empty days as 0).
  const dayMap = new Map();
  for (const s of list) { const d = dayMap.get(s.k.date) || { visits: 0, v: new Set(), t: [] }; d.visits++; if (s.entry.visitor_id) d.v.add(s.entry.visitor_id); if (s.ms != null) d.t.push(s.ms); dayMap.set(s.k.date, d); }
  const leadDay = new Map(); const bookDay = new Map();
  for (const l of leads) { const k = kelowna(l.created_at).date; leadDay.set(k, (leadDay.get(k) || 0) + 1); }
  for (const l of bookedLeads) if (l.bk_at) { const k = kelowna(l.bk_at).date; bookDay.set(k, (bookDay.get(k) || 0) + 1); }
  const dates = [...dayMap.keys()].sort();
  const from = opts.from || dates[0]; const to = opts.to || dates[dates.length - 1];
  const daily = [];
  // Booked calls are counted for the leads of the range; one booked on a day not shown (after the last day) is counted
  // here so the chart and the Booked tile always add up.
  const booked_outside = from && to ? bookedLeads.filter((l) => !l.bk_at || kelowna(l.bk_at).date < from || kelowna(l.bk_at).date > to).length : 0;
  if (from && to) for (let d = from, i = 0; d <= to && i < 4000; d = addDay(d, 1), i++) { const x = dayMap.get(d); daily.push({ date: d, visits: x?.visits || 0, visitors: x?.v.size || 0, leads: leadDay.get(d) || 0, booked: bookDay.get(d) || 0, timed: x?.t.length || 0, avg_ms: x ? avgOf(x.t) : null, median_ms: x ? medianOf(x.t) : null }); }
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
      device: e.device || null, browser: e.browser || null, os: e.os || null, pages: s.pages.map((p) => p.path), events: (evBy.get(s.id) || []).map((x) => x.name), time_ms: s.ms,
      lead: leadVisitors.has(e.visitor_id), booked: bookOfVisitor.get(e.visitor_id)?.bk || null, booked_time: bookOfVisitor.has(e.visitor_id) && bookOfVisitor.get(e.visitor_id).bk_at ? kelowna(bookOfVisitor.get(e.visitor_id).bk_at).time : null, new_visitor: !!Number(e.new_visitor), is_bot: !!Number(e.is_bot), team: !!Number(e.team) };
  });
  // Leads in the range, newest first (no names or emails here: the CRM has them).
  const leadsList = [...leads].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0)).slice(0, 50).map((l) => {
    const e = l.session?.entry || {};
    return { lead_id: l.lead_id, at: l.created_at, time: kelowna(l.created_at).time, source: e.source || 'direct', campaign: e.utm_campaign || null, country: e.country || null, city: e.city || null,
      booked: l.bk, booked_at: l.bk_at, booked_time: l.bk_at ? kelowna(l.bk_at).time : null, confirmed: l.bk === 'booked' ? l.bk_ok : null, word: leadWord(l) };
  });
  // Per video word (macframes.io/<word>, src/mfwords.js): word-link clicks by destination (skool_clicks: dest 'macframes'
  // vs jonmac.ai), visits that landed with the word, leads and booked calls by the lead's first-touch word.
  const by_word = wordGroups(data.word_clicks, list, leads, opts);
  const pageviews = list.reduce((a, s) => a + s.pages.length, 0);
  const all = timed(list);
  const leadList = list.filter((s) => leadVisitors.has(s.entry.visitor_id)); const nonList = list.filter((s) => !leadVisitors.has(s.entry.visitor_id));
  const leadT = timed(leadList); const nonT = timed(nonList);
  // known / visits: how many visits each number is based on ("based on 12 of 30 visits").
  const time = {
    since, known: all.length, visits: list.length, avg_ms: avgOf(all), median_ms: medianOf(all), under10_pct: pctOf(all.filter((x) => x < 10000).length, all.length),
    buckets: TIME_BUCKETS.map(([label, hi], i) => ({ label, n: all.filter((x) => x < hi && (i === 0 || x >= TIME_BUCKETS[i - 1][1])).length })),
    leads_median_ms: medianOf(leadT), leads_known: leadT.length, leads_visits: leadList.length,
    nonleads_median_ms: medianOf(nonT), nonleads_known: nonT.length, nonleads_visits: nonList.length,
  };
  return {
    tz: TZ, sources, excluded, filters: { source: opts.source || '', bots: !!opts.bots, team: !!opts.team },
    totals: { visits: list.length, visitors: visitors.size, pageviews, new_visitors: list.filter((s) => Number(s.entry.new_visitor)).length, leads: leads.length, booked: bookedLeads.length, cancelled: leads.filter((l) => l.bk === 'cancelled').length },
    rates: { lead_pct: pctOf(leads.length, list.length), booked_pct: pctOf(bookedLeads.length, leads.length) }, leads_list: leadsList, booked_outside,
    time, daily, by_word, by_source: group((e) => e.source || 'direct'), by_campaign: group((e) => e.utm_campaign || '(no campaign)'),
    by_country: group((e) => e.country || '??', 15), by_device: group((e) => e.device || 'unknown'), by_hour: byHour, by_weekday: byWd, funnel, recent,
  };
}

// A lead's word: its first-touch word (mf_lead_touch.first_word), else the word its session landed with.
const leadWord = (l) => l.first_word || l.session?.entry?.word || null;
export const WORD_TOP = 50;
// clickRows: [{ slug, d: 'mf' | 'jm', ok (Track's click filter passed), tm (team or test), bot, n }] grouped in SQL.
// Counted like Track: ok rows; the Team switch adds team and test clicks, the Bots switch the other filtered ones.
// A word is listed once it has a macframes.io click, visit or lead in the range; its jonmac.ai clicks are shown next to it.
function wordGroups(clickRows = [], list = [], leads = [], opts = {}) {
  const m = new Map();
  const g = (w) => { if (!m.has(w)) m.set(w, { word: w, mf_clicks: 0, jm_clicks: 0, visits: 0, leads: 0, booked: 0 }); return m.get(w); };
  const jm = new Map();
  for (const c of clickRows || []) {
    const keep = Number(c.ok) ? true : Number(c.tm) ? !!opts.team : !!opts.bots;
    if (!keep || !c.slug) continue;
    const w = String(c.slug).toLowerCase(); const n = Number(c.n) || 0;
    // Filter only macframes.io clicks here: jonmac.ai counts attach to listed words, which the last line filters (Track's
    // Landing note names words wordIn turns away, so a jonmac.ai-only slug must never reach it, t_2fc16a7e94424c35).
    if (c.d === 'mf' && opts.wordIn && !opts.wordIn(w)) continue;
    if (c.d === 'mf') g(w).mf_clicks += n; else jm.set(w, (jm.get(w) || 0) + n);
  }
  for (const s of list) if (s.entry.word) g(s.entry.word).visits++;
  for (const l of leads) { const w = leadWord(l); if (!w) continue; g(w).leads++; if (l.bk === 'booked') g(w).booked++; }
  for (const x of m.values()) x.jm_clicks = jm.get(x.word) || 0;
  return [...m.values()].filter((x) => !opts.wordIn || opts.wordIn(x.word)).sort(wordOrder);
}
const wordOrder = (a, b) => b.mf_clicks - a.mf_clicks || b.visits - a.visits || b.leads - a.leads || (a.word < b.word ? -1 : 1);
// Titles on the word rows (titles: Map word -> { title, url }); a word with no video and no lead (a typo, a scanner's
// /wp-admin) goes into one "other" row (word null, n = how many), so junk never fills the list. Top WORD_TOP.
export function finishWords(rows = [], titles = new Map()) {
  const out = []; const other = { word: null, other: 0, title: null, url: null, mf_clicks: 0, jm_clicks: 0, visits: 0, leads: 0, booked: 0 };
  for (const x of rows) {
    const t = titles.get(x.word);
    if (t || x.leads) { out.push({ ...x, title: t?.title || null, url: t?.url || null }); continue; }
    other.other++; for (const k of ['mf_clicks', 'jm_clicks', 'visits', 'leads', 'booked']) other[k] += x[k];
  }
  const top = out.sort(wordOrder).slice(0, WORD_TOP);
  return other.other ? [...top, other] : top;
}
// Word-link clicks in range, grouped (src/trackfilter.js clickFilter decides ok, as on Track). Null when not readable.
async function wordClicks(db, lo, hi) {
  try {
    const F = await clickFilter(db, 'skool_clicks', 'k', { macframes: true });
    return (await db.prepare(`SELECT k.slug, CASE WHEN k.dest = 'macframes' THEN 'mf' ELSE 'jm' END AS d, CASE WHEN ${F.clause} THEN 1 ELSE 0 END AS ok,
      CASE WHEN COALESCE(k.team, 0) = 1 OR COALESCE(k.is_test, 0) = 1 THEN 1 ELSE 0 END AS tm, COALESCE(k.is_bot, 0) AS bot, COUNT(*) AS n
      FROM skool_clicks k WHERE k.at >= ? AND k.at < ? AND NOT ${F.country} GROUP BY 1, 2, 3, 4, 5`).bind(...F.params, lo, hi).all()).results || []; // India clicks: never on the card, not even as bots
  } catch (err) { console.error('mf word clicks', String(err?.message || err).slice(0, 160)); return null; }
}
// The video title of each word: its skool_words row (the title it was made with), else skool_links, else its Track piece
// (tr_slug_pieces; a "jonmac.ai/<word>" placeholder piece is no title).
async function wordTitles(db, words) {
  const out = new Map();
  if (!words.length) return out;
  const j = JSON.stringify(words);
  const q = (sql) => db.prepare(sql).bind(j).all().then((r) => r.results || [], () => []);
  const [p, w, k] = await Promise.all([
    q('SELECT s.slug AS w, p.title, p.url FROM tr_slug_pieces s JOIN tr_pieces p ON p.id = s.piece_id WHERE s.slug IN (SELECT value FROM json_each(?))'),
    q('SELECT word AS w, title, youtube_url AS url FROM skool_words WHERE word IN (SELECT value FROM json_each(?))'),
    q('SELECT slug AS w, title, youtube_url AS url FROM skool_links WHERE slug IN (SELECT value FROM json_each(?))'),
  ]);
  for (const r of [...w, ...k, ...p]) if (r.title && !/^jonmac\.ai\//i.test(r.title) && !out.has(r.w)) out.set(r.w, { title: r.title, url: r.url || null });
  return out;
}

const ROW_CAP = 50000;
// A read with the migration 0080 word columns, else (older database) the same read without them.
const NO_WORD_COL = /no such column: \S*word|has no column named \S*word/i;
const withWord = (fn) => fn(true).catch((err) => { if (!NO_WORD_COL.test(String(err?.message || err))) throw err; return fn(false); });
// range: src/trackv2_api.js parseRange ({ from, to, fromUtc, toUtc }); sp: source, bots=1, team=1.
// scope: Track's Platform / Account filter ({ visitIn(entry), wordIn(word), out }, src/trackv2_api.js mfScope), or null.
export async function mfTrackView(db, sp, range, scope = null) {
  const opts = { from: range.from, to: range.to, source: clip(sp.get('source'), 40) || '', bots: sp.get('bots') === '1', team: sp.get('team') === '1', ...(scope ? { visitIn: scope.visitIn, wordIn: scope.wordIn } : {}) };
  const lo = range.fromUtc || ''; const hi = range.toUtc;
  // Newest first, so a range over the row cap drops the oldest rows (and says so: capped), never the latest.
  try {
    // Leads: not the half-finished applications (stage Started, popup card 4164a222).
    const [v, e, l, err, tm, ts, bk, wc] = await Promise.all([
      withWord((w) => db.prepare(`SELECT id, at, kind, path, source, utm_campaign, country, city, device, browser, os, visitor_id, session_id, new_visitor, new_session, is_bot, team, is_test${w ? ', word' : ''}
        FROM mf_visits WHERE at >= ? AND at < ? ORDER BY at DESC LIMIT ${ROW_CAP}`).bind(lo, hi).all()),
      db.prepare(`SELECT id, at, name, value, visitor_id, session_id, is_bot, team, is_test FROM mf_events WHERE at >= ? AND at < ? ORDER BY at DESC LIMIT ${ROW_CAP * 2}`).bind(lo, hi).all(),
      withWord((w) => db.prepare(`SELECT t.lead_id, t.visitor_id, t.created_at, COALESCE(l.is_test, 0) AS is_test${w ? ', t.first_word' : ''} FROM mf_lead_touch t LEFT JOIN b2b_leads l ON l.id = t.lead_id
        WHERE t.created_at >= ? AND t.created_at < ? AND COALESCE(l.stage, '') <> 'Started'`).bind(lo, hi).all()),
      db.prepare('SELECT COALESCE(SUM(n), 0) AS n FROM mf_log_errors WHERE day >= ? AND day <= ?').bind(lo.slice(0, 10), hi.slice(0, 10)).first().catch(() => null),
      // Time rows of the visits in range (a long visit's later page views can start hours after its first one).
      db.prepare(`SELECT session_id, active_ms FROM mf_time WHERE started_at >= ? AND started_at < ? ORDER BY started_at DESC LIMIT ${ROW_CAP * 2}`).bind(lo, Number.isFinite(Date.parse(hi)) ? iso(Date.parse(hi) + VISITOR_TTL_MS) : hi).all().catch(() => null),
      db.prepare('SELECT MIN(started_at) AS t FROM mf_time').first().catch(() => null),
      // Cal.com bookings (signed webhook) of the leads in range.
      db.prepare(`SELECT b.lead_id, b.uid, b.chain_uid, b.status, b.booked_at, b.confirmed_at, COALESCE(b.is_test, 0) AS is_test FROM b2b_bookings b
        WHERE b.lead_id IN (SELECT lead_id FROM mf_lead_touch WHERE created_at >= ? AND created_at < ?)`).bind(lo, hi).all().catch((err) => { console.error('mf bookings', String(err?.message || err).slice(0, 160)); return { failed: true }; }),
      wordClicks(db, lo, hi),
    ]);
    const out = mfAggregate({ visits: v.results || [], events: e.results || [], leads: l.results || [], bookings: bk?.results || [], times: tm?.results || [], time_since: ts?.t || null, word_clicks: wc || [] }, opts);
    out.by_word = finishWords(out.by_word, await wordTitles(db, out.by_word.map((x) => x.word)));
    if (wc == null) out.note = [out.note, 'Word-link clicks could not be read just now: the clicks columns show 0.'].filter(Boolean).join(' ');
    if (bk?.failed) out.note = [out.note, 'Bookings could not be read just now: Booked shows 0. Reload to try again.'].filter(Boolean).join(' ');
    return { ok: true, range: { range: range.range, from: range.from, to: range.to }, scope: scope?.out || null, ...out, log_errors: err?.n || 0, capped: (v.results || []).length >= ROW_CAP };
  } catch (err) {
    console.error('mf track view', String(err?.message || err).slice(0, 160));
    return { ok: true, range: { range: range.range, from: range.from, to: range.to }, scope: scope?.out || null, ...mfAggregate({}, opts), note: 'No macframes.io visit data yet (the tracking tables are not in this database).' };
  }
}

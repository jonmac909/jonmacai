// Email opt-in page views (card t_910aa610e8bd4128, Jon 2026-12-14 "Fix the tracking"): every GET the Worker serves on
// jonmac.ai/free, /free/<slug>, /resources, /resources/viral, /resources/addons (page 'free': their form signs up to
// skool_leads slug 'free') and /waitlist (page 'waitlist') is one optin_visits row (migration 0082), stored after the page
// is sent (ctx.waitUntil): a D1 error never blocks or changes the page. The visitor gets the jm_vid cookie like /go and /skool.
// Never stored: HEAD, prefetch / prerender / link previews (isPrefetch), redirects and errors (only a 200 page).
// Stored but never counted: ?qc=1 (is_test = 1 and team = 1), team (jm_team cookie, team IP, Studio or dashboard referrer)
// and bots (the one-row rules of src/trackfilter.js clickFlags: bot user agents, fake browsers, bot IPs, datacenters).
// Track > Landing pages (src/trackv2_api.js landingView, src/tracklanding.js) reads them: OPTIN_RULE says how.
import { visitorCookie, cfCity } from './trackv2.js';
import { isPrefetch, edgeCols, clickFlags, hasTeamCookie, isTeamRow, rowBotReason, uniqueClicks } from './trackfilter.js';
import { freeUnlocked, cleanWord } from './guides.js';

const PATH_RE = /^\/(free(?:\/[a-z0-9][a-z0-9-]{0,59})?|waitlist|resources(?:\/(?:viral|addons))?)\/?$/i;
// jonmac.ai/free-<word>: a video's free starter page (card t_59b5938ff9ed49e0, Olivia's route). page 'freeword', v = <word>
// (from the path, never ?v=), so Track credits the word's video (src/freefunnel.js). Its sign-ups: skool_leads slug free-<word>.
export const FREE_WORD_RE = /^\/free-([a-z0-9][a-z0-9-]{0,39})\/?$/i;
// { page, path, word? } of an opt-in page path, else null. /sponsor and anything else is not one.
export function optinPathOf(pathname) {
  const f = FREE_WORD_RE.exec(String(pathname || ''));
  if (f) { const word = f[1].toLowerCase(); return { page: 'freeword', path: `/free-${word}`, word }; }
  const m = PATH_RE.exec(String(pathname || ''));
  if (!m) return null;
  const path = `/${m[1].toLowerCase()}`;
  return { page: path === '/waitlist' ? 'waitlist' : 'free', path };
}
// The /r/<code> account links (src/trackv2.js RESOURCE_LINKS): their platform and account. YouTube Shorts has no one
// channel, so it counts under the YouTube platform only.
export const SRC_SCOPE = { ig: ['ig', 'jonmacbiz'], tt: ['tt', 'jonmacofficial'], yt: ['yt', 'jon-mac'], ytai: ['yt', 'jonmacai'], yts: ['yt', null] };
const cleanSrc = (s) => { const x = String(s || '').trim().toLowerCase(); return Object.hasOwn(SRC_SCOPE, x) ? x : null; };

// The row of one visit (no flags yet: clickFlags adds team, is_bot, bot_reason).
export function optinVisitRow(request, o, vid, unlocked, nowMs = Date.now()) {
  const url = new URL(request.url);
  const qc = url.searchParams.has('qc');
  let referrer = null;
  try { const r = new URL(request.headers.get('Referer') || ''); referrer = (r.host + r.pathname).slice(0, 200); } catch { /* none */ }
  const row = {
    at: new Date(nowMs).toISOString(), page: o.page, path: o.path, v: o.word ? cleanWord(o.word) : cleanWord(url.searchParams.get('v')), src: cleanSrc(url.searchParams.get('src')),
    referrer, country: typeof request.cf?.country === 'string' ? request.cf.country.slice(0, 2) : null, city: cfCity(request),
    ip: (request.headers.get('CF-Connecting-IP') || '').slice(0, 64) || null, ua: (request.headers.get('User-Agent') || '').slice(0, 300) || null,
    visitor_id: vid || null, team: hasTeamCookie(request) || qc ? 1 : null, unlocked: unlocked ? 1 : 0, is_test: qc ? 1 : 0, ...edgeCols(request),
  };
  const f = clickFlags(row);
  return { ...row, team: row.team || f.team, is_bot: f.is_bot, bot_reason: f.bot_reason };
}

const COLS = ['at', 'page', 'path', 'v', 'src', 'placement', 'referrer', 'country', 'city', 'ip', 'ua', 'visitor_id', 'team', 'is_bot', 'bot_reason', 'is_test', 'unlocked', 'asn', 'as_org', 'sec_fetch_mode'];
// unlocked is the /free guide gate only: a /free sign-up redirects back to an unlocked guide (a GET we must not count), while a
// /waitlist sign-up answers its POST with the thank-you page (no GET). So /waitlist views are never "unlocked": a visitor who
// unlocked the guides earlier and now opens /waitlist is a real /waitlist visit.
export async function saveOptinVisit(request, env, o, vid, nowMs = Date.now()) {
  const unlocked = o.page === 'free' ? await freeUnlocked(request, env, nowMs).catch(() => false) : false;
  const row = optinVisitRow(request, o, vid, unlocked, nowMs);
  return env.DB.prepare(`INSERT INTO optin_visits (${COLS.join(', ')}) VALUES (${COLS.map(() => '?').join(', ')})`).bind(...COLS.map((k) => row[k] ?? null)).run();
}

// The opt-in page response, with the jm_vid cookie, and its visit stored in the background. Anything else passes unchanged.
// A request is logged at most once (the router's free-<word> wrap and a handler's own wrap may both see it).
const LOGGED = new WeakSet();
export function withOptinVisit(request, env, ctx, response) {
  if (!response || request.method !== 'GET' || response.status !== 200 || LOGGED.has(request)) return response;
  const o = optinPathOf(new URL(request.url).pathname);
  if (!o) return response;
  LOGGED.add(request);
  const headers = new Headers(response.headers);
  let vid = null;
  try { vid = visitorCookie(request, headers); } catch { /* no cookie, the page still goes out */ }
  // A page that now sets a cookie is never kept by a shared cache (/waitlist was public, max-age=300).
  if (/\bpublic\b/i.test(headers.get('Cache-Control') || '')) headers.set('Cache-Control', 'private, max-age=300');
  const out = new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  if (isPrefetch(request) || !env?.DB || typeof ctx?.waitUntil !== 'function') return out;
  try {
    ctx.waitUntil(saveOptinVisit(request, env, o, vid).catch((err) => console.error('optin visit', String(err?.message || err).slice(0, 120))));
  } catch (err) { console.error('optin visit', String(err?.message || err).slice(0, 120)); }
  return out;
}
// The router's wrap (src/worker.js): any 200 GET on jonmac.ai/free-<word> is logged, whatever handler served it. Other paths pass unchanged.
export function withFreeWordVisit(request, env, ctx, response) {
  try { if (!FREE_WORD_RE.test(new URL(request.url).pathname)) return response; } catch { return response; }
  return withOptinVisit(request, env, ctx, response);
}

// ---- Track reads ----
// How Track counts them (shown on Landing pages): one visit = one person per page per Vancouver day (same jm_vid cookie or
// same IP + browser, src/trackfilter.js uniqueClicks), counted only while the page was still locked (unlocked = 0: views
// after the sign-up, like the redirect back to the guide, are left out). Team, bots and ?qc=1 tests are left out (stored
// flags, plus today's team IP and bot rules re-checked at read time).
export const OPTIN_RULE = 'Clicks here = unique visitors per page per day who saw the page before signing up (same cookie or same IP + browser = one); team, bots, ?qc=1 tests and views after the sign-up are left out. Leads are the sign-ups as on the Leads tab (test, team and bot sign-ups left out).';

// A visit's platform and account: its ?v= word's video (words: slugScopes map), else its /r/<code> account link, else the
// platform its referrer names (platform only). { platform: null } = none (counts under All only).
const REF_PLATFORM = [[/(^|\.)youtube\.com|^youtu\.be/i, 'yt'], [/(^|\.)instagram\.com/i, 'ig'], [/(^|\.)tiktok\.com/i, 'tt'], [/(^|\.)facebook\.com/i, 'fb'],
  [/(^|\.)linkedin\.com|^lnkd\.in/i, 'li'], [/(^|\.)threads\.(net|com)/i, 'th'], [/^t\.co\/|(^|\.)x\.com|(^|\.)twitter\.com/i, 'x']];
export function visitScope(r, words = new Map()) {
  const w = r.v ? words.get(String(r.v).toLowerCase()) : null;
  if (w && w.platform) return { platform: w.platform, account: w.account || null };
  const s = r.src ? SRC_SCOPE[String(r.src).toLowerCase()] : null;
  if (s) return { platform: s[0], account: s[1] };
  const ref = REF_PLATFORM.find(([re]) => re.test(String(r.referrer || '')));
  return { platform: ref ? ref[1] : null, account: null };
}

// Kept visits in [fromUtc, toUtc) and when logging began (the first row ever stored). null = no optin_visits table yet.
export async function readOptinVisits(db, fromUtc, toUtc) {
  let first;
  try { first = await db.prepare('SELECT MIN(at) AS at FROM optin_visits').first(); } catch { return null; }
  const rows = (await db.prepare(`SELECT at, page, path, v, src, referrer, ip, ua, visitor_id, team, unlocked, asn, as_org FROM optin_visits
    WHERE at >= ? AND at < ? AND COALESCE(is_test, 0) = 0 AND COALESCE(is_bot, 0) = 0 AND COALESCE(team, 0) = 0 ORDER BY at LIMIT ?`).bind(fromUtc, toUtc, MAX_ROWS).all()).results || [];
  // capped: the range has more kept-looking rows than one read takes; the counts then cover its first MAX_ROWS (said in the note).
  return { since: first?.at || null, capped: rows.length >= MAX_ROWS, rows: rows.filter((r) => !isTeamRow(r) && !rowBotReason(r)) };
}
export const MAX_ROWS = 200000;

// Unique locked visitors per page: { free, waitlist }.
export function optinCounts(rows = []) {
  const units = uniqueClicks(rows.filter((r) => !Number(r.unlocked)).map((r) => ({
    link: r.page, vid: r.visitor_id || null, ipua: r.ip != null && r.ua != null ? `${r.ip}|${String(r.ua).slice(0, 120)}` : null, uat: r.at,
  })));
  const out = { free: 0, waitlist: 0 };
  for (const u of units) if (Object.hasOwn(out, u.link)) out[u.link] += 1;
  return out;
}

// A /free or /waitlist sign-up's platform and account: its v word's video, else the visit it came from (the last kept visit
// on the same page from the same IP + browser, at or before the sign-up), else none.
// visits: an array of visit rows, or a visitIndex of them (built once when many leads are placed).
export const visitIndex = (visits = []) => {
  const m = new Map();
  for (const r of visits) { if (r.ip == null || r.ua == null) continue; const k = `${r.page}|${r.ip}|${r.ua}`; (m.get(k) || m.set(k, []).get(k)).push(r); }
  return m;
};
export function leadScope(lead, words, visits = []) {
  const w = lead.v ? words.get(String(lead.v).toLowerCase()) : null;
  if (w && w.platform) return { platform: w.platform, account: w.account || null };
  if (lead.ip == null || lead.ua == null) return { platform: null, account: null };
  const idx = visits instanceof Map ? visits : visitIndex(visits);
  let best = null;
  for (const r of idx.get(`${lead.slug}|${lead.ip}|${lead.ua}`) || []) {
    if (!(String(r.at) <= String(lead.at || '9999'))) continue;
    if (!best || String(r.at) > String(best.at)) best = r;
  }
  return best ? visitScope(best, words) : { platform: null, account: null };
}

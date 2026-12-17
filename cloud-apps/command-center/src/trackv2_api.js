// Track v2 JSON API (spec t_b186ff189c6741d1) at /dashboard/api/track2/*. Reads: Jon's session or a bot token.
// Writes: a bot token, or Jon's session with the X-CC header. Tables: migrations/0040_track_v2.sql, 0041_track_v2_api.sql.
import { readSession } from './auth.js';
import { explainSales, matchedBy, loosePiece, looseMethod, howText, METHODS, CONFIDENCE, surveyVideoAnswer } from './trackv2_match.js';
import { botOf } from './bots.js';
import { TZ, WINDOW_DAYS, PLATFORM_LABEL, RESOURCE_LINKS, attributeSale, isContentPiece, RULE_CONTENT, RULE_FALLBACK, createLink, platformCode, safeTarget, upsertPiece } from './trackv2.js';
import { linkStats, trackerLinks, trackerData, platformOf, linkClicksByHour, lastClicks, matchAnswer, parseLocation, statsResetAt, OLD_SOCIAL, SOCIAL, ESTIMATE_HOURS } from './skool.js';
import { joinedFrom, GROUP_CODE } from './skoolsource.js';
import { leadsData } from './skoolcrm.js';
import { skoolMembers } from './mrr.js';
import { lumpedJoinIds, missingSkoolRenewals, skoolCash, skoolCashflowFor } from './skoolcash.js';
import { clickFilter, clickAudit, hiddenLead, uniqueCols, uniqueClicks, countBy } from './trackfilter.js';
import { mrrView } from './mrr.js';
import { mfTrackView, sourceLabel } from './mftrack.js';
import { landingTable } from './tracklanding.js';
import { funnelSplit, emptySplit, SPLIT_KEYS, freeLeadWord } from './freefunnel.js';
import { readOptinVisits, optinCounts, visitScope, visitIndex, leadScope, OPTIN_RULE } from './optinvisits.js';
import { formReplies, formRepliesCsv } from './mf_replies.js';
import { isPlaceholder } from './shortlinks.js';
import { CHROME_STALE_MS, chromeOwned, STALE_MS, TOPIC_LABELS } from './trackv2_collect.js';

const DEFAULT_TARGET = 'https://jonmac.ai/skool';
const MAX_BODY = 16384;
const MAX_DOC = 200000; // one insights doc (markdown)
const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const VID_RE = /^[0-9a-f]{32}$/;
const FORMATS = ['long', 'short', 'carousel', 'post'];
const RANGES = { '7d': 7, '30d': 30, '90d': 90 };
const SORTS = ['revenue', 'clicks', 'views', 'impressions', 'ctr', 'avd', 'avp', 'joins', 'upsells', 'rpm', 'posted_at', 'title', 'email_clicks', 'free_signups'];
const PAID = "('join', 'renewal', 'upsell')";
// Renewals never take a piece's credit (Dec 6 insights): Skool's renewal source is the member's old join, and the 24 h
// last click is anyone's. Read time only: a renewal is "Renewal, no source", whatever tr_sales stores (rows never change).
const CREDITED = "kind <> 'renewal'"; // SQL: the sale may sit on a piece
const NO_SOURCE_RENEWAL = 'Renewal, no source';
const HEAD = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: HEAD });
const iso = (ms = Date.now()) => new Date(ms).toISOString();

class Bad extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// ---- Vancouver days ----
const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });
const hourFmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: '2-digit', hourCycle: 'h23' });
export const ymdOf = (ms) => dayFmt.format(ms);
export function addDays(ymd, n) { return new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10); }
// UTC instant of Vancouver midnight starting that day (offset is -7 or -8 hours).
export function dayStartUtc(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  for (const h of [7, 8]) {
    const c = Date.UTC(y, m - 1, d, h);
    if (ymdOf(c) === ymd && Number(hourFmt.format(c)) === 0) return c;
  }
  return Date.UTC(y, m - 1, d, 8);
}
const validYmd = (s) => YMD_RE.test(s) && Number.isFinite(Date.parse(`${s}T00:00:00Z`)) && addDays(s, 0) === s;

// today, yesterday (one Vancouver calendar day, midnight to midnight), this_month (1st to today), last_month (whole month), 7d (default), 30d, 90d, all, or custom from/to (YYYY-MM-DD, Vancouver days, both included).
export function parseRange(sp, nowMs = Date.now()) {
  const today = ymdOf(nowMs);
  let range = sp.get('range') || (sp.has('from') || sp.has('to') ? 'custom' : '7d');
  let from;
  let to = today;
  if (Object.hasOwn(RANGES, range)) from = addDays(today, 1 - RANGES[range]);
  else if (range === 'today') from = today;
  else if (range === 'yesterday') from = to = addDays(today, -1);
  else if (range === 'this_month') from = `${today.slice(0, 7)}-01`; // calendar month in Vancouver, to today
  else if (range === 'last_month') { to = addDays(`${today.slice(0, 7)}-01`, -1); from = `${to.slice(0, 7)}-01`; }
  else if (range === 'all') from = null;
  else if (range === 'custom') {
    from = sp.get('from') || '';
    to = sp.get('to') || today;
    if (!validYmd(from) || !validYmd(to) || from > to) throw new Bad(400, 'Bad range: from and to must be YYYY-MM-DD, from before to');
    if (Date.parse(to) - Date.parse(from) > 3660 * 864e5) throw new Bad(400, 'Bad range: 10 years at most');
  } else throw new Bad(400, 'Bad range: use today, yesterday, this_month, last_month, 7d, 30d, 90d, all or custom');
  return { range, from, to, fromUtc: from ? iso(dayStartUtc(from)) : '', toUtc: iso(dayStartUtc(addDays(to, 1))) };
}

// ---- metrics ----
const r2 = (n) => (n == null ? null : Math.round(n * 100) / 100);
const blank = () => ({ views: null, views_partial: false, views_since: null, impressions: null, ctr: null, avd: null, platform_clicks: 0, clicks: 0, unique_clicks: 0, leads: 0, joins: 0, upsells: 0, upsell_revenue: 0, renewals: 0, renewal_revenue: 0, cancels: 0, revenue: 0, rpm: null, _ctrw: 0, _ctrn: 0, _avdw: 0, _avdn: 0, _avpw: 0, _avpn: 0, _sp: 0, _sasof: null });
function finish(m) {
  // Per-day numbers in the range first (Google login collector); else the piece's newest YouTube Studio snapshot
  // (pieceMetrics _studio). A piece with neither shows impressions, CTR, AVD and AVP as null (empty), never 0.
  // A sum (platform KPIs, tiles, totals; t_6753680821b64fa7) aggregates what its piece rows show (add): CTR weighted by
  // impressions, AVD and AVP by views; studio_pieces = how many of its pieces used a Studio snapshot, studio_as_of the newest.
  const s = m._studio;
  if (!m._sum) m.impressions = m.impressions ?? s?.imp ?? null; // a real 0 from the collectors stays 0
  m.ctr = m._ctrn ? r2(m._ctrw / m._ctrn) : s?.ctr != null ? r2(s.ctr) : null;
  m.avd = m._avdn ? r2(m._avdw / m._avdn) : s?.avd != null ? r2(s.avd) : null;
  m.avp = m._sum ? (m._avpn ? r2(m._avpw / m._avpn) : null) : s?.avp != null ? r2(s.avp) : null;
  m.studio_as_of = m._sum ? m._sasof : s?.date ?? null;
  if (m._sum) m.studio_pieces = m._sp;
  delete m._studio; delete m._sum; delete m._avpw; delete m._avpn; delete m._sp; delete m._sasof;
  m.revenue = r2(m.revenue);
  m.upsell_revenue = r2(m.upsell_revenue || 0); // Commas Clone funnel $, already inside revenue
  m.renewal_revenue = r2(m.renewal_revenue || 0); // Skool renewal $, already inside revenue
  m.rpm = rpmOf(m.revenue, m.views, m.views_partial);
  for (const k of ['_ctrw', '_ctrn', '_avdw', '_avdn']) delete m[k];
  return m;
}
function add(into, m) {
  if (m.views_partial) { into.views_partial = true; if (!(into.views_since >= m.views_since)) into.views_since = m.views_since; } // one piece with untracked days makes the sum partial too
  for (const k of ['views', 'impressions', 'platform_clicks', 'clicks', 'unique_clicks', 'leads', 'joins', 'upsells', 'upsell_revenue', 'renewals', 'renewal_revenue', 'cancels', 'revenue', '_ctrw', '_ctrn', '_avdw', '_avdn']) into[k] += m[k] || 0;
  // A piece row with no per-day number shows its Studio snapshot (finish): the sum takes the same snapshot, so the platform
  // KPIs are never empty while its rows have Studio numbers. CTR weight = Studio impressions, AVD / AVP weight = Studio views.
  const s = m._studio;
  if (!s) return;
  let used = false;
  if (m.impressions == null && s.imp != null) { into.impressions += s.imp; used = true; }
  if (!m._ctrn && s.ctr != null && s.imp > 0) { into._ctrw += s.ctr * s.imp; into._ctrn += s.imp; used = true; }
  if (!m._avdn && s.avd != null && s.views > 0) { into._avdw += s.avd * s.views; into._avdn += s.views; used = true; }
  if (s.avp != null && s.views > 0) { into._avpw += s.avp * s.views; into._avpn += s.views; used = true; }
  if (used) { into._sp = (into._sp || 0) + 1; if (!(into._sasof >= s.date)) into._sasof = s.date; }
}
// Rev / 1K views only from complete view counts of at least MIN_RPM_VIEWS (5 views and $39 is not $7,800 per 1K).
const sum0 = () => ({ ...blank(), views: 0, impressions: 0, _sum: true }); // totals/kpis/tiles stay numbers; only piece rows can be null (n/a)
export const MIN_RPM_VIEWS = 100;
export const rpmOf = (revenue, views, partial = false) => (!partial && views >= MIN_RPM_VIEWS ? r2((revenue / views) * 1000) : null);
const KIND_FIELD = { join: 'joins', upsell: 'upsells', renewal: 'renewals', cancel: 'cancels' };

// Raw (unfinished) metrics per piece id over the range; pieceId narrows it to one piece.
// A Skool join row that holds a lumped total (old first-sight code stored the whole lifetime value) is read as one $9
// payment; its other months come in as renewals (skoolcash.js skoolFirstCents, missingSkoolRenewals). Read-side only.
// AMT(prefix) is the amount column in SQL; its json_each(?) takes lumpedJson() and must be bound before the other args.
const AMT = (p = '') => `(CASE WHEN ${p}id IN (SELECT value FROM json_each(?)) THEN 9 ELSE ${p}amount END)`;
async function lumpedJson(db, nowMs = Date.now()) {
  return JSON.stringify(await skoolMembers(db).then((m) => lumpedJoinIds(m, nowMs), () => []));
}
async function pieceMetrics(db, rg, pieceId = null, nowMs = Date.now()) {
  const one = pieceId == null ? '' : ' AND piece_id = ?';
  const args = (a) => (pieceId == null ? a : [...a, pieceId]);
  const daily = await db.prepare(`SELECT piece_id, SUM(COALESCE(views, 0)) v, SUM(COALESCE(impressions, 0)) imp, COUNT(impressions) imn, SUM(COALESCE(clicks, 0)) pc,
      SUM(CASE WHEN ctr IS NOT NULL THEN ctr * COALESCE(NULLIF(impressions, 0), 1) END) ctrw, SUM(CASE WHEN ctr IS NOT NULL THEN COALESCE(NULLIF(impressions, 0), 1) END) ctrn,
      SUM(CASE WHEN avd IS NOT NULL THEN avd * COALESCE(NULLIF(views, 0), 1) END) avdw, SUM(CASE WHEN avd IS NOT NULL THEN COALESCE(NULLIF(views, 0), 1) END) avdn
    FROM tr_daily WHERE date >= ? AND date <= ?${one} GROUP BY piece_id`).bind(...args([rg.from || '0000-00-00', rg.to])).all();
  const F = await clickFilter(db, 'tr_clicks'); // team, own tools, bots and sweeps are not counted (src/trackfilter.js)
  const clicks = await db.prepare(`SELECT piece_id, COUNT(*) n FROM tr_clicks WHERE at >= ? AND at < ?${one} AND ${F.clause} GROUP BY piece_id`).bind(...args([rg.fromUtc, rg.toUtc]), ...F.params).all();
  const kept = await db.prepare(`SELECT piece_id AS link, ${uniqueCols()} FROM tr_clicks WHERE at >= ? AND at < ?${one} AND ${F.clause}`).bind(...args([rg.fromUtc, rg.toUtc]), ...F.params).all();
  const sales = await db.prepare(`SELECT matched_piece piece_id, kind, COUNT(*) n, SUM(CASE WHEN kind IN ${PAID} THEN COALESCE(${AMT()}, 0) ELSE 0 END) amt
    FROM tr_sales WHERE at >= ? AND at < ? AND matched_piece IS NOT NULL AND ${CREDITED}${pieceId == null ? '' : ' AND matched_piece = ?'} GROUP BY matched_piece, kind`).bind(await lumpedJson(db, nowMs), ...args([rg.fromUtc, rg.toUtc])).all();
  const out = new Map();
  const get = (id) => { if (!out.has(id)) out.set(id, blank()); return out.get(id); };
  // View coverage. Lifetime sources (YouTube/TikTok public counts) put everything before the first read on the posted day,
  // so a range that starts after the posted day but not after the first read misses the days in between: partial.
  // A piece with no view row at all has views null (n/a), never 0.
  // f = first view row (posted-day lump or first backfilled day), k = next view row. A gap between them = untracked days.
  const cov = await db.prepare(`WITH c AS (SELECT piece_id, MIN(date) f FROM tr_daily WHERE views IS NOT NULL${one} GROUP BY piece_id)
    SELECT c.piece_id, c.f, (SELECT MIN(u.date) FROM tr_daily u WHERE u.piece_id = c.piece_id AND u.views IS NOT NULL AND u.date > c.f) k, (SELECT posted_at FROM tr_pieces p WHERE p.id = c.piece_id) pa FROM c`).bind(...args([])).all();
  const covOf = new Map(cov.results.map((c) => [c.piece_id, c]));
  for (const d of daily.results) Object.assign(get(d.piece_id), { views: d.v, impressions: d.imn ? d.imp : null, platform_clicks: d.pc, _ctrw: d.ctrw || 0, _ctrn: d.ctrn || 0, _avdw: d.avdw || 0, _avdn: d.avdn || 0 });
  // YouTube Studio numbers (migration 0061): each piece's newest "since published" snapshot taken inside the range.
  // Read before 0061 is applied (no such column): no rows; any other D1 error still fails the request.
  const studio = await db.prepare(`SELECT piece_id, date, studio_views views, studio_impressions imp, studio_ctr ctr, studio_avd avd, studio_avp avp FROM (
      SELECT d.*, ROW_NUMBER() OVER (PARTITION BY d.piece_id ORDER BY d.date DESC) rn FROM tr_daily d WHERE d.date >= ? AND d.date <= ?${one.replace('piece_id', 'd.piece_id')}
        AND (d.studio_impressions IS NOT NULL OR d.studio_ctr IS NOT NULL OR d.studio_avd IS NOT NULL OR d.studio_avp IS NOT NULL)) WHERE rn = 1`)
    .bind(...args([rg.from || '0000-00-00', rg.to])).all().then((r) => r.results || [], (err) => { if (/no such column/i.test(String(err?.message || err))) return []; throw err; });
  for (const s of studio) get(s.piece_id)._studio = s;
  for (const [id, m] of out) {
    const c = covOf.get(id);
    if (!c?.f) { m.views = null; continue; }
    m.views ??= 0;
    // Partial only when the range starts inside the gap after the first row (YouTube Analytics backfill has no gap).
    const after = c.pa ? addDays(ymdOf(Date.parse(c.pa)), 1) : ''; // days before posting are not a gap
    if (rg.from && c.k && c.f < rg.from && c.k > (after > rg.from ? after : rg.from)) Object.assign(m, { views_partial: true, views_since: c.k });
  }
  for (const c of clicks.results) get(c.piece_id).clicks = c.n;
  for (const [id, n] of countBy(uniqueClicks(kept.results || []), (u) => u.link)) get(id).unique_clicks = n; // one per person per piece per day
  for (const s of sales.results) { const m = get(s.piece_id); m[KIND_FIELD[s.kind]] += s.n; m.revenue += s.amt; if (s.kind === 'upsell') m.upsell_revenue += s.amt; if (s.kind === 'renewal') m.renewal_revenue += s.amt; }
  return out;
}

// Per Vancouver day: { key: { ymd: {views, clicks, unique_clicks, joins, upsells, revenue} } }, key = platform code or piece id.
async function series(db, from, to, by, pieceId = null, nowMs = Date.now()) {
  const key = by === 'piece' ? 'p.id' : 'p.platform';
  const one = pieceId == null ? '' : ' AND p.id = ?';
  const a = (x) => (pieceId == null ? x : [...x, pieceId]);
  const fromUtc = iso(dayStartUtc(from));
  const toUtc = iso(dayStartUtc(addDays(to, 1)));
  const out = {};
  const cell = (k, day) => { out[k] ??= {}; return (out[k][day] ??= { views: 0, clicks: 0, unique_clicks: 0, joins: 0, upsells: 0, revenue: 0 }); };
  const hourDay = (h) => ymdOf(Date.parse(`${h}:00:00Z`));
  const v = await db.prepare(`SELECT ${key} k, d.date day, SUM(COALESCE(d.views, 0)) n FROM tr_daily d JOIN tr_pieces p ON p.id = d.piece_id
    WHERE d.date >= ? AND d.date <= ?${one} GROUP BY 1, 2`).bind(...a([from, to])).all();
  for (const r of v.results) cell(r.k, r.day).views += r.n;
  const F = await clickFilter(db, 'tr_clicks', 'c');
  const c = await db.prepare(`SELECT ${key} k, substr(c.at, 1, 13) h, COUNT(*) n FROM tr_clicks c JOIN tr_pieces p ON p.id = c.piece_id
    WHERE c.at >= ? AND c.at < ?${one} AND ${F.clause} GROUP BY 1, 2`).bind(...a([fromUtc, toUtc]), ...F.params).all();
  for (const r of c.results) cell(r.k, hourDay(r.h)).clicks += r.n;
  const kept = await db.prepare(`SELECT ${key} g, c.piece_id link, ${uniqueCols('c')} FROM tr_clicks c JOIN tr_pieces p ON p.id = c.piece_id
    WHERE c.at >= ? AND c.at < ?${one} AND ${F.clause}`).bind(...a([fromUtc, toUtc]), ...F.params).all();
  for (const u of uniqueClicks(kept.results || [])) cell(u.g, u.day).unique_clicks += 1;
  const s = await db.prepare(`SELECT ${key} k, substr(s.at, 1, 13) h, s.kind, COUNT(*) n, SUM(CASE WHEN s.kind IN ${PAID} THEN COALESCE(${AMT('s.')}, 0) ELSE 0 END) amt
    FROM tr_sales s JOIN tr_pieces p ON p.id = s.matched_piece WHERE s.at >= ? AND s.at < ? AND s.${CREDITED}${one} GROUP BY 1, 2, 3`).bind(await lumpedJson(db, nowMs), ...a([fromUtc, toUtc])).all();
  for (const r of s.results) {
    const x = cell(r.k, hourDay(r.h));
    if (r.kind === 'join') x.joins += r.n;
    if (r.kind === 'upsell') x.upsells += r.n;
    x.revenue += r.amt;
  }
  return out;
}
function days(from, to) { const list = []; for (let d = from; d <= to && list.length < 3700; d = addDays(d, 1)) list.push(d); return list; }
const fill = (byDay, list) => list.map((date) => ({ date, ...(byDay?.[date] || { views: 0, clicks: 0, unique_clicks: 0, joins: 0, upsells: 0, revenue: 0 }), revenue: r2(byDay?.[date]?.revenue || 0) }));

const parseTags = (t) => { try { const o = JSON.parse(t || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch { return {}; } };
const linkOf = (origin, p) => (p.short_code ? { code: p.short_code, url: `${origin}/go/${p.short_code}`, target: p.target_url } : null);
// One Track row per Instagram account (t_30e54b302e0047d1): the bio link pieces (migrations 0051, 0055 and 0057, or 0050's 'link:ig') are
// named after their account, whichever migration made them.
const IG_ACCOUNTS = { 'link:ig': '@jonmacbiz bio link (jonmac.ai/ig)', 'link:ig2': '@jonmacofficial bio link (jonmac.ai/ig2)',
  'link:igai': '@jonmac.ai bio link (jonmac.ai/igai)', 'link:igdaily': '@jonmacdaily bio link (jonmac.ai/igdaily)', 'link:igmore': '@morejonmac bio link (jonmac.ai/igmore)', 'link:igdoes': '@jonmacdoesai bio link (jonmac.ai/igdoes)',
  'link:igreels': '@jonmacreels bio link (jonmac.ai/igreels)' };
const pieceTitle = (p) => (p.platform === 'ig' && Object.hasOwn(IG_ACCOUNTS, p.external_id) ? IG_ACCOUNTS[p.external_id] : p.title);
const pieceOut = (origin, p) => ({ id: p.id, platform: p.platform, external_id: p.external_id, title: pieceTitle(p), url: p.url, thumbnail: p.thumbnail, posted_at: p.posted_at, format: p.format, duration_sec: p.duration_sec ?? null, tags: parseTags(p.tags), link: linkOf(origin, p) });
const rangeOut = (rg) => ({ range: rg.range, from: rg.from, to: rg.to, tz: TZ });

// ---- Track filters (t_2fc16a7e94424c35, Jon 12-13): platform and channel/account, shared by Overview, Landing pages,
// Recent sales and the platform pages. ?platform=<code> and ?account=<code>:<account> (the account names its platform).
// A piece's account is tr_pieces.account, else an IG bio-link piece's account; a short link's is its owner piece's
// (linkOwners), else a bio link's; a sale no piece holds keeps its platform (Skool's Joined from or the click) and has
// an account only through the piece claimLoose puts it on. Pieces and links with no account count under All accounts only.
const BIO_PIECE_ACCOUNT = { 'link:ig': 'jonmacbiz', 'link:ig2': 'jonmacofficial', 'link:igai': 'jonmac.ai', 'link:igdaily': 'jonmacdaily', 'link:igmore': 'morejonmac', 'link:igdoes': 'jonmacdoesai', 'link:igreels': 'jonmacreels' };
const ACCOUNT_RE = /^[a-z0-9._-]{1,80}$/; // the account names the filter offers and takes (track.js ACCT_RE)
export const pieceAccount = (p) => (p ? String(p.account || (p.platform === 'ig' && BIO_PIECE_ACCOUNT[p.external_id]) || '').toLowerCase() || null : null);
export const NO_SCOPE = Object.freeze({ platform: null, account: null, on: false });
export function parseScope(sp) {
  const rawP = String(sp.get('platform') || '').trim(), rawA = String(sp.get('account') || '').trim();
  const plat = (x) => (/^[a-z]{1,12}$/i.test(x) ? platformCode(x) : null); // a code or a name (youtube), nothing stripped
  let platform = rawP ? plat(rawP) : null;
  if (rawP && !platform) throw new Bad(400, 'Bad platform');
  let account = null;
  if (rawA) {
    const i = rawA.indexOf(':');
    const code = i > 0 ? plat(rawA.slice(0, i)) : null;
    account = i > 0 ? rawA.slice(i + 1).trim().toLowerCase() : '';
    if (!code || !ACCOUNT_RE.test(account)) throw new Bad(400, 'Bad account: use <platform>:<account>, e.g. yt:jon-mac');
    if (platform && platform !== code) throw new Bad(400, 'Bad account: it is on another platform than platform=');
    platform = code;
  }
  return platform ? { platform, account, on: true } : NO_SCOPE;
}
const scopeOut = (sc, na = []) => (sc.on ? { platform: sc.platform, account: sc.account, not_applicable: na } : null);
const inScope = (sc, code, acct) => !sc.on || (code === sc.platform && (!sc.account || acct === sc.account));
const pieceIn = (sc, p) => inScope(sc, p?.platform, pieceAccount(p));
// Short link test for the scope: platform by its /track group code; account by its owner piece (bio links: their link:ig* piece),
// the same rule as the platform page's rows and claimLoose, so Overview and the platform page agree.
// pieces = every tr_pieces row (all columns), links = linkStats rows.
async function linkScope(db, sc, pieces, links) {
  if (!sc.on) return () => true;
  if (!sc.account) return (l) => l.code === sc.platform;
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const own = await linkOwners(db, pieces.filter((p) => p.platform === sc.platform), links.filter((l) => l.code === sc.platform));
  return (l) => l.code === sc.platform && pieceAccount(byId.get(own.get(l.slug))) === sc.account;
}
// A loose sale (looseOf, claimLoose already run) in the scope. byId = pieces by id.
const looseIn = (sc, byId) => (x) => inScope(sc, x.code, x.piece != null ? pieceAccount(byId.get(x.piece)) : null);
// Every short link's and word's platform and account (QC 12-13: the filters on Short links, Leads, Insights, Competitors
// and macframes.io): slug -> { platform, account }. A /track link: its group code, and the account of the piece that owns
// it (linkOwners, the same rule as linkScope); a word only Track pieces hold (tr_slug_pieces, e.g. macframes.io/<word>):
// its piece's platform and account. A link no piece owns has no account (counts under All accounts only).
// Light: the /track links (no click or lead counts) and tr_slug_pieces read once.
export async function slugScopes(db) {
  const [links, pieces, held] = await Promise.all([
    trackerLinks(db).then(({ L }) => L.map((l) => ({ slug: l.slug, title: l.title, youtube_url: l.youtube_url, code: GROUP_CODE[platformOf(l)] || null }))),
    db.prepare('SELECT * FROM tr_pieces').all().then((r) => r.results || []),
    db.prepare('SELECT slug, piece_id FROM tr_slug_pieces').all().then((r) => r.results || [], () => []), // before migration 0045
  ]);
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const out = new Map();
  for (const code of new Set(links.map((l) => l.code).filter(Boolean))) {
    const mine = links.filter((l) => l.code === code);
    const own = await linkOwners(db, pieces.filter((p) => p.platform === code), mine, held);
    for (const l of mine) out.set(String(l.slug).toLowerCase(), { platform: code, account: pieceAccount(byId.get(own.get(l.slug))) });
  }
  for (const l of links) if (!out.has(String(l.slug).toLowerCase())) out.set(String(l.slug).toLowerCase(), { platform: null, account: null });
  for (const r of held) {
    const k = String(r.slug || '').toLowerCase(), p = byId.get(r.piece_id);
    if (k && p && !out.has(k)) out.set(k, { platform: p.platform, account: pieceAccount(p) });
  }
  return out;
}
// slug -> in the scope (a slug with no known platform: never in a filter, only under All).
export const slugIn = (sc, map) => (slug) => { const x = map.get(String(slug || '').toLowerCase()); return !sc.on || (!!x && !!x.platform && inScope(sc, x.platform, x.account)); };
// macframes.io visits and Form replies: the platform their source names (src/mftrack.js sourceLabel), when it is one.
export const SOURCE_PLATFORM = { youtube: 'yt', instagram: 'ig', facebook: 'fb', tiktok: 'tt', x: 'x', linkedin: 'li', threads: 'th' };
// macframes.io in a scope: a visit by the word it landed with (macframes.io/<word> -> its piece), else (no word, or a word
// no piece holds) by the platform its source names: platform filter only, as such a visit has no account. Word rows by
// their piece. Leads follow their visitor's visits (src/mftrack.js mfAggregate). null when no filter is on.
export async function mfScope(db, sc) {
  if (!sc.on) return null;
  const map = await slugScopes(db);
  const wordIn = slugIn(sc, map);
  const visitIn = (e) => { const w = e.word && map.get(String(e.word).toLowerCase()); return w && w.platform ? inScope(sc, w.platform, w.account) : !sc.account && SOURCE_PLATFORM[e.source] === sc.platform; };
  const placed = (word) => !!map.get(String(word || '').toLowerCase())?.platform; // the word has a video (a piece with a platform)
  return { visitIn, wordIn, placed, out: scopeOut(sc) };
}
// Form replies (src/mf_replies.js) in a scope: by the lead's first-touch word (mf_lead_touch.first_word), else by its utm_source.
async function scopeReplies(db, data, sc) {
  if (!sc.on || !data?.rows) return data;
  const s = await mfScope(db, sc);
  const ids = [...new Set(data.rows.map((r) => r.lead_id).filter(Boolean))];
  const words = new Map();
  if (ids.length) {
    const r = await db.prepare('SELECT lead_id, first_word FROM mf_lead_touch WHERE lead_id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)).all().catch(() => ({ results: [] }));
    for (const x of r.results || []) if (x.first_word) words.set(x.lead_id, x.first_word);
  }
  const rows = data.rows.filter((r) => s.visitIn({ word: words.get(r.lead_id) || null, source: sourceLabel({ utm_source: r.utm_source }) }));
  return { ...data, rows, scope: s.out };
}
// The Short links tab (/track/api/data, src/skool.js trackerData) in a scope: its link rows by slug; its sales by their link,
// and a sale with no link by the platform Skool's "Joined from" names (platform filter only, as on Overview).
export async function scopeTracker(db, data, sc) {
  if (!sc.on) return data;
  const isIn = slugIn(sc, await slugScopes(db));
  const sales = (data.sales || []).filter((s) => (s.slug ? isIn(s.slug) : !sc.account && s.platform === sc.platform));
  const sum = (k) => Math.round(sales.reduce((t, x) => t + (Number(x[k]) || 0), 0) * 100) / 100;
  return { ...data, rows: (data.rows || []).filter((r) => isIn(r.slug)), sales, unattributed: sales.filter((x) => !x.slug).length, revenue: sum('amount'), revenue_est: sum('amount_est'), scope: scopeOut(sc) };
}
// The Short links and Leads tabs' numbers in a scope, counts only (no emails): the same trackerData + scopeTracker and
// leadsData + slugIn the tabs read through /track/api/data and /track/api/leads (session only), for bot-token checks.
async function linkTotals(db, sc, nowMs) {
  const d = await scopeTracker(db, await trackerData(db, nowMs), sc);
  const isIn = sc.on ? slugIn(sc, await slugScopes(db)) : null;
  const L = await leadsData(db, { keep: isIn && ((r) => isIn(r.first_word || r.first_slug)) });
  const sum = (f) => d.rows.reduce((s, r) => s + (Number(f(r)) || 0), 0);
  return { ok: true, scope: scopeOut(sc), links: d.rows.length, clicks_7d: sum((r) => r.clicks?.d7), clicks_30d: sum((r) => r.clicks?.d30), clicks_all: sum((r) => r.clicks?.all),
    leads_captured: sum((r) => r.emails), sales: d.sales.length, revenue: d.revenue, unattributed: d.unattributed, lead_people: L.total };
}
// The filter lists: every platform Track knows (tr_platforms, plus any other platform a piece has) and every account.
async function filterLists(db) {
  const [plats, rows] = await Promise.all([
    db.prepare('SELECT code, name FROM tr_platforms ORDER BY created_at, code').all().then((r) => r.results || []),
    db.prepare("SELECT platform, account, external_id, COUNT(*) n FROM tr_pieces GROUP BY platform, account, CASE WHEN account IS NULL AND platform = 'ig' AND external_id LIKE 'link:%' THEN external_id END").all().then((r) => r.results || []),
  ]);
  const platforms = plats.map((p) => ({ code: p.code, name: p.name }));
  for (const r of rows) if (r.platform && !platforms.some((p) => p.code === r.platform)) platforms.push({ code: r.platform, name: PLATFORM_LABEL[r.platform] || r.platform });
  const acc = new Map();
  for (const r of rows) {
    const a = pieceAccount(r);
    if (!a || !ACCOUNT_RE.test(a)) continue; // an account the URL could not carry is left out (counts under All)
    const k = `${r.platform}:${a}`;
    const x = acc.get(k) || acc.set(k, { value: k, platform: r.platform, account: a, pieces: 0 }).get(k);
    x.pieces += r.n;
  }
  const order = new Map(platforms.map((p, i) => [p.code, i]));
  return { ok: true, platforms, accounts: [...acc.values()].sort((a, b) => (order.get(a.platform) ?? 99) - (order.get(b.platform) ?? 99) || a.account.localeCompare(b.account)) };
}

// Sales no piece claims (t_ba3f6a651f894329): they still count in the totals, and on the platform Skool's "Joined from"
// names when it is one (code). known = Skool named any source (YouTube, Skool network, Google, Direct, ...).
// Click fallback (t_b186ff189c6741d1, 11-30): when Skool names no platform (Direct, Google, Skool discovery, unknown), the
// sale takes the platform of the link /track's 24 h last-click estimate credits (src/skool.js lastClickCodes). Skool's
// platform always wins when it names one. slug = that estimate's link, kept only when its platform is the sale's, so a
// piece that owns the link (linkOwners) can show the sale on its row (t_b186ff189c6741d1, 11-30; sales rows never change).
// Geo + YouTube most-clicks (t_2180120c61c247af, Jon 12-06): YouTube joins credit the most-clicked YouTube link in the
// buyer's city, then country, in 24 h (no location: global most YouTube clicks), else fall back to the geo rule. Non-YT
// joins credit the last click from city, then country, on their platform; never a click from another country (src/skool.js lastClicks).
// Renewals implied by tr_skool_members LTV in rg that have no matching row in tr_sales (read-time only: rows never change).
async function unrecordedRenewals(db, rg, nowMs) {
  const [members, recorded] = await Promise.all([
    skoolMembers(db).catch(() => []),
    db.prepare("SELECT id, at, amount FROM tr_sales WHERE source = 'skool' AND kind = 'renewal'").all().then((r) => r.results || [], () => []),
  ]);
  return missingSkoolRenewals(members, recorded, rg.fromUtc ? Date.parse(rg.fromUtc) : null, Date.parse(rg.toUtc), nowMs);
}
async function looseSales(db, rg, nowMs = Date.now()) {
  const lumped = await lumpedJson(db, nowMs);
  const read = (loc) => db.prepare(`SELECT s.source, s.kind, ${AMT('s.')} amount, s.at, s.email, m.joined_from${loc} FROM tr_sales s
    LEFT JOIN tr_skool_members m ON s.source = 'skool' AND m.member_id = substr(s.id, 7, instr(substr(s.id, 7), ':') - 1)
    WHERE (s.matched_piece IS NULL OR NOT s.${CREDITED}) AND s.at >= ? AND s.at < ? LIMIT 20000`).bind(lumped, rg.fromUtc, rg.toUtc).all();
  const [rows, missing] = await Promise.all([
    read(', m.location, m.survey_json').catch(() => read('')).then((r) => r.results), // location, survey_json: migration 0059
    unrecordedRenewals(db, rg, nowMs),
  ]);
  return looseOf(db, [...rows, ...missing]);
}
// Read-time email match for historical unmatched sales (t_fd5b06227d564a45): when a non-hidden skool_leads row matches
// sale.email within 30 days before sale.at, credit its video directly (high confidence, never /free or /waitlist).
async function applyLeadMatches(db, candidates) {
  const emails = [...new Set(candidates.map((c) => c.email))];
  if (!emails.length) return;
  try {
    const read = (cols) => db.prepare(`SELECT ${cols} FROM skool_leads WHERE lower(email) IN (SELECT value FROM json_each(?)) ORDER BY at DESC LIMIT 5000`)
      .bind(JSON.stringify(emails)).all();
    let rows;
    try { rows = (await read('slug, email, at, ip, ua, v')).results || []; }
    catch { rows = (await read('slug, email, at, ip, ua')).results || []; }
    const visible = rows.filter((r) => !hiddenLead(r));
    if (!visible.length) return;
    const byEmail = new Map();
    for (const r of visible) {
      const em = low(r.email);
      if (!em) continue;
      if (!byEmail.has(em)) byEmail.set(em, []);
      byEmail.get(em).push(r);
    }
    const pending = [];
    for (const { x, email } of candidates) {
      const saleMs = Date.parse(x.at);
      if (!Number.isFinite(saleMs)) continue;
      const fromMs = saleMs - WINDOW_DAYS * 864e5;
      const mine = (byEmail.get(email) || []).filter((r) => { const t = Date.parse(r.at); return Number.isFinite(t) && t <= saleMs && t >= fromMs; });
      if (mine.length) pending.push({ x, fromMs, mine });
    }
    if (!pending.length) return;
    const links = await linkStats(db);
    const codeOf = new Map(links.filter((l) => l.code && !GENERIC_LEADS.has(l.slug)).map((l) => [l.slug, l.code]));
    if (!codeOf.size) return;
    let F = null;
    for (const { x, fromMs, mine } of pending) {
      for (const r of mine) {
        let slug = null;
        if (GENERIC_LEADS.has(r.slug)) {
          const v = low(r.v);
          if (v && !GENERIC_LEADS.has(v)) {
            if (codeOf.has(v)) slug = v;
          } else if (r.ip) {
            const leadMs = Date.parse(r.at);
            if (Number.isFinite(leadMs)) {
              F ??= await clickFilter(db, 'skool_clicks', 'k');
              const minAt = iso(Math.max(leadMs - ESTIMATE_HOURS * 3600e3, fromMs));
              try {
                const cs = (await db.prepare(`SELECT k.slug FROM skool_clicks k WHERE k.ip = ? AND k.at >= ? AND k.at <= ? AND ${F.saleClause} ORDER BY k.at DESC LIMIT 20`)
                  .bind(r.ip, minAt, r.at, ...F.params).all()).results || [];
                const hit = cs.find((c) => !GENERIC_LEADS.has(c.slug) && codeOf.has(c.slug));
                if (hit) slug = hit.slug;
              } catch { /* older schema without ip */ }
            }
          }
        } else if (codeOf.has(freeLeadWord(r.slug) || r.slug)) {
          slug = freeLeadWord(r.slug) || r.slug; // a free-<word> sign-up is its word's lead (src/freefunnel.js)
        }
        if (slug) { x.by = 'email'; x.code = codeOf.get(slug); x.slug = slug; x.lead_page = r.slug; x.lead_at = r.at; break; } // lead_page, lead_at: where and when the email was given (Landing pages tab)
      }
    }
  } catch { /* skool_leads absent in minimal schemas */ }
}
// Skool join answer (Jon 2026-12-10, t_920c92d437634b45: a $39 YouTube join whose buyer wrote "This one: youtu.be/<id>" sat
// on another video by the 24 h estimate): a sale whose buyer names a video in the join answer ("which video sent you here?",
// tr_skool_members.survey_json; a Zapier skool_answers row wins) counts on that video, ahead of the estimate, whose clicks
// can be anyone's. A YouTube id in the answer that is a Track piece first, else src/skool.js matchAnswer (jonmac.ai link,
// link word, title, one clear fuzzy winner) through the link's owner piece. Only a real video or post counts (isContentPiece);
// anything else keeps the estimate. Sets x.by = 'answer', x.answer_piece, x.code (its platform) and x.slug (when a link).
const YT_IDS = /(?:youtube\.com\/(?:watch\?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/gi;
async function applyAnswerMatches(db, cands, pre = {}) {
  const emails = [...new Set(cands.map((c) => low(c.row.email)).filter(Boolean))];
  const zap = new Map();
  if (emails.length) {
    try {
      for (const r of (await db.prepare('SELECT email, answer FROM skool_answers WHERE lower(email) IN (SELECT value FROM json_each(?)) ORDER BY at').bind(JSON.stringify(emails)).all()).results || []) zap.set(low(r.email), r.answer);
    } catch { /* skool_answers absent in minimal schemas */ }
  }
  const want = cands.map(({ x, row }) => ({ x, answer: String(zap.get(low(row.email)) || surveyVideoAnswer(row.survey_json) || '').trim() })).filter((c) => c.answer);
  if (!want.length) return;
  const pieces = pre.pieces || (await db.prepare('SELECT * FROM tr_pieces').all()).results || [];
  const links = pre.links || await linkStats(db);
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const ytPiece = new Map(pieces.filter((p) => p.platform === 'yt' && p.external_id).map((p) => [p.external_id, p]));
  const owners = new Map(); // platform code -> linkOwners
  const matched = new Map(); // answer -> matchAnswer slug
  for (const { x, answer } of want) {
    let p = null, slug = null;
    for (const m of answer.matchAll(YT_IDS)) if ((p = ytPiece.get(m[1]) || null)) break;
    if (!p) {
      if (!matched.has(answer)) matched.set(answer, matchAnswer(answer, links)); // same answer, one match per read
      slug = matched.get(answer);
      const code = slug ? links.find((l) => l.slug === slug)?.code : null;
      if (code) {
        if (!owners.has(code)) owners.set(code, await linkOwners(db, pieces.filter((q) => q.platform === code), links.filter((l) => l.code === code)));
        p = byId.get(owners.get(code).get(slug)) || null;
      }
    }
    if (p && isContentPiece(p)) Object.assign(x, { by: 'answer', answer_piece: p.id, code: p.platform, slug });
  }
}
// rows: unmatched tr_sales rows (source, kind, amount, at, email?, joined_from, location), in order; one looseSales row each.
async function looseOf(db, rows, pre = {}) {
  const out = rows.map((r) => {
    const src = joinedFrom(r.joined_from);
    const x = { code: src?.code || null, known: !!src, said: src?.label || null, source: r.source, at: r.at, kind: r.kind, amt: r.kind === 'cancel' ? 0 : Number(r.amount) || 0,
      cc: parseLocation(r.location).cc };
    if (r.kind === 'renewal') Object.assign(x, { code: null, renewal: true }); // no platform, no piece: "Renewal, no source"
    return x;
  });
  const emailCandidates = [];
  for (let i = 0; i < out.length; i++) {
    const x = out[i], em = low(rows[i].email);
    if (x.at && !x.renewal && x.kind !== 'cancel' && em) emailCandidates.push({ x, email: em });
  }
  if (emailCandidates.length) await applyLeadMatches(db, emailCandidates);
  const answerCandidates = out.map((x, i) => ({ x, row: rows[i] })).filter(({ x, row }) => x.at && x.kind === 'join' && row.source === 'skool' && x.by !== 'email'); // the answer is about the join only
  if (answerCandidates.length) await applyAnswerMatches(db, answerCandidates, pre).catch((err) => console.error('skool answer match', err));
  const timed = out.filter((x) => x.at && !x.renewal && x.kind !== 'cancel' && x.by !== 'email' && x.by !== 'answer'); // renewals, cancels, email- and answer-matched sales get no 24 h last-click guess
  const loc = new Map(out.map((x, i) => [x, rows[i].location])); // Skool's location stays off the rows (no buyer detail in JSON)
  const isContent = timed.length ? await contentSlugs(db, pre).catch(() => null) : null; // Track attribution rule (contentSlugs)
  const hits = await lastClicks(db, timed.map((x) => ({ at: x.at, location: loc.get(x), code: x.code })), isContent);
  timed.forEach((x, i) => {
    let c = hits[i];
    // Skool names the platform and the content click is on another one: keep the old same-platform pick (never lose a piece).
    if (c && x.code && c.code !== x.code && c.raw_slug && c.raw_code === x.code) c = { ...c, slug: c.raw_slug, code: c.raw_code, content: false };
    if (c) x.click = c; // kept for the how-matched view (src/trackv2_match.js)
    if (!c?.code) return;
    if (!x.code) { x.code = c.code; x.by = 'click'; }
    if (x.code === c.code) x.slug = c.slug;
    if (c.raw_slug && x.code === c.raw_code) x.raw_slug = c.raw_slug; // the pure last click, for audit
  });
  return out;
}
// Sets x.piece and x.method on each loose sale the platform view puts on a piece (trackv2_match.js loosePiece), so recent
// sales and Home's Unmatched buckets use the same rule. Returns the pieces by id.
async function claimLoose(db, loose, pre = {}) {
  const named = loose.filter((x) => x.answer_piece != null && x.kind !== 'cancel'); // applyAnswerMatches: the buyer named it
  const codes = [...new Set(loose.filter((x) => x.answer_piece == null && x.code && x.slug && x.kind !== 'cancel').map((x) => x.code))];
  if (!codes.length && !named.length) return new Map();
  const pieces = pre.pieces || (await db.prepare('SELECT * FROM tr_pieces').all()).results;
  for (const x of named) { x.piece = x.answer_piece; x.method = looseMethod(x); }
  const links = codes.length ? pre.links || await linkStats(db) : [];
  for (const code of codes) {
    const own = await linkOwners(db, pieces.filter((p) => p.platform === code), links.filter((l) => l.code === code));
    for (const x of loose) {
      if (x.code !== code || x.answer_piece != null) continue;
      const id = loosePiece(x, own);
      if (id != null) { x.piece = id; x.method = looseMethod(x); }
      if (x.raw_slug && x.kind !== 'cancel') x.raw_piece = own.get(x.raw_slug) ?? null;
    }
  }
  return new Map(pieces.map((p) => [p.id, p]));
}
const addSale = (m, x) => { m[KIND_FIELD[x.kind]] += 1; m.revenue += x.amt; if (x.kind === 'upsell') m.upsell_revenue += x.amt; if (x.kind === 'renewal') m.renewal_revenue += x.amt; };
// No source = joins with no platform code: exactly the sales on the Other / no source tile.
const noSourceOf = (loose) => loose.filter((x) => !x.code && x.kind === 'join').length;
// Home's Unmatched rows and their total: loose sales no piece claims (claimLoose already run), cancels left out.
function unmatchedOf(loose) {
  const unmatched = unmatchedBuckets(loose.filter((x) => x.piece == null));
  return { unmatched, off: { sales: unmatched.reduce((n, b) => n + b.sales, 0), revenue: r2(unmatched.reduce((n, b) => n + b.revenue, 0)) } };
}

// Unmatched bucket (owner: "all sales must be tracked 100%"): every sale no piece claims, one row per Skool "Joined from",
// so matched + these rows = the totals. sales = paid sales (joins, renewals, upsells); cancels are not sales.
const SOURCE_NAME = { skool: 'Skool', commas: 'Commas' };
export const unmatchedLabel = (x) => (x.kind === 'renewal' ? NO_SOURCE_RENEWAL : x.source === 'skool' || !x.source ? `Unmatched (Skool says ${x.said || 'nothing'})` : `Unmatched (${SOURCE_NAME[x.source] || x.source})`);
export function unmatchedBuckets(loose) {
  const by = new Map();
  for (const x of loose) {
    if (x.kind === 'cancel') continue;
    const label = unmatchedLabel(x);
    const b = by.get(label) || by.set(label, { label, sales: 0, joins: 0, revenue: 0 }).get(label);
    b.sales += 1; if (x.kind === 'join') b.joins += 1; b.revenue += x.amt;
  }
  return [...by.values()].map((b) => ({ ...b, revenue: r2(b.revenue) })).sort((a, b) => b.sales - a.sales || a.label.localeCompare(b.label));
}

// Recent sales, newest first, matched or not: Vancouver time, kind, amount, source (Skool's Joined from, Commas), the piece
// and how sure the match is, by the same rule as /sales?platform= (src/trackv2_match.js: a stored click, else loosePiece);
// "no source" = no piece. No buyer names or emails.
const whenFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const localTime = (at) => {
  const t = Date.parse(at || '');
  if (!Number.isFinite(t)) return null;
  const p = Object.fromEntries(whenFmt.formatToParts(t).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}`;
};
export const RECENT_MAX = 200;
// A sale's stored click: a tr_clicks row, or a word-link click (matchSale: matched_click = -skool_clicks.id). {CLICK},
// {VID} and {EMAIL} in sql; before migration 0059 (no skool_clicks.visitor_id) the old tr_clicks-only join.
async function withClick(db, sql, args) {
  const leadEmail = `COALESCE(v.email, CASE WHEN s.matched_piece IS NOT NULL AND s.email IS NOT NULL AND (s.ig_handle IS NULL OR v.ig_handle IS NULL OR lower(v.ig_handle) <> lower(s.ig_handle)) AND (s.matched_click IS NULL OR s.matched_click < 0)`
    + ` AND EXISTS (SELECT 1 FROM skool_leads l WHERE lower(l.email) = lower(s.email) AND l.at <= s.at AND l.at >= strftime('%Y-%m-%dT%H:%M:%fZ', s.at, '-${WINDOW_DAYS} days')) THEN lower(s.email) END)`;
  const run = (join, vid, email) => db.prepare(sql.replace('{CLICK}', join).replace('{VID}', vid).replace('{EMAIL}', email)).bind(...args).all();
  try {
    return (await run('LEFT JOIN tr_clicks c ON c.id = s.matched_click LEFT JOIN skool_clicks k ON s.matched_click < 0 AND k.id = -s.matched_click LEFT JOIN tr_visitors v ON v.visitor_id = COALESCE(c.visitor_id, k.visitor_id)', 'COALESCE(c.visitor_id, k.visitor_id)', leadEmail)).results || [];
  } catch {
    return (await run('LEFT JOIN tr_clicks c ON c.id = s.matched_click LEFT JOIN tr_visitors v ON v.visitor_id = c.visitor_id', 'c.visitor_id', 'v.email')).results || [];
  }
}
export async function recentSales(db, rg, limit = 50, nowMs = Date.now(), sc = NO_SCOPE) {
  const n = Math.min(RECENT_MAX, Math.max(1, Number(limit) | 0 || 50));
  if (!sc.on) return { ok: true, ...rangeOut(rg), tz: TZ, sales: (await salesAttributed(db, rg, n, nowMs)).map((s) => s.out), limit: n };
  const keep = await saleScope(db, sc);
  return { ok: true, ...rangeOut(rg), tz: TZ, sales: (await salesAttributed(db, rg, 50000, nowMs)).filter(keep).slice(0, n).map((s) => s.out), limit: n, scope: scopeOut(sc) };
}
// salesAttributed row test for the scope: the sale's platform (its piece's, else Skool's Joined from or the click, as on
// Overview's tiles) and its piece's account.
async function saleScope(db, sc) {
  if (!sc.on) return () => true;
  const byId = sc.account ? new Map(((await db.prepare('SELECT id, platform, external_id, account FROM tr_pieces').all()).results || []).map((p) => [p.id, p])) : new Map();
  return (s) => inScope(sc, s.code, s.piece != null ? pieceAccount(byId.get(s.piece)) : null);
}
// The Track attribution fields of one sale (Jon 2026-12-10, t_892bb9d754cd4732), the same on the API and in tr_sales:
// attributed_piece = the piece the sale counts on (last content-piece click; hub/bio/link-only only as fallback),
// attribution_rule = 'last_content_click' | 'last_click_fallback' | 'email_lead' | 'skool_answer' (the buyer named the
// video in Skool's join answer: applyAnswerMatches) | null (no piece),
// raw_last_click_piece = the piece of the pure last click (audit; null when unknown or none).
function attribFields(r, x, p, rawStored) {
  if (r.matched_piece != null) {
    return { attributed_piece: r.matched_piece, attribution_rule: isContentPiece({ platform: r.platform, external_id: r.external_id }) ? RULE_CONTENT : RULE_FALLBACK,
      raw_last_click_piece: rawStored.has(r.id) ? rawStored.get(r.id) : r.matched_piece };
  }
  const raw = x?.raw_slug ? x.raw_piece ?? null : p ? p.id : null;
  if (!p) return { attributed_piece: null, attribution_rule: null, raw_last_click_piece: raw };
  const rule = x.method === 'email' ? 'email_lead' : x.method === 'answer' ? 'skool_answer' : x.click?.content ? RULE_CONTENT : RULE_FALLBACK;
  return { attributed_piece: p.id, attribution_rule: rule, raw_last_click_piece: rule === 'email_lead' || rule === 'skool_answer' ? p.id : raw };
}
// Sales in rg, newest first (up to n), each { id, out } with out = the recent-sales row (no buyer detail) incl. attribFields.
async function salesAttributed(db, rg, n, nowMs = Date.now(), only = null) {
  const lumped = await lumpedJson(db, nowMs);
  const q = (loc) => withClick(db, `SELECT s.id, s.source, s.kind, ${AMT('s.')} amount, s.currency, s.at, s.visitor_id, s.email, s.ig_handle, s.matched_piece, s.matched_click, p.platform, p.external_id, p.title,
      {VID} click_vid, {EMAIL} click_email, v.ig_handle click_ig, m.joined_from${loc}
    FROM tr_sales s LEFT JOIN tr_pieces p ON p.id = s.matched_piece {CLICK}
    LEFT JOIN tr_skool_members m ON s.source = 'skool' AND m.member_id = substr(s.id, 7, instr(substr(s.id, 7), ':') - 1)
    WHERE s.at >= ? AND s.at < ? ORDER BY s.at DESC, s.id LIMIT ?`, [lumped, rg.fromUtc, rg.toUtc, n]);
  const [dbRows, missing] = await Promise.all([
    q(', m.location, m.survey_json').catch(() => q('')), // location, survey_json: migration 0059; never copied to JSON output
    unrecordedRenewals(db, rg, nowMs),
  ]);
  const rows = [...dbRows, ...missing]
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : String(a.id || '') < String(b.id || '') ? -1 : String(a.id || '') > String(b.id || '') ? 1 : 0))
    .filter((r) => !only || only.has(r.id)) // saveAttribution: only the sales it stores
    .slice(0, n);
  for (const r of rows) if (r.kind === 'renewal') r.matched_piece = null; // read-time only: a renewal never sits on a piece
  const free = rows.filter((r) => r.matched_piece == null);
  const pre = {}; // read once for contentSlugs and claimLoose; older schemas: each reads (or skips) on its own as before
  if (free.length) try { pre.pieces = (await db.prepare('SELECT * FROM tr_pieces').all()).results || []; pre.links = await linkStats(db); } catch { delete pre.pieces; delete pre.links; }
  const loose = await looseOf(db, free, pre);
  const byId = await claimLoose(db, loose, pre);
  const est = new Map(free.map((r, i) => [r, loose[i]]));
  const rawStored = new Map(); // matchSale's stored pure last click (migration 0064); none before it
  const storedIds = rows.filter((r) => r.matched_piece != null && r.id).map((r) => r.id);
  if (storedIds.length) {
    try {
      for (const s of (await db.prepare('SELECT id, raw_last_click_piece FROM tr_sales WHERE id IN (SELECT value FROM json_each(?)) AND attribution_rule IS NOT NULL').bind(JSON.stringify(storedIds)).all()).results || []) rawStored.set(s.id, s.raw_last_click_piece);
    } catch { /* before migration 0064 */ }
  }
  return rows.map((r) => {
    const said = r.source === 'skool' ? joinedFrom(r.joined_from)?.label || null : null;
    const out = { at: r.at, time: localTime(r.at), tz: TZ, kind: r.kind, amount: r.amount == null ? null : r2(Number(r.amount)), currency: r.currency || 'USD',
      source: SOURCE_NAME[r.source] || r.source, joined_from: said, piece: null, confidence: 'no source', match: 'no source' };
    const x = est.get(r);
    const p = r.matched_piece == null && x?.piece != null ? byId.get(x.piece) : null;
    Object.assign(out, attribFields(r, x, p, rawStored));
    if (r.matched_piece != null) {
      const method = matchedBy(r);
      out.piece = { id: r.matched_piece, platform: r.platform, external_id: r.external_id ?? null, title: r.title == null ? null : pieceTitle(r) };
      out.confidence = METHODS[method].confidence;
      out.match = method === 'stored' ? 'tracked click (details gone)' : `tracked click (${method === 'visitor' ? 'same browser' : method === 'email' ? 'same email' : 'same IG handle'})`;
      return { id: r.id, out, via: { click: r.matched_click ?? null, piece: r.matched_piece }, code: r.platform ?? null, piece: r.matched_piece };
    }
    if (p) { // same rule as /sales?platform= (trackv2_match.js)
      out.piece = { id: p.id, platform: p.platform, external_id: p.external_id ?? null, title: pieceTitle(p) };
      out.attributed_slug = x.slug || null;
      out.confidence = METHODS[x.method].confidence;
      out.method = x.method;
      out.match = x.method === 'email' ? 'tracked click (same email)' : howText(x.method, x.code);
      if (METHODS[x.method].estimated) out.estimated = true;
      return { id: r.id, out, via: { slug: x.slug || null, lead_page: x.by === 'email' ? x.lead_page || null : null, lead_at: x.by === 'email' ? x.lead_at || null : null, piece: p.id }, code: x.code ?? null, piece: p.id }; // via: the link (Landing pages tab)
    }
    out.unmatched = unmatchedLabel({ source: r.source, said, kind: r.kind });
    if (r.kind === 'renewal') out.match = NO_SOURCE_RENEWAL.toLowerCase();
    return { id: r.id, out, via: null, code: x?.code ?? null, piece: null };
  });
}

// Store each sale's Track attribution (attribFields) in tr_sales.attributed_piece / attribution_rule / raw_last_click_piece /
// attributed_at (migration 0064), so MacFrames, which reads D1 itself, reads Track's answer. Writes only those four columns;
// matched_piece, matched_click and click rows are never touched. all = every sale, else only sales never stored yet.
// Returns { checked, written, changed } (changed = attributed_piece differs from what was stored before).
const REFRESH_DAYS = 3;
export async function saveAttribution(db,{ all = false, limit = 5000 } = {}, nowMs = Date.now()) {
  const rg = { fromUtc: '0000', toUtc: '9999' };
  // Besides never-stored sales, the last REFRESH_DAYS of estimated or empty answers are stored again (t_920c92d437634b45:
  // a sale stored as "no piece" before its video's piece, or its buyer's join answer, reached Track stayed empty for MacFrames).
  const want = all ? null : new Set(((await db.prepare(`SELECT id FROM tr_sales WHERE attributed_at IS NULL
    OR (at >= ? AND matched_piece IS NULL AND (attribution_rule IS NULL OR attribution_rule IN (?, ?))) ORDER BY attributed_at IS NOT NULL, attributed_at LIMIT ?`)
    .bind(iso(nowMs - REFRESH_DAYS * 864e5), RULE_CONTENT, RULE_FALLBACK, limit).all()).results || []).map((r) => r.id));
  if (want && !want.size) return { checked: 0, written: 0, changed: 0 };
  // A sale matchSale credited before this rule (stored match, no rule yet): re-run it under the rule; it keeps the pure
  // last click in raw_last_click_piece. None on live D1 at the rule's start (2026-12-10: matched_piece NULL on every sale).
  const old = ((await db.prepare("SELECT id FROM tr_sales WHERE matched_piece IS NOT NULL AND attribution_rule IS NULL AND kind <> 'renewal' LIMIT 10").all()).results || [])
    .filter((r) => !want || want.has(r.id));
  for (const r of old) {
    // Keep the old pick first, so it survives even if the re-run finds no click any more.
    await db.prepare('UPDATE tr_sales SET raw_last_click_piece = matched_piece WHERE id = ?').bind(r.id).run();
    await matchSale(db, r.id);
  }
  const prev = new Map(((await db.prepare('SELECT id, attributed_piece FROM tr_sales').all()).results || []).map((r) => [r.id, r.attributed_piece]));
  const list = (await salesAttributed(db, rg, Math.max(limit, prev.size), nowMs, want)).filter((s) => s.id && prev.has(s.id) && (!want || want.has(s.id)));
  const stmts = list.map(({ id, out }) => db.prepare('UPDATE tr_sales SET attributed_piece = ?, attribution_rule = ?, raw_last_click_piece = ?, attributed_at = ? WHERE id = ?')
    .bind(out.attributed_piece, out.attribution_rule, out.raw_last_click_piece, iso(nowMs), id));
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  return { checked: list.length, written: stmts.length, changed: list.filter(({ id, out }) => (prev.get(id) ?? null) !== out.attributed_piece).length };
}

// The jonmac.ai/track short links of a piece (src/skool.js linkStats rows): same platform, and the same YouTube video id or title.
const ytId = (u) => (String(u || '').match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/i) || [])[1] || '';
const normTitle = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Or an IG reel's caption names the link itself, e.g. "jonmac.ai/reanimateig" (t_4b2d210fc3194eb0). Never a bio link
// (jonmac.ai/ig, /tt, ...: those stay on the shared row) and never an empty slug (it would match any bare "jonmac.ai/").
// OLD_SOCIAL is read at call time: skool.js imports this module too, so it is not set yet while modules load.
const isBioSlug = (s) => Object.hasOwn(OLD_SOCIAL, s) || Object.values(OLD_SOCIAL).includes(s) || Object.hasOwn(SOCIAL, s);
const namesLink = (title, slug) => {
  const s = String(slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '');
  return !!s && !isBioSlug(s) && new RegExp(`jonmac[.]ai/${s}(?![a-z0-9-])`, 'i').test(String(title || ''));
};
export function linksOfPiece(p, links) {
  const id = ytId(p.url), t = normTitle(p.title);
  return links.filter((l) => l.code === p.platform && ((id && ytId(l.youtube_url) === id) || (t && normTitle(l.title) === t) || (p.platform === 'ig' && namesLink(p.title, l.slug))));
}
const addLinks = (m, ls) => { for (const l of ls) { m.clicks += l.clicks; m.unique_clicks += l.unique_clicks || 0; m.leads += l.leads; } };
// slug -> piece id over one platform's pieces (all of them, so filters never move a link): a tr_slug_pieces row
// (migration 0045) wins, else the first piece linksOfPiece matches, else a tie to a piece named after the link
// (src/shortlinks.js, migration 0050), so a real post that names the link later still takes it. links = that platform's linkStats rows.
async function linkOwners(db, pieces, links, held = null) {
  let rows = held || [];
  if (!held) try { rows = (await db.prepare('SELECT slug, piece_id FROM tr_slug_pieces').all()).results; } catch { /* before migration 0045 */ }
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const own = new Map();
  const tie = (named) => { for (const r of rows) if (byId.has(r.piece_id) && isPlaceholder(byId.get(r.piece_id)) === named && !own.has(r.slug) && links.some((l) => l.slug === r.slug)) own.set(r.slug, r.piece_id); };
  tie(false);
  for (const p of pieces) if (!isPlaceholder(p)) for (const l of linksOfPiece(p, links)) if (!own.has(l.slug)) own.set(l.slug, p.id); // its title names the link
  tie(true);
  return own;
}
// The description funnel split (src/freefunnel.js) of the given pieces over the range, from the /track reset like linkStats.
// own: linkOwners' slug -> piece id. Map(piece id -> split).
async function splitOf(db, rg, own, ids) {
  const since = await statsResetAt(db);
  const from = since && since > rg.fromUtc ? since : rg.fromUtc;
  const owners = new Map([...own].filter(([, id]) => ids.has(id)));
  return funnelSplit(db, owners, from, rg.toUtc);
}
// The Track attribution rule's link test (src/trackv2.js isContentPiece, Jon 2026-12-10): a short link is a content link
// when the piece that owns it (linkOwners, per platform) has a real video or post id, or it is a YouTube link that names
// a video id. Everything else (hubs such as /free or /macframes, /youtube, bio links, campaign links) is fallback only.
// Returns slug -> boolean; .slugs = the content set, .linkOnly = the links (with an owner piece) that are not content.
export async function contentSlugs(db, pre = {}) {
  const links = pre.links || await linkStats(db);
  const pieces = pre.pieces || (await db.prepare('SELECT * FROM tr_pieces').all()).results || [];
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const ok = new Set(), linkOnly = new Map();
  for (const code of new Set(links.map((l) => l.code).filter(Boolean))) {
    const own = await linkOwners(db, pieces.filter((p) => p.platform === code), links.filter((l) => l.code === code));
    for (const [slug, id] of own) (isContentPiece(byId.get(id)) ? ok.add(slug) : linkOnly.set(slug, id));
  }
  for (const l of links) if (l.code === 'yt' && ytId(l.youtube_url)) { ok.add(l.slug); linkOnly.delete(l.slug); }
  const f = (slug) => ok.has(slug);
  f.slugs = ok; f.linkOnly = linkOnly;
  return f;
}
// Track health (Jon 2026-12-01: "all short links are tracking links, always"): every short link no piece owns, so the same
// day's insights flag it. Root links by their platform (linkOwners, as the Track page counts them); /agenthq, /chat, /hq and /skool are pieces.
export async function untrackedLinks(db) {
  const links = await linkStats(db);
  const pieces = (await db.prepare('SELECT * FROM tr_pieces').all()).results;
  const out = [];
  for (const code of [...new Set(links.map((l) => l.code))]) {
    const mine = links.filter((l) => l.code === code);
    const own = code ? await linkOwners(db, pieces.filter((p) => p.platform === code), mine) : new Map();
    for (const l of mine) if (!own.has(l.slug)) out.push(l.slug);
  }
  for (const ext of PIECE_LINKS) if (!pieces.some((p) => p.platform === 'web' && p.external_id === ext && safeTarget(p.target_url))) out.push(ext);
  return out.sort();
}
const PIECE_LINKS = ['agenthq', 'call', 'chat', 'checkout', 'dfy', 'hq', 'skool']; // jonmac.ai/agenthq (migration 0054), jonmac.ai/call (0067), jonmac.ai/chat (0056), jonmac.ai/checkout (0068), jonmac.ai/dfy (0066), jonmac.ai/hq (0048) and jonmac.ai/skool (0050): web pieces, clicks in tr_clicks

// How each of a platform's sales was tied to a piece, and the ones no piece claims (src/trackv2_match.js). pre: what
// platformView / pieceView already read ({ all, links, loose, own }), so nothing is read twice.
async function salesExplained(db, code, rg, pre = {}, nowMs = Date.now()) {
  const all = pre.all || (await db.prepare('SELECT * FROM tr_pieces WHERE platform = ? ORDER BY id').bind(code).all()).results;
  const links = pre.links || (await linkStats(db, rg.fromUtc, rg.toUtc)).filter((l) => l.code === code);
  const own = pre.own || await linkOwners(db, all, links);
  const loose = pre.loose || await looseSales(db, rg, nowMs);
  const matched = await withClick(db, `SELECT s.kind, ${AMT('s.')} amount, s.at, s.matched_piece, s.visitor_id, s.email, s.ig_handle, {VID} click_vid, {EMAIL} click_email, v.ig_handle click_ig
    FROM tr_sales s JOIN tr_pieces p ON p.id = s.matched_piece {CLICK}
    WHERE p.platform = ? AND s.at >= ? AND s.at < ? AND s.${CREDITED} LIMIT 20000`, [await lumpedJson(db, nowMs), code, rg.fromUtc, rg.toUtc]);
  return { all, ...explainSales({ code, pieceIds: all.map((p) => p.id), own, matched, loose }) };
}
async function salesView(db, sp, rg, nowMs = Date.now()) {
  const code = platformCode(sp.get('platform') || '');
  if (!code) throw new Bad(400, 'platform is required');
  const piece = sp.get('piece');
  const x = await salesExplained(db, code, rg, {}, nowMs);
  const pieces = x.all.filter((p) => x.byPiece.has(p.id) && (!piece || String(p.id) === piece)).map((p) => ({ id: p.id, title: p.title, sales: x.byPiece.get(p.id) }));
  return { ok: true, ...rangeOut(rg), platform: code, methods: METHODS, confidence: CONFIDENCE, pieces, unmatched: piece ? [] : x.unmatched, totals: x.totals };
}

// ---- Landing pages tab (t_b66f02fca69d4513): clicks, leads and sales per landing page type (src/tracklanding.js) ----
// The same reads Overview counts: linkStats (jonmac.ai links, kept clicks, since the /track reset), kept tr_clicks per
// piece (clickFilter), every sale in the range with Track's attribution (salesAttributed), plus the macframes.io card's
// word-link clicks and leads (mfTrackView) and macframes.io /pay, /plan redirects, which Overview does not count.
const LEAD_PAGES = new Set(['free', 'waitlist']);
async function landingView(db, rg, nowMs = Date.now(), sc = NO_SCOPE) {
  const since = await statsResetAt(db);
  const leadFrom = since && since > rg.fromUtc ? since : rg.fromUtc; // leads count from the reset, as linkStats
  const F = await clickFilter(db, 'tr_clicks');
  // macframes.io with a filter on (t_2fc16a7e94424c35, 12-13: its word clicks read 0 under YouTube): the macframes.io card's
  // own filter (mfScope), so a word counts under its video's platform and account; a word with no video is named below.
  const noVideo = new Set();
  const mfRead = sc.on
    ? mfScope(db, sc).then((s) => mfTrackView(db, new URLSearchParams(), rg, { ...s, wordIn: (w) => { const ok = s.wordIn(w); if (!ok && w && !s.placed(w)) noVideo.add(String(w).toLowerCase()); return ok; } }))
    : mfTrackView(db, new URLSearchParams(), rg);
  const [words, pieceRows, clicks, leadRows, sales, mf, redirects, visits, wordScopes] = await Promise.all([
    linkStats(db, rg.fromUtc, rg.toUtc),
    db.prepare(`SELECT ${sc.account ? '*' : 'id, platform, external_id, short_code, title, target_url'} FROM tr_pieces`).all().then((r) => r.results || []), // all columns for linkOwners (account filter)
    db.prepare(`SELECT piece_id, COUNT(*) n FROM tr_clicks WHERE at >= ? AND at < ? AND ${F.clause} GROUP BY piece_id`).bind(rg.fromUtc, rg.toUtc, ...F.params).all().then((r) => r.results || []),
    db.prepare('SELECT slug, email, ip, ua, v, at FROM skool_leads WHERE at >= ? AND at < ? LIMIT 50000').bind(leadFrom, rg.toUtc).all().then((r) => r.results || [], () => []),
    salesAttributed(db, rg, 50000, nowMs),
    mfRead.catch(() => null),
    db.prepare(`SELECT path, COUNT(*) n FROM mf_visits WHERE kind = 'redirect' AND at >= ? AND at < ? AND COALESCE(is_bot, 0) = 0 AND COALESCE(team, 0) = 0 AND COALESCE(is_test, 0) = 0 GROUP BY path`)
      .bind(rg.fromUtc, rg.toUtc).all().then((r) => r.results || [], () => []),
    readOptinVisits(db, leadFrom, rg.toUtc).catch(() => null), // /free, /waitlist page visits (src/optinvisits.js); null before migration 0082
    sc.on ? slugScopes(db) : null, // a ?v= word's video: platform and account
  ]);
  // Lead form pages under a filter: a visit by its ?v= word's video, else its /r/<code> account, else its referrer's platform;
  // a /free, /waitlist sign-up by its v word, else the visit it came from (src/optinvisits.js visitScope, leadScope).
  const scoped = (s) => !!s.platform && inScope(sc, s.platform, s.account);
  const visitRows = visits ? visits.rows.filter((r) => !sc.on || scoped(visitScope(r, wordScopes))) : [];
  const vIdx = sc.on && visits ? visitIndex(visits.rows) : new Map(); // page|ip|ua -> visits, built once
  const leadIn = (l) => scoped(leadScope(l, wordScopes, vIdx));
  const per = new Map(clicks.map((c) => [c.piece_id, c.n]));
  const known = new Set(words.map((w) => w.slug));
  // Filters: the chosen platform / account's links, pieces, sign-ups on those links, sales and macframes.io words (by their
  // video); macframes.io words with no video, its /pay, /plan redirects and /free, /waitlist visits and sign-ups that name no
  // video, /r/ link or platform have no platform or account, so they are left out and named in scope.not_applicable.
  const inLink = await linkScope(db, sc, pieceRows, words);
  const inWords = new Set(words.filter(inLink).map((w) => w.slug));
  const keepSale = await saleScope(db, sc);
  const ids = (f) => [...new Set(sales.map((s) => s.via?.click).filter((c) => c != null && f(c)).map(Math.abs))];
  const clickSlug = new Map(), clickPiece = new Map();
  const neg = ids((c) => c < 0), pos = ids((c) => c > 0);
  if (neg.length) for (const r of (await db.prepare('SELECT id, slug FROM skool_clicks WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(neg)).all()).results || []) clickSlug.set(r.id, r.slug);
  if (pos.length) for (const r of (await db.prepare('SELECT id, piece_id FROM tr_clicks WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(pos)).all()).results || []) clickPiece.set(r.id, r.piece_id);
  const leadsKept = leadRows.filter((l) => !hiddenLead(l) && (sc.on ? (LEAD_PAGES.has(l.slug) ? leadIn(l) : inWords.has(l.slug)) : known.has(l.slug) || LEAD_PAGES.has(l.slug)));
  // Visit logging: live when its first row is before the range's end. A range that starts before it: Click-to-lead counts
  // only the sign-ups since then (cr_leads), as the visits before it were never logged.
  const logFrom = visits?.since || null;
  const live = !!logFrom && logFrom < rg.toUtc;
  const partial = live && logFrom > leadFrom;
  const optin = visits == null ? null : {
    live, since: logFrom, partial, capped: !!visits.capped, rule: OPTIN_RULE, visits: live ? optinCounts(visitRows) : null,
    cr_leads: partial ? Object.fromEntries([...LEAD_PAGES].map((g) => [g, leadsKept.filter((l) => l.slug === g && String(l.at) >= logFrom).length])) : null,
    why: live ? null : logFrom ? `Visits of jonmac.ai/free and /waitlist are logged from ${logFrom.slice(0, 16).replace('T', ' ')} UTC; this range is before that.` : 'Visit logging of jonmac.ai/free and /waitlist is on; no visit is stored yet.',
  };
  const out = landingTable({
    // Leads as linkStats counts them: Track links and the /free, /waitlist pages only (no test or unknown links), hidden sign-ups out.
    words: words.filter(inLink), pieces: pieceRows.filter((p) => pieceIn(sc, p)).map((p) => ({ ...p, clicks: per.get(p.id) || 0 })),
    leads: leadsKept.map((l) => ({ slug: l.slug })), optin,
    mf: mf && mf.by_word ? { by_word: mf.by_word, totals: mf.totals } : null, mfRedirects: sc.on ? [] : redirects,
    // A sale found through a /free or /waitlist sign-up stays on Lead form with a filter on too (QC 12-14: it moved to its word's
    // Skool link, so Skool under YouTube read above its unfiltered total); at: Click-to-sale on a partial range (optin.since).
    sales: sales.filter(keepSale).map((s) => ({ kind: s.out.kind, amount: s.out.amount, at: s.out.at, via: s.via })), clickSlug, clickPiece,
  });
  const nv = [...noVideo].sort();
  const na = [
    ...(nv.length ? [`macframes.io words with no video (${nv.slice(0, 5).join(', ')}${nv.length > 5 ? ` and ${nv.length - 5} more` : ''})`] : []),
    ...(redirects.some((x) => Number(x.n) > 0) ? ['macframes.io redirects (/pay, /plan)'] : []),
    // Lead form visits and sign-ups with no video word, /r/ account link or platform referrer have no platform.
    // Always named when a filter is on (a rule, not a count): such visits and sign-ups are left out of the filtered numbers.
    visits == null ? 'lead form pages (/free, /waitlist)' : 'lead form pages (/free, /waitlist): visits and sign-ups with no video word, /r/ link or platform referrer',
  ];
  return { ok: true, ...rangeOut(rg), ...out, mf_note: mf ? null : 'macframes.io numbers could not be read just now.', scope: scopeOut(sc, na) };
}

// ---- reads ----
// Which money sources are connected: upsells come only from the Commas collector; the UI shows "not connected" until it is live.
async function wiredOf(db) {
  const commas = await db.prepare("SELECT status FROM tr_collectors WHERE name = 'commas'").first().catch(() => null);
  return { upsells: commas?.status === 'live', leads: true };
}
// Weekly scorecard (25M plan, t_4aa9d1b07c5c4708): median lifetime views of main IG reels (format short; IG pieces come from
// Zernio, account jonmacbiz) posted in the last 30 Vancouver days, today included. Each reel's newest stored lifetime total
// (views_total), else the sum of its daily views; reels with no view row are left out. median null = no data.
export const MEDIAN_DAYS = 30;
export async function igReelMedian(db, nowMs = Date.now()) {
  const to = ymdOf(nowMs), from = addDays(to, -(MEDIAN_DAYS - 1));
  const rows = (await db.prepare(`SELECT p.id, COALESCE((SELECT d.views_total FROM tr_daily d WHERE d.piece_id = p.id AND d.views_total IS NOT NULL ORDER BY d.date DESC LIMIT 1),
      (SELECT SUM(d.views) FROM tr_daily d WHERE d.piece_id = p.id AND d.views IS NOT NULL)) v
    FROM tr_pieces p WHERE p.platform = 'ig' AND p.account = 'jonmacbiz' AND p.format = 'short' AND p.posted_at >= ? AND p.posted_at < ?`)
    .bind(iso(dayStartUtc(from)), iso(dayStartUtc(addDays(to, 1)))).all()).results;
  const v = rows.map((r) => r.v).filter((x) => x != null).map(Number).sort((a, b) => a - b);
  const n = v.length;
  const median = n ? (n % 2 ? v[(n - 1) / 2] : Math.round((v[n / 2 - 1] + v[n / 2]) / 2)) : null;
  return { days: MEDIAN_DAYS, from, to, reels: n, median };
}
// Clicks on each account's resources link (/r/<code>) in the range, from its piece (migration 0052).
async function resourceClicks(db, per) {
  const out = [];
  for (const [code, l] of Object.entries(RESOURCE_LINKS)) {
    const p = await db.prepare('SELECT id FROM tr_pieces WHERE platform = ? AND external_id = ?').bind(l.platform, l.external_id).first().catch(() => null);
    out.push({ code, label: l.label, path: `/r/${code}`, clicks: p ? per.get(p.id)?.clicks || 0 : null, unique_clicks: p ? per.get(p.id)?.unique_clicks || 0 : null });
  }
  return out;
}
async function home(db, rg, nowMs, sc = NO_SCOPE) {
  const pieces = (await db.prepare('SELECT * FROM tr_pieces').all()).results; // all columns: claimLoose reuses them
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const platforms = (await db.prepare('SELECT code, name FROM tr_platforms ORDER BY created_at, code').all()).results;
  const per = await pieceMetrics(db, rg, null, nowMs);
  const totals = sum0();
  const byPlat = new Map(platforms.map((p) => [p.code, { code: p.code, name: p.name, pieces: 0, m: sum0() }]));
  for (const p of pieces) {
    if (!pieceIn(sc, p)) continue; // filters: only the chosen platform / account's pieces
    const t = byPlat.get(p.platform) || byPlat.set(p.platform, { code: p.platform, name: p.platform, pieces: 0, m: sum0() }).get(p.platform);
    t.pieces += 1;
    const m = per.get(p.id);
    if (m) { add(t.m, m); add(totals, m); }
  }
  // Short-link clicks and leads (jonmac.ai/track) by their /track group, and sales no piece claims by Skool's "Joined from".
  const tile = (code) => byPlat.get(code) || byPlat.set(code, { code, name: PLATFORM_LABEL[code] || code, pieces: 0, m: sum0() }).get(code);
  const [allLoose, allLinks] = await Promise.all([looseSales(db, rg, nowMs), linkStats(db, rg.fromUtc, rg.toUtc)]);
  await claimLoose(db, allLoose, { pieces, links: allLinks }); // a loose sale the platform view puts on a piece is matched, not Unmatched
  const inLink = await linkScope(db, sc, pieces, allLinks);
  const loose = allLoose.filter(looseIn(sc, byId)), links = allLinks.filter(inLink);
  // Sales and clicks with no platform code go on one "Other / no source" tile, so the tiles always add up to the totals.
  const tileOf = (code) => { if (code) return tile(code); const t = tile('other'); t.name = 'Other / no source'; return t; };
  const matched = { sales: totals.joins + totals.renewals + totals.upsells, revenue: r2(totals.revenue) };
  for (const x of loose) { addSale(totals, x); addSale(tileOf(x.code).m, x); }
  for (const l of links) { addLinks(totals, [l]); addLinks(tileOf(l.code).m, [l]); }
  const wired = await wiredOf(db);
  const reset = await statsResetAt(db); // short-link clicks and leads count only since the /track reset (linkStats)
  const linkTotals = { count: links.length, clicks: links.reduce((n, l) => n + l.clicks, 0), unique_clicks: links.reduce((n, l) => n + (l.unique_clicks || 0), 0), leads: links.reduce((n, l) => n + l.leads, 0),
    since: reset && reset > rg.fromUtc ? ymdOf(Date.parse(reset)) : null };
  const today = ymdOf(nowMs);
  const week = days(addDays(today, -6), today);
  const trend = sc.account ? {} : await series(db, week[0], today, 'platform', null, nowMs);
  if (sc.account) { // account filter: the account's pieces day by day, on their platform's line
    const s = await series(db, week[0], today, 'piece', null, nowMs);
    for (const p of pieces) {
      if (!pieceIn(sc, p) || !s[p.id]) continue;
      for (const [day, c] of Object.entries(s[p.id])) { const t = ((trend[p.platform] ??= {})[day] ??= { views: 0, clicks: 0, unique_clicks: 0, joins: 0, upsells: 0, revenue: 0 }); for (const k of Object.keys(t)) t[k] += c[k] || 0; }
    }
  }
  // Short-link clicks (skool_clicks) count in the totals, so they count in the trend lines too, on the same tile (no code: Other).
  for (const r of await linkClicksByHour(db, iso(dayStartUtc(week[0])), iso(dayStartUtc(addDays(today, 1))))) {
    if (!inLink(r)) continue;
    const k = r.code || 'other';
    const day = ymdOf(Date.parse(`${r.h}:00:00Z`));
    trend[k] ??= {};
    (trend[k][day] ??= { views: 0, clicks: 0, unique_clicks: 0, joins: 0, upsells: 0, revenue: 0 }).clicks += r.n;
  }
  for (const l of await linkStats(db, iso(dayStartUtc(week[0])), iso(dayStartUtc(addDays(today, 1))))) { // and their unique clicks
    if (!inLink(l)) continue;
    const k = l.code || 'other';
    for (const [day, n] of Object.entries(l.unique_by_day || {})) { trend[k] ??= {}; (trend[k][day] ??= { views: 0, clicks: 0, unique_clicks: 0, joins: 0, upsells: 0, revenue: 0 }).unique_clicks += n; }
  }
  const pick = ({ views, views_partial, views_since, clicks, unique_clicks, leads, joins, upsells, upsell_revenue, renewals, renewal_revenue, revenue }) => ({ views, ...(views_partial ? { views_partial, views_since } : {}), clicks, unique_clicks, leads, joins, upsells, upsell_revenue, renewals, renewal_revenue, revenue });
  const tiles = [...byPlat.values()].filter((t) => t.pieces > 0 || t.m.clicks || t.m.leads || t.m.joins || t.m.revenue).map((t) => ({ code: t.code, name: t.name, pieces: t.pieces, ...pick(finish(t.m)), trend: fill(trend[t.code], week) }));
  // Skool cash (t_4e68c68a24c444f7): payments minus Skool fees in the range, as on Skool's Cashflow page (src/skoolcash.js).
  // Whole calendar months use Skool's own Cashflow rows (with affiliates, migration 0053); other ranges keep the estimate.
  const flow = await db.prepare('SELECT * FROM tr_skool_cashflow').all().then((r) => r.results || [], () => []);
  const skoolCashOut = skoolCashflowFor(flow, rg, today)
    || await skoolMembers(db).then((m) => skoolCash(m, rg.fromUtc ? Date.parse(rg.fromUtc) : null, Date.parse(rg.toUtc), nowMs), (e) => ({ ok: false, error: e.message }));
  const [ig_reel_median, resources] = await Promise.all([igReelMedian(db, nowMs), resourceClicks(db, per)]);
  for (const x of loose) if (x.piece != null && x.kind !== 'cancel') { matched.sales += 1; matched.revenue = r2(matched.revenue + x.amt); }
  const { unmatched, off } = unmatchedOf(loose);
  const fin = finish(totals);
  const all = { sales: fin.joins + fin.renewals + fin.upsells, revenue: fin.revenue };
  const sales_check = { matched, unmatched: off, total: all, equal: matched.sales + off.sales === all.sales && Math.abs(r2(matched.revenue + off.revenue) - all.revenue) < 0.01 };
  // Filters on: the cards with no platform or account split say so (scope.not_applicable), never a whole-business number.
  const na = sc.on ? { skool_cash: null, ig_reel_median: null, resources: null } : {};
  return { ok: true, ...rangeOut(rg), totals: { ...pick(fin), no_source: noSourceOf(loose) }, unmatched, sales_check, platforms: tiles, wired, links: linkTotals, skool_cash: skoolCashOut, ig_reel_median, resources, ...na,
    scope: scopeOut(sc, ['mrr', 'scorecard', 'skool_cash', 'audit']) };
}

function tagMatch(tags, wants) {
  const vals = Object.entries(tags).map(([k, v]) => [k.toLowerCase(), String(v).toLowerCase()]);
  return wants.every((w) => {
    const i = w.indexOf(':');
    if (i > 0) { const k = w.slice(0, i); const v = w.slice(i + 1); return vals.some(([a, b]) => a === k && b === v); }
    return vals.some(([, b]) => b === w);
  });
}

async function platformView(db, code, sp, rg, origin, nowMs = Date.now(), sc = NO_SCOPE) {
  const plat = await db.prepare('SELECT code, name FROM tr_platforms WHERE code = ?').bind(code).first();
  if (!plat) throw new Bad(404, 'No such platform');
  if (sc.on && sc.platform !== code) throw new Bad(400, 'Bad filter: platform or account is on another platform than this page');
  const acct = sc.account; // account filter: that account's pieces only (rows and kpis), like the tag and format filters
  const sort = sp.get('sort') || 'revenue';
  if (!SORTS.includes(sort)) throw new Bad(400, `Bad sort: use ${SORTS.join(', ')}`);
  const dir = sp.get('dir') || (sort === 'title' ? 'asc' : 'desc');
  if (!['asc', 'desc'].includes(dir)) throw new Bad(400, 'Bad dir: use asc or desc');
  const format = sp.get('format');
  if (format && !FORMATS.includes(format)) throw new Bad(400, `Bad format: use ${FORMATS.join(', ')}`);
  const wants = sp.getAll('tag').flatMap((t) => t.split(',')).map((t) => t.trim().toLowerCase()).filter(Boolean);
  const pf = sp.get('posted_from');
  const pt = sp.get('posted_to');
  if ((pf && !validYmd(pf)) || (pt && !validYmd(pt))) throw new Bad(400, 'Bad posted_from/posted_to: use YYYY-MM-DD');
  const all = (await db.prepare('SELECT * FROM tr_pieces WHERE platform = ? ORDER BY id').bind(code).all()).results;
  const rows = all.filter((p) => (!acct || pieceAccount(p) === acct) && (!format || p.format === format) && (!wants.length || tagMatch(parseTags(p.tags), wants))
    && (!pf || (p.posted_at && p.posted_at >= iso(dayStartUtc(pf)))) && (!pt || (p.posted_at && p.posted_at < iso(dayStartUtc(addDays(pt, 1))))));
  const per = await pieceMetrics(db, rg, null, nowMs);
  const [links, loose] = await Promise.all([linkStats(db, rg.fromUtc, rg.toUtc).then((ls) => ls.filter((l) => l.code === code)), looseSales(db, rg, nowMs)]);
  const own = await linkOwners(db, all, links); // a short link (and its sales) counts on one piece only, so totals never double
  const split = await splitOf(db, rg, own, new Set(rows.map((p) => p.id)));
  const kpis = sum0();
  const list = rows.map((p) => {
    const m = { ...(per.get(p.id) || blank()) };
    addLinks(m, links.filter((l) => own.get(l.slug) === p.id));
    for (const x of loose) if (x.code === code && loosePiece(x, own) === p.id) addSale(m, x);
    add(kpis, m);
    // The description funnel (card t_59b5938ff9ed49e0): word clicks from the description and the 7-day emails, free page sign-ups.
    const f = split.get(p.id) || emptySplit();
    return { ...pieceOut(origin, p), ...finish(m), desc_clicks: f.clicks.desc, email_clicks: f.email_clicks, free_views: f.free_unique_views, free_signups: f.free_signups };
  });
  let shared = null;
  if (!format && !wants.length && !pf && !pt && !acct) { // unfiltered: the platform's other short links and its Joined-from sales count too
    const m = blank(), free = links.filter((l) => !own.has(l.slug));
    addLinks(m, free);
    for (const x of loose) if (x.code === code && loosePiece(x, own) == null) addSale(m, x);
    add(kpis, m);
    // IG (t_4b2d210fc3194eb0): what no post owns (bio link, DM links not mapped to a post) is one row, so rows add up to the tile.
    if (code === 'ig') shared = { title: 'IG shared link (bio/DM), not per post', ...finish(m), links: free.filter((l) => l.clicks || l.leads).map((l) => ({ slug: l.slug, clicks: l.clicks, unique_clicks: l.unique_clicks })) };
  }
  const ex = await salesExplained(db, code, rg, { all, links, loose, own }, nowMs);
  const val = (p) => p[sort] ?? (sort === 'title' || sort === 'posted_at' ? '' : -Infinity);
  const sign = dir === 'asc' ? 1 : -1;
  list.sort((a, b) => {
    const x = val(a); const y = val(b);
    if (sort === 'rpm' && (a.rpm == null) !== (b.rpm == null)) return a.rpm == null ? 1 : -1; // n/a last either way
    if (x !== y) return (x < y ? -1 : 1) * sign;
    return (b.revenue - a.revenue) || (b.clicks - a.clicks) || (b.views - a.views) || (a.id - b.id); // Jon's rank: revenue, clicks, views
  });
  return { ok: true, ...rangeOut(rg), platform: plat, kpis: finish(kpis), sort, dir, pieces: list, shared, filtered: !!(format || wants.length || pf || pt || acct), scope: scopeOut(sc), unmatched: ex.unmatched, sales_check: ex.totals, wired: await wiredOf(db) };
}

async function pieceView(db, id, rg, origin, nowMs) {
  const p = await db.prepare('SELECT * FROM tr_pieces WHERE id = ?').bind(id).first();
  if (!p) throw new Bad(404, 'No such piece');
  const raw = { ...((await pieceMetrics(db, rg, p.id, nowMs)).get(p.id) || blank()) };
  const links = (await linkStats(db, rg.fromUtc, rg.toUtc)).filter((l) => l.code === p.platform);
  const all = (await db.prepare('SELECT * FROM tr_pieces WHERE platform = ? ORDER BY id').bind(p.platform).all()).results;
  const own = await linkOwners(db, all, links);
  addLinks(raw, links.filter((l) => own.get(l.slug) === p.id));
  const loose = await looseSales(db, rg, nowMs);
  for (const x of loose) if (x.code === p.platform && loosePiece(x, own) === p.id) addSale(raw, x);
  const sales = (await salesExplained(db, p.platform, rg, { all, links, loose, own }, nowMs)).byPiece.get(p.id) || [];
  const funnel = finish(raw);
  // Split by where the click came from (?p=) plus the free-<word> page (card t_59b5938ff9ed49e0); clicks here are part of funnel.clicks.
  const f = (await splitOf(db, rg, own, new Set([p.id]))).get(p.id) || emptySplit();
  const words = [...own].filter(([, id]) => id === p.id).map(([slug]) => slug).sort();
  const placements = { words, keys: SPLIT_KEYS, clicks: f.clicks, unique_clicks: f.unique, email_clicks: f.email_clicks, email_unique_clicks: f.email_unique,
    free_views: f.free_views, free_unique_views: f.free_unique_views, free_signups: f.free_signups };
  let from = rg.from;
  if (!from) {
    const first = await db.prepare('SELECT MIN(date) d FROM tr_daily WHERE piece_id = ?').bind(p.id).first();
    const F = await clickFilter(db, 'tr_clicks');
    const fc = await db.prepare(`SELECT MIN(at) a FROM tr_clicks WHERE piece_id = ? AND ${F.clause}`).bind(p.id, ...F.params).first();
    const cands = [first?.d, fc?.a && ymdOf(Date.parse(fc.a)), p.posted_at && ymdOf(Date.parse(p.posted_at))].filter((x) => x && validYmd(x));
    from = cands.length ? cands.sort()[0] : ymdOf(nowMs);
  }
  if (Date.parse(rg.to) - Date.parse(from) > 3660 * 864e5) from = addDays(rg.to, -3660);
  const s = await series(db, from, rg.to, 'piece', p.id, nowMs);
  const life = await db.prepare('SELECT date, views_total, likes, comments FROM tr_daily WHERE piece_id = ? AND views_total IS NOT NULL ORDER BY date DESC LIMIT 1').bind(p.id).first();
  const lifetime = life ? { as_of: life.date, views: life.views_total, likes: life.likes, comments: life.comments } : null;
  return { ok: true, ...rangeOut(rg), piece: pieceOut(origin, p), funnel, placements, lifetime, daily: fill(s[p.id], days(from, rg.to)), sales, wired: await wiredOf(db) };
}

// Click audit (t_track-click-audit): every stored Track click in the range (/go piece clicks and jonmac.ai short-link
// clicks since the /track reset), by the first reason that removes it, or kept. total = kept + removed, always.
async function audit(db, rg) {
  const since = await statsResetAt(db);
  const [go, links] = await Promise.all([clickAudit(db, 'tr_clicks', rg.fromUtc, rg.toUtc),
    clickAudit(db, 'skool_clicks', since && since > rg.fromUtc ? since : rg.fromUtc, rg.toUtc)]);
  const removed = Object.fromEntries(Object.keys(go.removed).map((k) => [k, go.removed[k] + links.removed[k]]));
  return { ok: true, ...rangeOut(rg), total: go.total + links.total, removed, removed_total: go.removed_total + links.removed_total,
    kept: go.kept + links.kept, unique_kept: go.unique_kept + links.unique_kept, by_table: { go, links } };
}

// Competitors are watched per platform (tr_competitors.platform); no column says which of our accounts one is watched
// for, so an account filter narrows them to the account's platform and says so (not_applicable 'competitor_account').
const compIn = (sc) => (c) => !sc.on || platformCode(c.platform) === sc.platform;
const compNa = (sc) => (sc.account ? ['competitor_account'] : []);
async function outliers(db, rg, sc = NO_SCOPE) {
  const rows = (await db.prepare(`SELECT o.*, c.name competitor, c.platform, c.channel_url FROM tr_outliers o JOIN tr_competitors c ON c.id = o.competitor_id
    WHERE o.found_at >= ? AND o.found_at < ? ORDER BY o.ratio DESC, o.views DESC LIMIT 200`).bind(rg.fromUtc, rg.toUtc).all()).results;
  // Trend notes name no platform when they have none (tr_insights.platform): under a filter only those of its platform.
  const trends = (await db.prepare(`SELECT id, date, text, platform FROM tr_insights WHERE kind = 'trend' AND date >= ? AND date <= ? ORDER BY date DESC, id DESC LIMIT 50`)
    .bind(rg.from || '0000-00-00', rg.to).all()).results;
  return { ok: true, ...rangeOut(rg), outliers: rows.filter(compIn(sc)).map((o) => ({ ...o, ratio: r2(o.ratio) })), trends: sc.on ? trends.filter((t) => !sc.account && platformCode(t.platform || '') === sc.platform) : trends, scope: scopeOut(sc, compNa(sc)) };
}

const LEAD_NOTE = 'Lead capture is off since 11-25: short links skip the email step';
// Sydney's daily insights doc (tr_insight_docs, migration 0045): the latest, or the one for ?date=YYYY-MM-DD.
async function insightDoc(db, date) {
  if (date && !validYmd(date)) throw new Bad(400, 'Bad date: use YYYY-MM-DD');
  try {
    return await db.prepare(`SELECT date, text, by, updated_at FROM tr_insight_docs ${date ? 'WHERE date = ?' : ''} ORDER BY date DESC LIMIT 1`).bind(...(date ? [date] : [])).first() || null;
  } catch { return null; } // before migration 0045
}
// One doc per Vancouver day: a second post the same day replaces it.
async function postInsightDoc(db, b, who, nowMs) {
  const date = b.date == null || b.date === '' ? ymdOf(nowMs) : String(b.date);
  if (!validYmd(date)) throw new Bad(400, 'date must be YYYY-MM-DD');
  const text = typeof b.text === 'string' ? b.text.trim() : '';
  if (!text) throw new Bad(400, 'text (markdown) is required');
  await db.prepare(`INSERT INTO tr_insight_docs (date, text, by, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (date) DO UPDATE SET text = excluded.text, by = excluded.by, updated_at = excluded.updated_at`).bind(date, text, String(who).slice(0, 40), iso(nowMs)).run();
  return { ok: true, doc: await insightDoc(db, date) };
}
// Filters (QC 12-13): an insight by its piece (platform and account), else by its own platform (no account: All accounts
// only); pieces without a link by piece; untracked links by their platform (no owner piece, so no account); sales with
// no source as on Overview (looseIn). The daily doc, the Skool reconcile and the lead capture line have no platform or
// account split (not_applicable).
const INSIGHTS_NA = ['daily_doc', 'sales_reconcile', 'lead_capture'];
async function insights(db, rg, date, nowMs = Date.now(), sc = NO_SCOPE) {
  let rows = (await db.prepare(`SELECT id, date, kind, text, piece_id, platform FROM tr_insights WHERE date >= ? AND date <= ? ORDER BY date DESC, id DESC LIMIT 300`)
    .bind(rg.from || '0000-00-00', rg.to).all()).results;
  const pieces = sc.on ? (await db.prepare('SELECT * FROM tr_pieces').all()).results || [] : [];
  const byId = new Map(pieces.map((p) => [p.id, p]));
  if (sc.on) rows = rows.filter((r) => (byId.has(r.piece_id) ? pieceIn(sc, byId.get(r.piece_id)) : inScope(sc, platformCode(r.platform || ''), null)));
  const noLink = sc.on ? pieces.filter((p) => p.short_code == null && pieceIn(sc, p)).length : (await db.prepare('SELECT COUNT(*) n FROM tr_pieces WHERE short_code IS NULL').first()).n;
  let untracked = null, untrackedCheck = null; // a failed check is its own health line, never a failed insights read
  try { untracked = await untrackedLinks(db); } catch (err) { untrackedCheck = `Short link tracking check failed: ${String(err?.message || err).slice(0, 120)}`; }
  if (sc.on && untracked) { const map = await slugScopes(db); untracked = untracked.filter((s) => inScope(sc, map.get(String(s).toLowerCase())?.platform || (PIECE_LINKS.includes(s) ? 'web' : null), null)); }
  // The daily Skool vs Track reconcile (trackv2_collect.js reconcileSkool), its latest result whether or not it found a gap.
  const rec = await db.prepare("SELECT status, reason, last_run_at, cursor FROM tr_collectors WHERE name = 'skool_reconcile'").first().catch(() => null);
  let cur = null;
  try { cur = JSON.parse(rec?.cursor || 'null'); } catch { /* bad cursor */ }
  // It runs once a day; an OK older than 36 h is stale (the check stopped), never a lasting OK. A gap stays a gap.
  const stale = !!rec && rec.status !== 'blocked' && !(Date.parse(rec.last_run_at || '') > Date.now() - 36 * 3600e3);
  const salesReconcile = rec ? { ok: rec.status !== 'blocked' && !stale, stale, day: cur?.day || null, text: stale ? `Daily Skool reconcile has not run since ${cur?.day || 'unknown'}: ${rec.reason || ''}`.trim() : rec.reason || null, at: rec.last_run_at || null } : null;
  // Sales with no source: the same rows as Home's Unmatched (looseSales, then claimLoose), so the two never disagree.
  const loose = await looseSales(db, rg, nowMs);
  await claimLoose(db, loose);
  const { off } = unmatchedOf(sc.on ? loose.filter(looseIn(sc, byId)) : loose);
  return { ok: true, ...rangeOut(rg), insights: rows, doc: await insightDoc(db, date), health: { sales_reconcile: salesReconcile, pieces_without_link: noLink, untracked_links: untracked ? untracked.length : null, untracked_slugs: untracked || [], untracked_check: untrackedCheck, sales_no_source: off.sales, sales_no_source_revenue: off.revenue, lead_capture: LEAD_NOTE }, scope: scopeOut(sc, INSIGHTS_NA) };
}

// ---- writes ----
async function readBody(request, max = MAX_BODY) {
  const raw = await request.text();
  if (raw.length > max) throw new Bad(413, 'Body too large');
  try { const b = raw.trim() ? JSON.parse(raw) : {}; if (b && typeof b === 'object' && !Array.isArray(b)) return b; } catch { /* below */ }
  throw new Bad(400, 'Body must be a JSON object');
}

function cleanTags(t) {
  if (t == null) return {};
  if (typeof t !== 'object' || Array.isArray(t)) throw new Bad(400, 'tags must be an object of strings');
  const e = Object.entries(t);
  if (e.length > 20) throw new Bad(400, 'tags: 20 at most');
  const out = {};
  for (const [k, v] of e) {
    const key = String(k).trim().toLowerCase().slice(0, 30);
    if (!key || (typeof v !== 'string' && typeof v !== 'number')) throw new Bad(400, 'tags must be an object of strings');
    const val = String(v).trim().slice(0, 80);
    if (val) out[key] = val;
  }
  return out;
}

async function createPiece(db, b, origin, env) {
  const platform = platformCode(b.platform);
  const externalId = String(b.external_id ?? '').trim();
  if (!platform || !externalId) throw new Bad(400, 'platform and external_id are required');
  if (b.url && !safeTarget(b.url)) throw new Bad(400, 'url must be https');
  let target = null;
  if (b.target != null && b.target !== '') { target = safeTarget(b.target); if (!target) throw new Bad(400, 'target must be an https URL'); }
  let postedAt = null;
  if (b.posted_at != null && b.posted_at !== '') {
    const t = Date.parse(b.posted_at);
    if (!Number.isFinite(t)) throw new Bad(400, 'posted_at must be a date');
    postedAt = iso(t);
  }
  const format = b.format ? String(b.format).toLowerCase() : null;
  if (format && !FORMATS.includes(format)) throw new Bad(400, `format: use ${FORMATS.join(', ')}`);
  const tags = cleanTags(b.tags);
  if (format && !tags.format) tags.format = format;
  const piece = await upsertPiece(db, { platform: b.platform, external_id: externalId, title: b.title == null ? null : String(b.title).slice(0, 300), url: b.url, thumbnail: b.thumbnail, posted_at: postedAt, format, tags });
  if (!piece.short_code || target) await createLink(db, piece.id, target || piece.target_url || safeTarget(env.TRACK_DEFAULT_TARGET) || DEFAULT_TARGET);
  const p = await db.prepare('SELECT * FROM tr_pieces WHERE id = ?').bind(piece.id).first();
  return { ok: true, piece: pieceOut(origin, p), link: linkOf(origin, p) };
}

async function patchTags(db, id, b, origin) {
  const p = await db.prepare('SELECT id FROM tr_pieces WHERE id = ?').bind(id).first();
  if (!p) throw new Bad(404, 'No such piece');
  if (!b.tags) throw new Bad(400, 'tags are required');
  await db.prepare('UPDATE tr_pieces SET tags = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(cleanTags(b.tags)), iso(), id).run();
  return { ok: true, piece: pieceOut(origin, await db.prepare('SELECT * FROM tr_pieces WHERE id = ?').bind(id).first()) };
}

async function competitors(db, sc = NO_SCOPE) {
  const rows = (await db.prepare('SELECT id, name, channel_url, platform, created_at FROM tr_competitors WHERE active = 1 ORDER BY name COLLATE NOCASE').all()).results;
  return { ok: true, competitors: rows.filter(compIn(sc)), scope: scopeOut(sc, compNa(sc)) };
}
async function addCompetitor(db, b) {
  const name = String(b.name ?? '').trim().slice(0, 80);
  const url = safeTarget(b.channel_url);
  const platform = platformCode(b.platform || 'youtube');
  if (!name) throw new Bad(400, 'Name is required');
  if (!String(b.channel_url ?? '').trim()) throw new Bad(400, 'Channel link is required (https://...)');
  if (!url) throw new Bad(400, 'Channel link must start with https://');
  if (!platform) throw new Bad(400, 'Platform is not valid');
  await db.prepare(`INSERT INTO tr_competitors (name, channel_url, platform, active, created_at) VALUES (?, ?, ?, 1, ?)
    ON CONFLICT (platform, channel_url) DO UPDATE SET name = excluded.name, active = 1`).bind(name, url, platform, iso()).run();
  return { ok: true, competitor: await db.prepare('SELECT id, name, channel_url, platform, created_at FROM tr_competitors WHERE platform = ? AND channel_url = ?').bind(platform, url).first() };
}
// A feed check not run lately cannot say "live": the cron stopped or the run died before its row was written.
const feedStale = (c) => {
  if (chromeOwned(c)) return !(Date.now() - Math.max(Date.parse(c.last_run_at) || 0, Date.parse(c.last_ok_at) || 0) < CHROME_STALE_MS);
  const max = c.name === 'youtube_feed' ? 2 * 3600e3 : c.name === 'social_feed' || c.name.startsWith('feed_') ? 75 * 60e3 : 0;
  return !!max && !(Date.now() - Date.parse(c.last_run_at) < max);
};
// A collector's platform from its name (feed_ig, youtube_feed, tiktok_public...); null = whole business (skool, commas, meta,
// social_feed): under a filter those count under All only. Collectors have no account.
export const collectorPlatform = (name) => {
  const n = String(name || '').toLowerCase();
  if (n.startsWith('feed_')) return platformCode(n.slice(5)) === n.slice(5) && n.slice(5) !== 'whatsapp' ? n.slice(5) : null;
  const m = n.match(/^(youtube|tiktok|instagram|facebook|linkedin|threads)(?:_|$)/);
  return m ? platformCode(m[1]) : null;
};
// Each collector's state (migration 0042 tr_collectors): live or blocked, why, and its last good run.
async function collectors(db, sc = NO_SCOPE) {
  const rows = (await db.prepare('SELECT name, status, reason, last_ok_at, last_run_at, last_error, cursor FROM tr_collectors ORDER BY name').all()).results;
  const shown = (c) => !sc.on || (!sc.account && collectorPlatform(c.name) === sc.platform); // stall checks below still use every row
  for (const c of rows) if (feedStale(c)) { c.reason = chromeOwned(c) ? 'chrome: no daily Chrome check in 26h' : `not checked since ${c.last_run_at || 'ever'}; before that: ${c.reason || c.status}`; c.status = 'blocked'; }
  // youtube_feed health: every video in the channel feeds that has no Track piece (empty = all in Track).
  const feed = rows.find((c) => c.name === 'youtube_feed');
  let yt = null;
  try { const c = JSON.parse(feed?.cursor || 'null'); if (c) yt = { status: feed.status, reason: feed.reason || null, checked: c.checked ?? 0, missing: Array.isArray(c.missing) ? c.missing : [], checked_at: c.checked_at || null }; } catch { /* bad cursor: unknown */ }
  // The same per platform (feed_ig, feed_tt...), written by trackv2_social.js: what is missing, or the click Jon must make.
  const feeds = rows.filter((c) => c.name.startsWith('feed_')).map((c) => {
    let m = null;
    try { m = JSON.parse(c.cursor || 'null')?.missing; } catch { /* bad cursor: unknown */ }
    return { platform: c.name.slice(5), status: c.status, reason: c.reason || null, missing: Array.isArray(m) ? m : null, checked_at: c.last_run_at || null };
  });
  const newest = Math.max(0, ...rows.map((r) => Date.parse(r.last_run_at) || 0));
  return {
    ok: true, youtube_feed: shown({ name: 'youtube_feed' }) ? yt : null, feeds: feeds.filter((x) => shown({ name: `feed_${x.platform}` })), scope: scopeOut(sc),
    collectors: rows.filter(shown).map((c) => {
      let done;
      let since = null;
      let daily = false; // a daily-run collector (runCollectors cursor { day, days, done, since }), not reconcile or a feed
      try { const cur = JSON.parse(c.cursor || 'null'); if (cur && typeof cur.done === 'boolean') { done = cur.done; since = cur.since || null; daily = 'days' in cur; } } catch { /* bad cursor */ }
      // last_run is the last finished run; an unfinished one says when it started and last moved, so a run in its
      // first ticks never reads as "in progress since yesterday". Not moved for STALE_MS while other collectors (the
      // 10-minute Skool check, feeds) kept running: shown as stalled, not in progress.
      const moved = Date.parse(c.last_run_at);
      const stalled = daily && done === false && !(newest - moved <= STALE_MS);
      const why = c.reason || c.last_error || null;
      return {
        name: c.name, status: stalled ? 'blocked' : c.status,
        reason: stalled ? `stalled: not finished, no progress since ${c.last_run_at || 'ever'}${why ? `; before that: ${why}` : ''}` : why,
        last_run: c.last_ok_at || c.last_run_at || null,
        ...(done === false && !stalled ? { in_progress: true, ...(daily ? { in_progress_since: since || c.last_run_at || null, last_tick: c.last_run_at || null } : {}) } : {}),
      };
    }),
  };
}

// Off the watch list; the row and its outliers stay.
async function removeCompetitor(db, id) {
  const r = await db.prepare('UPDATE tr_competitors SET active = 0 WHERE id = ? AND active = 1').bind(id).run();
  if (!r.meta.changes) throw new Bad(404, 'No such competitor');
  return { ok: true };
}

const low = (s) => (s == null ? null : String(s).trim().toLowerCase().replace(/^@/, '') || null);

const GENERIC_LEADS = new Set(['free', 'waitlist']);
async function slugOwners(db, slugs) {
  if (!slugs.size) return new Map();
  const links = (await linkStats(db)).filter((l) => l.code && slugs.has(l.slug));
  if (!links.length) return new Map();
  const pieces = (await db.prepare('SELECT * FROM tr_pieces').all()).results || [];
  const own = new Map();
  for (const code of new Set(links.map((l) => l.code))) {
    for (const [slug, id] of await linkOwners(db, pieces.filter((p) => p.platform === code), links.filter((l) => l.code === code))) own.set(slug, id);
  }
  return own;
}

// The buyer's word-link clicks (jonmac.ai/<word>: skool_clicks.visitor_id, migration 0059) as attributeSale clicks: same keys
// as matchSale, slug -> piece by linkOwners (as claimLoose), id = -skool_clicks.id. Before 0059 (no column): none, old behaviour.
async function wordClicks(db, from, sale, keys) {
  try {
    const F = await clickFilter(db, 'skool_clicks', 'k');
    const rows = (await db.prepare(`SELECT k.id, k.at, k.slug, k.visitor_id, v.email, v.ig_handle FROM skool_clicks k LEFT JOIN tr_visitors v ON v.visitor_id = k.visitor_id
      WHERE k.visitor_id IS NOT NULL AND k.at >= ? AND k.at <= ? AND (k.visitor_id = ? OR (v.email IS NOT NULL AND v.email = ?) OR (v.ig_handle IS NOT NULL AND v.ig_handle = ?)) AND ${F.saleClause}`)
      .bind(from, sale.at, ...keys, ...F.params).all()).results || [];
    if (!rows.length) return [];
    const own = await slugOwners(db, new Set(rows.map((r) => r.slug)));
    return rows.filter((r) => !GENERIC_LEADS.has(r.slug) && own.has(r.slug)).map((r) => ({ id: -r.id, at: r.at, piece_id: own.get(r.slug), visitor_id: r.visitor_id, email: r.email, ig_handle: r.ig_handle }));
  } catch { return []; }
}

// Non-hidden skool_leads rows matching sale.email within 30 days before sale.at (e.g. /free or /waitlist opt-ins before
// signup.js wrote tr_visitors, or when the visitor had no jm_vid cookie). Generic slugs resolve via v, else a prior
// non-generic click from the same IP within 24 h; never credited to 'free' or 'waitlist'.
async function leadClicks(db, from, sale) {
  const email = low(sale.email);
  if (!email) return [];
  try {
    const read = (cols) => db.prepare(`SELECT ${cols} FROM skool_leads WHERE lower(email) = ? AND at >= ? AND at <= ? ORDER BY at DESC LIMIT 50`)
      .bind(email, from, sale.at).all();
    let rows;
    try { rows = (await read('id, slug, email, at, ip, ua, v')).results || []; }
    catch { rows = (await read('id, slug, email, at, ip, ua')).results || []; }
    const visible = rows.filter((r) => !hiddenLead(r));
    if (!visible.length) return [];
    const fromMs = Date.parse(from);
    let F = null;
    const ipClicksFor = async (lead) => {
      if (!lead.ip) return [];
      const leadMs = Date.parse(lead.at);
      if (!Number.isFinite(leadMs)) return [];
      F ??= await clickFilter(db, 'skool_clicks', 'k');
      const minAt = iso(Number.isFinite(fromMs) ? Math.max(leadMs - ESTIMATE_HOURS * 3600e3, fromMs) : leadMs - ESTIMATE_HOURS * 3600e3);
      return (await db.prepare(`SELECT k.id, k.slug, k.at FROM skool_clicks k WHERE k.ip = ? AND k.at >= ? AND k.at <= ? AND ${F.saleClause} ORDER BY k.at DESC LIMIT 20`)
        .bind(lead.ip, minAt, lead.at, ...F.params).all()).results || [];
    };
    const cands = [];
    const slugs = new Set();
    for (const r of visible) {
      if (GENERIC_LEADS.has(r.slug)) {
        const v = low(r.v);
        if (v && !GENERIC_LEADS.has(v)) {
          const cs = await ipClicksFor(r);
          const hit = cs.find((c) => c.slug === v) || null;
          slugs.add(v);
          cands.push({ lead: r, slug: v, hit });
        } else {
          const cs = (await ipClicksFor(r)).filter((c) => !GENERIC_LEADS.has(c.slug));
          for (const c of cs) slugs.add(c.slug);
          if (cs.length) cands.push({ lead: r, slug: null, hits: cs });
        }
      } else {
        const s = freeLeadWord(r.slug) || r.slug; // a free-<word> sign-up is its word's lead (src/freefunnel.js)
        const cs = await ipClicksFor(r);
        const hit = cs.find((c) => c.slug === s) || null;
        slugs.add(s);
        cands.push({ lead: r, slug: s, hit });
      }
    }
    if (!slugs.size) return [];
    const own = await slugOwners(db, slugs);
    const out = [];
    for (const c of cands) {
      if (c.slug) {
        if (!own.has(c.slug)) continue;
        out.push({ id: c.hit ? -c.hit.id : null, at: c.hit?.at || c.lead.at, piece_id: own.get(c.slug), visitor_id: null, email, ig_handle: null });
      } else {
        const hit = c.hits.find((x) => own.has(x.slug));
        if (!hit) continue;
        out.push({ id: -hit.id, at: hit.at, piece_id: own.get(hit.slug), visitor_id: null, email, ig_handle: null });
      }
    }
    return out;
  } catch { return []; }
}

// Credit one tr_sales row with its last tracked click (attributeSale): clicks (tr_clicks, word-link skool_clicks and
// email-captured skool_leads) by the sale's visitor id, or by any visitor known (tr_visitors) to have that email or IG
// handle, within 30 days before the sale.
export async function matchSale(db, saleId, { words = true } = {}) {
  const sale = await db.prepare('SELECT * FROM tr_sales WHERE id = ?').bind(saleId).first();
  if (!sale) return null;
  const saleMs = Date.parse(sale.at);
  const from = iso(saleMs - WINDOW_DAYS * 864e5);
  const F = await clickFilter(db, 'tr_clicks', 'c'); // a team or own-tool click never claims a sale
  const clicks = (await db.prepare(`SELECT c.id, c.at, c.piece_id, c.visitor_id, v.email, v.ig_handle FROM tr_clicks c LEFT JOIN tr_visitors v ON v.visitor_id = c.visitor_id
    WHERE c.at >= ? AND c.at <= ? AND (c.visitor_id = ? OR (v.email IS NOT NULL AND v.email = ?) OR (v.ig_handle IS NOT NULL AND v.ig_handle = ?)) AND ${F.saleClause}`)
    .bind(from, sale.at, sale.visitor_id || '', low(sale.email) || '', low(sale.ig_handle) || '', ...F.params).all()).results;
  if (words) {
    clicks.push(...await wordClicks(db, from, sale, [sale.visitor_id || '', low(sale.email) || '', low(sale.ig_handle) || '']));
    for (const l of await leadClicks(db, from, sale)) {
      const covered = clicks.some((c) => c.piece_id === l.piece_id && c.id != null && c.at <= l.at && Date.parse(l.at) - Date.parse(c.at) <= ESTIMATE_HOURS * 3600e3);
      if (!covered) clicks.push(l);
    }
  }
  // Track attribution rule: the buyer's newest content-piece click wins; the pure last click is kept in raw_last_click_piece.
  const ids = [...new Set(clicks.map((c) => c.piece_id).filter((id) => id != null))];
  const content = new Set();
  if (ids.length) for (const p of (await db.prepare('SELECT id, platform, external_id FROM tr_pieces WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(ids)).all()).results || []) if (isContentPiece(p)) content.add(p.id);
  const hit = attributeSale({ at: sale.at, visitor_id: sale.visitor_id, email: sale.email, ig_handle: sale.ig_handle }, clicks, WINDOW_DAYS, (id) => content.has(id));
  await db.prepare('UPDATE tr_sales SET matched_piece = ?, matched_click = ? WHERE id = ?').bind(hit.piece_id, hit.click_id, saleId).run();
  if (hit.piece_id != null) {
    await db.prepare('UPDATE tr_sales SET attributed_piece = ?, attribution_rule = ?, raw_last_click_piece = ?, attributed_at = ? WHERE id = ?')
      .bind(hit.piece_id, hit.rule, hit.raw_piece_id, iso(Date.now()), saleId).run();
  } else {
    await db.prepare('UPDATE tr_sales SET attributed_at = NULL WHERE id = ?').bind(saleId).run(); // saveAttribution redoes it (estimate)
  }
  return hit;
}

// Skool join: tie a jm_vid visitor to the email and/or IG handle they joined with, then re-match their unmatched sales.
export async function linkVisitor(db, { visitor_id: vid, email, ig_handle: ig }, nowMs = Date.now()) {
  const v = String(vid || '').trim().toLowerCase();
  const e = low(email);
  const h = low(ig);
  if (!VID_RE.test(v)) throw new Bad(400, 'visitor_id must be 32 hex characters');
  if (!e && !h) throw new Bad(400, 'email or ig_handle is required');
  if (e && (e.length > 200 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e))) throw new Bad(400, 'email is not valid');
  if (h && !/^[a-z0-9._]{1,30}$/.test(h)) throw new Bad(400, 'ig_handle is not valid');
  await db.prepare(`INSERT INTO tr_visitors (visitor_id, email, ig_handle, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT (visitor_id) DO UPDATE SET email = COALESCE(excluded.email, email), ig_handle = COALESCE(excluded.ig_handle, ig_handle), updated_at = excluded.updated_at`)
    .bind(v, e, h, iso(nowMs)).run();
  const open = (await db.prepare(`SELECT id FROM tr_sales WHERE matched_piece IS NULL AND (visitor_id = ? OR (email IS NOT NULL AND lower(email) = ?) OR (ig_handle IS NOT NULL AND lower(ig_handle) = ?)) LIMIT 50`)
    .bind(v, e || '', h || '').all()).results;
  let rematched = 0;
  // words: false: word-link clicks only credit new joins (roster sync), never re-credit an older unmatched sale (Jon 2026-12-06).
  for (const s of open) if ((await matchSale(db, s.id, { words: false }))?.piece_id) rematched += 1;
  return { ok: true, visitor_id: v, rematched };
}

// ---- auth + routes ----
// Bot token (Authorization) or Jon's session; a write by session also needs X-CC: 1 (no cross-site forms).
async function whoIs(request, env, write) {
  if (request.headers.get('Authorization')) return (await botOf(request, env.DB)) || null;
  if (!(await readSession(request, env))) return null;
  if (write && request.headers.get('X-CC') !== '1') throw new Bad(403, 'Missing header');
  return 'jon';
}

// One field: the piece's topic tag, set to a topic label Track already uses (auto-tag rules or another piece). Other tags stay.
async function patchTopic(db, id, b, origin) {
  const topic = typeof b.topic === 'string' ? b.topic.trim() : '';
  if (!topic) throw new Bad(400, 'topic is required');
  const p = await db.prepare('SELECT id FROM tr_pieces WHERE id = ?').bind(id).first();
  if (!p) throw new Bad(404, 'No such piece');
  const used = (await db.prepare("SELECT DISTINCT json_extract(tags, '$.topic') t FROM tr_pieces WHERE json_valid(tags) AND json_extract(tags, '$.topic') IS NOT NULL").all()).results.map((r) => r.t);
  if (!new Set([...TOPIC_LABELS, ...used]).has(topic)) throw new Bad(400, 'topic must be a label Track already uses');
  await db.prepare("UPDATE tr_pieces SET tags = json_set(CASE WHEN json_valid(tags) AND json_type(tags) = 'object' THEN tags ELSE '{}' END, '$.topic', ?), updated_at = ? WHERE id = ?").bind(topic, iso(), id).run();
  return { ok: true, piece: pieceOut(origin, await db.prepare('SELECT * FROM tr_pieces WHERE id = ?').bind(id).first()) };
}

const idOf = (s) => { if (!/^[1-9][0-9]{0,11}$/.test(s)) throw new Bad(404, 'Not found'); return Number(s); };

// rest: the path after /dashboard/api/track2, e.g. '/home'.
export async function handleTrackApi(request, env, rest) {
  try {
    const url = new URL(request.url);
    const sp = url.searchParams;
    const m = request.method;
    const db = env.DB;
    const write = !['GET', 'HEAD'].includes(m);
    const who = await whoIs(request, env, write);
    if (!who) return json({ error: 'Sign in' }, 401);
    if (!db) throw new Bad(503, 'No database');
    const origin = url.origin;
    const seg = rest.split('/').filter(Boolean);
    const now = Date.now();
    if (seg[0] === 'home' && seg.length === 1 && m === 'GET') return json(await home(db, parseRange(sp, now), now, parseScope(sp)));
    if (seg[0] === 'links' && seg.length === 2 && seg[1] === 'totals' && m === 'GET') return json(await linkTotals(db, parseScope(sp), now)); // Short links + Leads counts
    if (seg[0] === 'filters' && seg.length === 1 && m === 'GET') return json(await filterLists(db)); // Track filter lists (platforms, accounts)
    if (seg[0] === 'platforms' && seg.length === 2 && m === 'GET') {
      if (!/^[a-z]{1,8}$/.test(seg[1])) throw new Bad(404, 'No such platform');
      return json(await platformView(db, seg[1], sp, parseRange(sp, now), origin, now, parseScope(sp)));
    }
    if (seg[0] === 'pieces') {
      if (seg.length === 1 && m === 'POST') return json(await createPiece(db, await readBody(request), origin, env));
      if (seg.length === 2 && m === 'GET') return json(await pieceView(db, idOf(seg[1]), parseRange(sp, now), origin, now));
      if (seg.length === 3 && seg[2] === 'tags' && m === 'PATCH') return json(await patchTags(db, idOf(seg[1]), await readBody(request), origin));
      if (seg.length === 3 && seg[2] === 'topic' && m === 'PATCH') return json(await patchTopic(db, idOf(seg[1]), await readBody(request), origin));
    }
    if (seg[0] === 'competitors') {
      if (seg.length === 1 && m === 'GET') return json(await competitors(db, parseScope(sp)));
      if (seg.length === 1 && m === 'POST') return json(await addCompetitor(db, await readBody(request)));
      if (seg.length === 2 && m === 'DELETE') return json(await removeCompetitor(db, idOf(seg[1])));
    }
    if (seg[0] === 'sales' && seg.length === 2 && seg[1] === 'recent' && m === 'GET') return json(await recentSales(db, parseRange(sp, now), sp.get('limit') || 50, now, parseScope(sp)));
    if (seg[0] === 'sales' && seg.length === 1 && m === 'GET') return json(await salesView(db, sp, parseRange(sp, now), now));
    // Recompute and store every sale's Track attribution (attribution columns only; backfill after a rule change).
    if (seg[0] === 'sales' && seg.length === 2 && seg[1] === 'attribution' && m === 'POST') return json({ ok: true, ...await saveAttribution(db, { all: sp.get('all') === '1' }, now) });
    if (seg[0] === 'collectors' && seg.length === 1 && m === 'GET') return json(await collectors(db, parseScope(sp)));
    if (seg[0] === 'audit' && seg.length === 1 && m === 'GET') return json(await audit(db, parseRange(sp, now)));
    if (seg[0] === 'landing' && seg.length === 1 && m === 'GET') return json(await landingView(db, parseRange(sp, now), now, parseScope(sp))); // Landing pages tab (src/tracklanding.js)
    if (seg[0] === 'macframes' && seg.length === 1 && m === 'GET') return json(await mfTrackView(db, sp, parseRange(sp, now), await mfScope(db, parseScope(sp)))); // macframes.io visits (src/mftrack.js)
    // macframes.io Form replies (src/mf_replies.js): JSON for the page, CSV download
    if (seg[0] === 'macframes' && seg.length === 2 && seg[1] === 'replies' && m === 'GET') return json(await scopeReplies(db, await formReplies(db, parseRange(sp, now)), parseScope(sp)));
    if (seg[0] === 'macframes' && seg.length === 2 && seg[1] === 'replies.csv' && m === 'GET') { const sc = parseScope(sp); return await formRepliesCsv(db, parseRange(sp, now), sp, sc.on ? (d) => scopeReplies(db, d, sc) : null); }
    if (seg[0] === 'mrr' && seg.length === 1 && m === 'GET') return json(await mrrView(env, now)); // Overview MRR cards (src/mrr.js)
    if (seg[0] === 'outliers' && seg.length === 1 && m === 'GET') return json(await outliers(db, parseRange(sp, now), parseScope(sp)));
    if (seg[0] === 'insights' && seg.length === 1 && m === 'GET') return json(await insights(db, parseRange(sp, now), sp.get('date'), now, parseScope(sp)));
    if (seg[0] === 'insights' && seg.length === 1 && m === 'POST') return json(await postInsightDoc(db, await readBody(request, MAX_DOC), who, now));
    if (seg[0] === 'visitors' && seg.length === 1 && m === 'POST') return json(await linkVisitor(db, await readBody(request), now));
    return json({ error: 'Not found' }, 404);
  } catch (err) {
    if (err instanceof Bad) return json({ error: err.message }, err.status);
    console.error('track2 api', err);
    return json({ error: 'Server error' }, 500);
  }
}

// Track v2 collectors (spec t_b186ff189c6741d1, step 3 and 5): JonMac pieces, daily metrics and Skool sales into
// tr_pieces / tr_daily / tr_sales, each collector's live/blocked state in tr_collectors (migration 0042).
// Read-only on every source: nothing is posted, scheduled or messaged. Runs after 07:00 Kelowna from the existing
// 10-minute cron, in its own Worker invocation (src/cron.js startTrackCollectors -> POST TRACK_COLLECT_PATH).
// Each tick spends at most QUERY_BUDGET D1 queries; every collector saves a cursor, so the next tick carries on
// where the last one stopped until the day is complete. The first day is the 90-day backfill and makes the /go links.
import { joinedFromRaw } from './skoolsource.js';
import { cashflowUrl, parseCashflow, CASHFLOW_FIELDS, missingSkoolRenewals, skoolFirstCents, skoolPayments } from './skoolcash.js';
import { skoolMembers } from './mrr.js';
import { clickFilter, syncScannerFlags } from './trackfilter.js';
import { attributeSale, createLink, igHandle, PLATFORM_LABEL, platformCode, safeTarget, upsertPiece, WINDOW_DAYS } from './trackv2.js';
import { pacific } from './channels.js';
import { addDays, dayStartUtc, matchSale, saveAttribution } from './trackv2_api.js';
import { accessToken, getJson } from './youtube.js';
import { discoverSocial } from './trackv2_social.js';
import { descriptionWords, repointWords, tieWordsFromFeed } from './skoolwords.js';

export const BACKFILL_DAYS = 90;
export const DAILY_DAYS = 3; // YouTube Analytics lags 1 to 3 days: the last 3 days are rewritten each run
export const LINK_TARGET = 'https://www.skool.com/jonmac/about'; // AI Video Lab: where every JonMac piece sends clicks
export const SKOOL_GROUP = 'jonmac';
export const SKOOL_BASE_CENTS = 900; // $9/month: a larger LTV jump is a renewal plus extra (apps/openreply/lib/skool/config.ts)
export const QUERY_BUDGET = 400; // D1 allows 1000 queries per Worker invocation: one tick stays far under it
export const RESERVE = 30; // kept back from the budget for the status writes at the end of a tick
export const MAX_FAILS = 6; // a collector that throws this many ticks in one day is given up until tomorrow
export const LEASE_MS = 8 * 60e3; // one tick at a time; a tick that died frees the day for the next one
export const STALE_MS = 2 * 3600e3; // a collector still not done this long after its first tick today is marked failed
export const TRACK_COLLECT_PATH = '/__internal/track-collect';
const SKOOL_PAGES_PER_RUN = 40; // a day's Skool page reads: Skool's WAF blocks after ~250 page reads in 10 minutes
const SKOOL_TABS = ['active', 'cancelling', 'churned'];
export const YT_CHANNELS = { 'jon-mac': 'Jon Mac', jonmacai: '@JonMacAI', 'jon-mac-creates': 'Jon Mac Creates', 'jon-mac-future': 'Jon Mac Future' };
const YT_MAX_VIDEOS = 100;
export const TT_USER = 'jonmacofficial';
export const ZERNIO = 'https://zernio.com/api/v1';
const ZERNIO_PAGES = 20;
const CHROME_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const YT = 'https://www.googleapis.com/youtube/v3';
const ANALYTICS = 'https://youtubeanalytics.googleapis.com/v2/reports';

const iso = (ms = Date.now()) => new Date(ms).toISOString();
const dayOf = (ms) => pacific(iso(ms)).day;
const num = (x) => (x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));
const low = (s) => (s ? String(s).trim().toLowerCase().replace(/^@/, '') || null : null);
const chunks = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));
const marks = (n) => Array(n).fill('?').join(', ');
export class Blocked extends Error {}
export class OverBudget extends Error {}

// ---- query budget --------------------------------------------------------------------------------------------
// A D1 wrapper that counts every statement (a batch counts each of its statements) and refuses past the budget.
export function meter(db, budget = QUERY_BUDGET) {
  let used = 0;
  const spend = (n) => {
    if (used + n > budget) throw new OverBudget(`query budget ${budget} spent`);
    used += n;
  };
  const wrap = (s) => ({
    _s: s,
    bind: (...a) => wrap(s.bind(...a)),
    run: () => { spend(1); return s.run(); },
    first: (c) => { spend(1); return s.first(c); },
    all: () => { spend(1); return s.all(); },
  });
  return {
    prepare: (sql) => wrap(db.prepare(sql)),
    batch: (list) => { if (!list.length) return Promise.resolve([]); spend(list.length); return db.batch(list.map((x) => x._s || x)); },
    get used() { return used; },
    left: () => budget - used,
  };
}
const left = (db) => (typeof db.left === 'function' ? db.left() - RESERVE : Infinity);

// ---- status record -------------------------------------------------------------------------------------------
export async function setCollector(db, name, { status, reason = null, error = null, ok = false, items = null, cursor } = {}, nowMs = Date.now()) {
  const now = iso(nowMs);
  await db.prepare(`INSERT INTO tr_collectors (name, status, reason, last_ok_at, last_error, last_run_at, items, cursor, updated_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?6)
    ON CONFLICT (name) DO UPDATE SET status = excluded.status, reason = excluded.reason, last_error = excluded.last_error,
      last_ok_at = COALESCE(excluded.last_ok_at, last_ok_at), last_run_at = excluded.last_run_at,
      items = COALESCE(excluded.items, items), cursor = COALESCE(excluded.cursor, cursor), updated_at = excluded.updated_at${CHROME_FEEDS.includes(name) ? CHROME_KEEP : ''}`)
    .bind(name, status, reason, ok ? now : null, error, now, items, cursor === undefined ? null : JSON.stringify(cursor)).run();
}

// feed_fb / feed_x / feed_li belong to the daily Chrome collector once it writes a reason starting 'chrome:'
// (card t_54e68fee37ed4d2e): no Worker write replaces such a row, and it goes stale after 26 hours, not 75 minutes.
export const CHROME_FEEDS = ['feed_fb', 'feed_x', 'feed_li'];
export const CHROME_STALE_MS = 26 * 3600e3;
export const chromeOwned = (c) => CHROME_FEEDS.includes(c?.name) && String(c?.reason || '').startsWith('chrome:');
const CHROME_KEEP = " WHERE tr_collectors.reason IS NULL OR substr(tr_collectors.reason, 1, 7) <> 'chrome:'";
// ---- shared writers ------------------------------------------------------------------------------------------
// A piece, its account, and (if it has none yet) its /go link to the AI Video Lab.
export async function ensurePiece(db, p, nowMs = Date.now()) {
  const piece = await upsertPiece(db, p, nowMs);
  if (p.account) await db.prepare('UPDATE tr_pieces SET account = ? WHERE id = ?').bind(p.account, piece.id).run();
  let made = false;
  if (!piece.short_code) { await createLink(db, piece.id, LINK_TARGET, nowMs); made = true; }
  return { id: piece.id, made };
}

const PIECE_SQL = `INSERT INTO tr_pieces (platform, external_id, title, url, thumbnail, posted_at, format, tags, account, created_at, updated_at)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT (platform, external_id) DO UPDATE SET title = COALESCE(excluded.title, title), url = COALESCE(excluded.url, url),
    thumbnail = COALESCE(excluded.thumbnail, thumbnail), posted_at = COALESCE(excluded.posted_at, posted_at),
    format = COALESCE(excluded.format, format),
    tags = CASE WHEN (tags IS NULL OR tags = '' OR tags = '{}') AND excluded.tags != '{}' THEN excluded.tags ELSE tags END,
    account = COALESCE(excluded.account, account), updated_at = excluded.updated_at`;
const PIECE_FIELDS = ['title', 'url', 'thumbnail', 'posted_at', 'format', 'account'];
const tagsJson = (t) => (t && typeof t === 'object' && !Array.isArray(t) && Object.keys(t).length ? JSON.stringify(t) : '{}');
export const piecesCost = (n) => 2 * n + 4 + Math.ceil(n / 50);

// ensurePiece for many at once, in batches: Map "<platform> <external_id>" -> { id, made }. At most 50 a call.
// skipUnchanged: read existing rows first and skip unchanged tr_pieces upserts (saves query budget on large daily runs).
export async function ensurePieces(db, list, nowMs = Date.now(), { skipUnchanged = false } = {}) {
  const now = iso(nowMs);
  const items = list.map((p) => ({
    platform: platformCode(p.platform), external_id: String(p.external_id || '').trim().slice(0, 200),
    title: p.title ?? null, url: p.url ? (safeTarget(p.url) || null) : null,
    thumbnail: p.thumbnail ? (safeTarget(p.thumbnail) || null) : null,
    posted_at: p.posted_at ?? null, format: p.format ?? null, tags: tagsJson(p.tags), account: p.account || null,
  })).filter((p) => p.platform && p.external_id);
  const out = new Map();
  if (!items.length) return out;
  let found;
  if (skipUnchanged) {
    const byKey = new Map();
    for (const p of items) {
      const k = `${p.platform} ${p.external_id}`;
      const prev = byKey.get(k);
      byKey.set(k, prev ? {
        platform: p.platform, external_id: p.external_id,
        ...Object.fromEntries(PIECE_FIELDS.map((f) => [f, p[f] ?? prev[f]])),
        tags: p.tags !== '{}' ? p.tags : prev.tags,
      } : p);
    }
    const unique = [...byKey.values()];
    const existing = new Map();
    for (const code of [...new Set(unique.map((p) => p.platform))]) {
      for (const part of chunks(unique.filter((p) => p.platform === code).map((p) => p.external_id), 50)) {
        for (const r of (await db.prepare(`SELECT id, platform, external_id, short_code, title, url, thumbnail, posted_at, format, account, tags FROM tr_pieces WHERE platform = ? AND external_id IN (${marks(part.length)})`)
          .bind(code, ...part).all()).results || []) {
          existing.set(`${r.platform} ${r.external_id}`, r);
        }
      }
    }
    const dirty = unique.filter((p) => {
      const r = existing.get(`${p.platform} ${p.external_id}`);
      return !r || PIECE_FIELDS.some((f) => p[f] != null && p[f] !== r[f]) || (p.tags !== '{}' && (!r.tags || r.tags === '{}'));
    });
    if (dirty.length) {
      const dirtyPlats = [...new Set(dirty.map((p) => p.platform))];
      await db.batch([
        ...dirtyPlats.map((code) => db.prepare('INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES (?, ?, ?)').bind(code, PLATFORM_LABEL[code] || code, now)),
        ...dirty.map((p) => db.prepare(PIECE_SQL).bind(p.platform, p.external_id, p.title, p.url, p.thumbnail, p.posted_at, p.format, p.tags, p.account, now, now)),
      ]);
      const missing = dirty.filter((p) => !existing.has(`${p.platform} ${p.external_id}`));
      for (const code of [...new Set(missing.map((p) => p.platform))]) {
        for (const part of chunks(missing.filter((p) => p.platform === code).map((p) => p.external_id), 50)) {
          for (const r of (await db.prepare(`SELECT id, platform, external_id, short_code FROM tr_pieces WHERE platform = ? AND external_id IN (${marks(part.length)})`)
            .bind(code, ...part).all()).results || []) {
            existing.set(`${r.platform} ${r.external_id}`, r);
          }
        }
      }
    }
    found = [...existing.values()];
  } else {
    const platforms = [...new Set(items.map((p) => p.platform))];
    await db.batch([
      ...platforms.map((code) => db.prepare('INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES (?, ?, ?)').bind(code, PLATFORM_LABEL[code] || code, now)),
      ...items.map((p) => db.prepare(PIECE_SQL).bind(p.platform, p.external_id, p.title, p.url, p.thumbnail, p.posted_at, p.format, p.tags, p.account, now, now)),
    ]);
    found = [];
    for (const code of platforms) {
      for (const part of chunks(items.filter((p) => p.platform === code).map((p) => p.external_id), 50)) {
        found.push(...((await db.prepare(`SELECT id, platform, external_id, short_code FROM tr_pieces WHERE platform = ? AND external_id IN (${marks(part.length)})`)
          .bind(code, ...part).all()).results || []));
      }
    }
  }
  const fresh = found.filter((r) => !r.short_code);
  if (fresh.length) {
    await db.batch(fresh.map((r) => db.prepare('UPDATE tr_pieces SET short_code = ?, target_url = ?, updated_at = ? WHERE id = ? AND short_code IS NULL')
      .bind(`${r.platform}-${r.id}`, LINK_TARGET, now, r.id)));
  }
  for (const r of found) out.set(`${r.platform} ${r.external_id}`, { id: r.id, made: !r.short_code });
  return out;
}

// One row per (piece, day): a rerun fills in or replaces numbers, never adds a second row.
const dailyStmt = (db, pieceId, date, m, nowMs) => db.prepare(`INSERT INTO tr_daily (piece_id, date, views, impressions, ctr, avd, clicks, views_total, likes, comments, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT (piece_id, date) DO UPDATE SET views = COALESCE(excluded.views, views), impressions = COALESCE(excluded.impressions, impressions),
      ctr = COALESCE(excluded.ctr, ctr), avd = COALESCE(excluded.avd, avd), clicks = COALESCE(excluded.clicks, clicks),
      views_total = COALESCE(excluded.views_total, views_total), likes = COALESCE(excluded.likes, likes), comments = COALESCE(excluded.comments, comments),
      updated_at = excluded.updated_at`)
  .bind(pieceId, date, num(m.views), num(m.impressions), num(m.ctr), num(m.avd), num(m.clicks), num(m.views_total), num(m.likes), num(m.comments), iso(nowMs));
export async function upsertDaily(db, pieceId, date, m, nowMs = Date.now()) {
  await dailyStmt(db, pieceId, date, m, nowMs).run();
}

// Lifetime counts as today's rows: views today = lifetime now minus the last earlier lifetime. First read (no earlier
// lifetime): the whole lifetime counts on the piece's posted day (today if unknown), so the backfill shows real views.
// rows: [{ id, total, extra }]. Costs one read per 90 pieces and one batch.
async function lifetimeToday(db, rows, today, nowMs) {
  const prev = new Map(), posted = new Map(), counted = new Set();
  for (const part of chunks(rows.map((r) => r.id), 90)) {
    const got = (await db.prepare(`SELECT d.piece_id, d.views_total FROM tr_daily d WHERE d.piece_id IN (${marks(part.length)}) AND d.date = (
      SELECT MAX(x.date) FROM tr_daily x WHERE x.piece_id = d.piece_id AND x.date < ? AND x.views_total IS NOT NULL)`).bind(...part, today).all()).results || [];
    for (const r of got) prev.set(r.piece_id, r.views_total);
    const ps = (await db.prepare(`SELECT p.id, p.posted_at, EXISTS (SELECT 1 FROM tr_daily x WHERE x.piece_id = p.id AND x.views IS NOT NULL) AS counted
      FROM tr_pieces p WHERE p.id IN (${marks(part.length)})`).bind(...part).all()).results || [];
    for (const p of ps) {
      if (p.posted_at) posted.set(p.id, pacific(p.posted_at).day);
      if (p.counted) counted.add(p.id);
    }
  }
  const stmts = [];
  for (const r of rows) {
    const before = prev.get(r.id);
    // Never counted yet (first read, or read only before this rule): the whole lifetime goes on the posted day.
    if (r.total != null && (before == null || !counted.has(r.id))) {
      const day = posted.get(r.id) && posted.get(r.id) < today ? posted.get(r.id) : today;
      if (day !== today) stmts.push(dailyStmt(db, r.id, day, { views: r.total }, nowMs));
      stmts.push(dailyStmt(db, r.id, today, { ...(r.extra || {}), views: day === today ? r.total : 0, views_total: r.total }, nowMs));
      continue;
    }
    const views = r.total != null ? Math.max(0, r.total - before) : null;
    stmts.push(dailyStmt(db, r.id, today, { ...(r.extra || {}), views, views_total: r.total }, nowMs));
  }
  await db.batch(stmts);
}

// ---- sales ---------------------------------------------------------------------------------------------------
const saleStmt = (db, s, hit, nowMs) => db.prepare(`INSERT OR IGNORE INTO tr_sales (id, source, kind, amount, currency, email, ig_handle, visitor_id, matched_piece, matched_click, at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  .bind(s.id, s.source, s.kind, num(s.amount), s.currency || 'USD', low(s.email), low(s.ig_handle), s.visitor_id || null, hit.piece_id, hit.click_id, s.at, iso(nowMs));

// Stores a sale once (by id) with its last-click match; unmatched sales keep matched_piece NULL = "No source".
export async function recordSale(db, s, nowMs = Date.now()) {
  const saleMs = Date.parse(s.at);
  const from = iso(saleMs - WINDOW_DAYS * 864e5);
  const F = s.visitor_id ? await clickFilter(db, 'tr_clicks') : null; // a team or own-tool click never claims a sale
  const clicks = s.visitor_id
    ? (await db.prepare(`SELECT id, at, piece_id, visitor_id FROM tr_clicks WHERE visitor_id = ? AND at >= ? AND at <= ? AND ${F.saleClause}`).bind(s.visitor_id, from, s.at, ...F.params).all()).results || []
    : [];
  const hit = attributeSale(s, clicks);
  const r = await saleStmt(db, s, hit, nowMs).run();
  return { added: r.meta?.changes === 1, ...hit };
}

// apps/openreply/lib/skool/roster.ts parseRosterUser, plus the email the members page carries.
export { igHandle };
// Skool's join survey (member.metadata.survey): JSON whose shape varies, read as [question, answer] pairs. Bad JSON = none.
const txt = (x) => (x == null ? '' : typeof x === 'object' ? String(x.answer ?? x.value ?? x.text ?? x.label ?? x.question ?? '') : String(x)).trim();
export function surveyAnswers(raw) {
  let d = raw;
  if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return []; } }
  if (!d || typeof d !== 'object') return [];
  if (!Array.isArray(d)) {
    if (Array.isArray(d.questions) && Array.isArray(d.answers)) return d.questions.map((q, i) => [txt(q?.question ?? q?.label ?? q?.text ?? q), txt(d.answers[i])]);
    const list = d.survey ?? d.answers ?? d.questions;
    if (!Array.isArray(list)) return Object.entries(d).filter(([, v]) => v == null || typeof v !== 'object').map(([k, v]) => [k, txt(v)]);
    d = list;
  }
  return d.filter((x) => x && typeof x === 'object')
    .map((x) => [`${x.question ?? x.label ?? x.title ?? x.q ?? x.key ?? ''} ${x.type ?? ''}`.trim(), txt(x.answer ?? x.value ?? x.a ?? x.response)]);
}
const okEmail = (e) => { const v = low(e); return v && v.length <= 200 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : null; };
const surveyEmail = (qa) => okEmail((qa.find(([q, a]) => /e-?mail/i.test(q) && okEmail(a)) || qa.find(([, a]) => okEmail(a)))?.[1]);
const surveyIg = (qa) => qa.filter(([q]) => /instagram/i.test(q)).map(([, a]) => igHandle(a)).find(Boolean) || null;
export function parseMembers(html, tab) {
  const data = /<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(String(html));
  if (!data) return null;
  let pp;
  try { pp = JSON.parse(data[1])?.props?.pageProps; } catch { return null; }
  if (!pp || !Array.isArray(pp.users)) return null;
  const rows = pp.users.map((u) => {
    const m = u.member;
    if (!m?.id) return null;
    const status = tab === 'active' && m.billingCanceled ? 'cancelling' : tab;
    const joined = Date.parse(m.approvedAt || m.createdAt || '');
    const removed = Number(m.metadata?.removedAt || 0); // nanoseconds
    const cancelled = Date.parse(m.billingCanceled || '');
    const ltv = Number(m.metadata?.mbsltv || 0);
    const raw = m.metadata?.survey;
    const survey = raw == null || raw === '' ? null : typeof raw === 'string' ? raw : JSON.stringify(raw);
    const qa = surveyAnswers(raw);
    return {
      member_id: String(m.id), name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || null, status,
      email: okEmail(m.metadata?.mbme) || surveyEmail(qa) || low(u.email),
      ig_handle: igHandle(u.metadata?.linkInstagram) || surveyIg(qa),
      location: String(m.metadata?.requestLocation || '').trim().slice(0, 200) || null, // e.g. "austin (united states)"
      survey_json: survey ? survey.slice(0, 4000) : null,
      approved_at: Number.isFinite(joined) ? iso(joined) : null,
      removed_at: status === 'churned' && removed > 0 ? iso(Math.round(removed / 1e6)) : null,
      cancelled_at: status === 'cancelling' && Number.isFinite(cancelled) ? iso(cancelled) : null,
      ltv_cents: Number.isFinite(ltv) && ltv > 0 ? Math.round(ltv) : 0,
      joined_from: joinedFromRaw(m.metadata), // Skool's "Joined from" (src/skoolsource.js)
    };
  }).filter(Boolean);
  return { rows, total: Number(pp.total || 0) || 0 };
}

// A renewal is seen when LTV rises, often a day after Skool charged. Date it at the latest monthly billing day of
// approved_at (same day and time, clamped to month length) at or before now, if that is within the last 7 days.
export function renewalAt(approvedAt, nowMs) {
  const j = new Date(Date.parse(approvedAt || ''));
  if (Number.isNaN(j.getTime())) return nowMs;
  const n = new Date(nowMs);
  const at = (y, mo) => { const last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate(); return Date.UTC(y, mo, Math.min(j.getUTCDate(), last), j.getUTCHours(), j.getUTCMinutes(), j.getUTCSeconds(), j.getUTCMilliseconds()); };
  let a = at(n.getUTCFullYear(), n.getUTCMonth());
  if (a > nowMs) a = at(n.getUTCFullYear(), n.getUTCMonth() - 1);
  return a > j.getTime() && nowMs - a <= 7 * 864e5 ? a : nowMs;
}

// apps/openreply/lib/skool/events.ts deriveEvents, as tr_sales rows: join (first payment as its amount), renewal
// (any later LTV rise; Skool upsells are not counted, Commas owns upsells), cancel (cancelling or churned, once per membership).
// A member first seen with a join older than the backfill window is only stored, not counted.
export function skoolSales(prev, cur, nowMs, windowDays = BACKFILL_DAYS) {
  const out = [];
  const joinMs = Date.parse(cur.approved_at || '') || nowMs;
  const base = { source: 'skool', email: cur.email, ig_handle: cur.ig_handle };
  const joinId = `skool:${cur.member_id}:join:${joinMs}`;
  const cancel = () => ({ ...base, id: `skool:${cur.member_id}:cancel:${joinMs}`, kind: 'cancel', amount: null, at: cur.cancelled_at || cur.removed_at || iso(nowMs) });
  const minMs = nowMs - windowDays * 864e5;
  if (!prev) {
    const pays = cur.ltv_cents ? skoolPayments(cur, nowMs) : [];
    if (joinMs >= minMs) {
      const firstAmt = pays.length ? pays[0].cents / 100 : (cur.ltv_cents ? cur.ltv_cents / 100 : null);
      out.push({ ...base, id: joinId, kind: 'join', amount: firstAmt, at: iso(joinMs) });
      if (cur.status !== 'active') out.push(cancel());
    }
    let cum = 0;
    for (const p of pays) {
      cum += p.cents;
      if (p.renewal && p.at >= minMs) {
        out.push({ ...base, id: `skool:${cur.member_id}:renewal:${cum}`, kind: 'renewal', amount: p.cents / 100, at: iso(p.at) });
      }
    }
    return out;
  }
  const rejoined = prev.status === 'churned' && cur.status !== 'churned' && cur.approved_at && (!prev.approved_at || Date.parse(cur.approved_at) > Date.parse(prev.approved_at));
  if (rejoined) out.push({ ...base, id: joinId, kind: 'join', amount: null, at: iso(joinMs) });
  const delta = cur.ltv_cents - (prev.ltv_cents || 0);
  if (delta > 0) {
    if (!prev.ltv_cents) out.push({ ...base, id: joinId, kind: 'join', amount: delta / 100, at: iso(joinMs), firstPay: true });
    else {
      // Multi-cycle LTV jump (e.g. missed billing cycle): split into individual $9 renewal rows when payments align.
      let multi = null;
      if (delta > SKOOL_BASE_CENTS && delta % SKOOL_BASE_CENTS === 0 && cur.ltv_cents % SKOOL_BASE_CENTS === 0) {
        const rows = [];
        let cum = 0;
        for (const p of skoolPayments(cur, nowMs)) {
          cum += p.cents;
          if (p.renewal && cum > prev.ltv_cents && cum <= cur.ltv_cents) rows.push({ cum, p });
        }
        if (rows.length > 1 && rows.reduce((n, x) => n + x.p.cents, 0) === delta) multi = rows;
      }
      if (multi) {
        for (const { cum, p } of multi) out.push({ ...base, id: `skool:${cur.member_id}:renewal:${cum}`, kind: 'renewal', amount: p.cents / 100, at: iso(p.at) });
      } else {
        out.push({ ...base, id: `skool:${cur.member_id}:renewal:${cur.ltv_cents}`, kind: 'renewal', amount: delta / 100, at: iso(renewalAt(cur.approved_at, nowMs)) });
      }
    }
  }
  if (cur.status !== 'active' && (prev.status === 'active' || rejoined)) out.push(cancel());
  return out;
}

async function skoolPage(fetchFn, token, tab, page) {
  const res = await fetchFn(`https://www.skool.com/${SKOOL_GROUP}/-/members?${new URLSearchParams({ t: tab, p: String(page) })}`, {
    redirect: 'manual', headers: { 'User-Agent': CHROME_UA, Cookie: `auth_token=${token}` },
  });
  if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) throw new Blocked(`Skool sign-in token expired (members page answered ${res.status})`);
  if (res.status === 429) throw new Error('Skool rate limit (429)');
  if (!res.ok) throw new Error(`Skool members page ${tab} ${page} answered ${res.status}`);
  const parsed = parseMembers(await res.text(), tab);
  if (!parsed) throw new Blocked('Skool members list missing (token expired, or Skool changed the page)');
  return parsed;
}

const MEMBER_FIELDS = ['name', 'status', 'approved_at', 'removed_at', 'cancelled_at', 'ltv_cents'];
const FILL_FIELDS = ['email', 'ig_handle', 'location', 'survey_json']; // set once: a stored value is never overwritten
// The writes for one roster page: sales from each member's change, and the member rows that changed. null = over budget.
async function skoolPageWrites(db, rows, seen, nowMs, room) {
  const fresh = rows.filter((r) => !seen.has(r.member_id));
  const prevs = new Map();
  if (fresh.length) {
    for (const r of (await db.prepare(`SELECT * FROM tr_skool_members WHERE member_id IN (${marks(fresh.length)})`).bind(...fresh.map((r) => r.member_id)).all()).results || []) prevs.set(r.member_id, r);
  }
  const stmts = [];
  const sales = []; // [index of its insert in stmts, kind, flagged, sale]
  for (const cur of fresh) {
    const prev = prevs.get(cur.member_id) || null;
    // An old churned entry for someone who has since rejoined: the newer membership wins.
    if (prev && cur.status === 'churned' && prev.status !== 'churned' && Date.parse(prev.approved_at || 0) > Date.parse(cur.approved_at || 0)) continue;
    const list = skoolSales(prev, cur, nowMs);
    for (const s of list) {
      if (s.firstPay) stmts.push(db.prepare('UPDATE tr_sales SET amount = ? WHERE id = ? AND amount IS NULL').bind(s.amount, s.id));
      const hit = attributeSale(s, []); // roster sales carry no visitor id
      sales.push([stmts.length, s.kind, hit.flagged, s]);
      stmts.push(saleStmt(db, s, hit, nowMs));
    }
    const same = prev && !(cur.joined_from && !prev.joined_from) && MEMBER_FIELDS.every((k) => cur[k] === prev[k]) && FILL_FIELDS.every((k) => prev[k] != null || cur[k] == null);
    if (same && !list.length) continue;
    stmts.push(db.prepare(`INSERT INTO tr_skool_members (member_id, name, email, ig_handle, status, approved_at, removed_at, cancelled_at, ltv_cents, updated_at, joined_from, location, survey_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (member_id) DO UPDATE SET name = excluded.name, email = COALESCE(email, excluded.email), joined_from = COALESCE(excluded.joined_from, joined_from),
      ig_handle = COALESCE(ig_handle, excluded.ig_handle), status = excluded.status, approved_at = excluded.approved_at, removed_at = excluded.removed_at,
      cancelled_at = excluded.cancelled_at, ltv_cents = excluded.ltv_cents, updated_at = excluded.updated_at,
      location = COALESCE(location, excluded.location), survey_json = COALESCE(survey_json, excluded.survey_json)`)
      .bind(cur.member_id, cur.name, cur.email, cur.ig_handle, cur.status, cur.approved_at, cur.removed_at, cur.cancelled_at, cur.ltv_cents, iso(nowMs), cur.joined_from ?? null, cur.location ?? null, cur.survey_json ?? null));
  }
  if (stmts.length > room()) return null;
  return { fresh, stmts, sales };
}
// Counts the sales a page batch added. A new join with an email or IG handle is matched to that buyer's clicks
// (matchSale); an existing tr_sales row is never re-matched here.
async function countSales(db, w, done, counts) {
  for (const [i, kind, flagged, s] of w.sales) {
    if (done[i]?.meta?.changes !== 1) continue;
    counts[{ join: 'joins', renewal: 'renewals', cancel: 'cancels' }[kind]]++;
    let miss = flagged;
    if (kind === 'join' && (s.email || s.ig_handle) && left(db) > 30) miss = !(await matchSale(db, s.id).catch(() => null))?.piece_id;
    if (miss) counts.no_source++;
  }
}

// Skool joins, renewals and cancels for AI Video Lab. Page 1 of the active tab once a day (new joins), then the
// rest of the roster from the saved cursor, so the whole list is covered every few days.
// cursor: { tab, page } roster place, plus today's { read, front, zap }; fresh = a new Kelowna day.
export async function collectSkool(env, { fetchFn = globalThis.fetch, nowMs = Date.now(), cursor = null, fresh = true, pages = SKOOL_PAGES_PER_RUN } = {}) {
  const token = String(env.SKOOL_AUTH_TOKEN || '').trim();
  if (!token) throw new Blocked('no Skool auth token in the Worker');
  const db = env.DB;
  const c = cursor || {};
  let at = SKOOL_TABS.includes(c.tab) ? { tab: c.tab, page: Math.max(1, c.page | 0) } : { tab: 'active', page: 1 };
  let read = fresh ? 0 : c.read | 0;
  let front = fresh ? false : !!c.front;
  let zap = fresh ? false : !!c.zap;
  let ren = fresh ? false : !!c.ren;
  const counts = { pages: 0, members: 0, joins: 0, renewals: 0, cancels: 0, no_source: 0 };
  const seen = new Set();
  const save = () => ({ tab: at.tab, page: at.page, read, front, zap, ren });
  let failed = null;
  while (read < pages) {
    if (left(db) < 2) return { counts, cursor: save(), done: false };
    const fixed = !front && !(at.tab === 'active' && at.page === 1);
    const want = fixed ? { tab: 'active', page: 1 } : at;
    let res;
    try { res = await skoolPage(fetchFn, token, want.tab, want.page); } catch (err) {
      if (err instanceof Blocked) throw err;
      failed = err; break;
    }
    const w = await skoolPageWrites(db, res.rows, seen, nowMs, () => left(db));
    if (!w) return { counts, cursor: save(), done: false }; // this page is read again next tick
    await countSales(db, w, await db.batch(w.stmts), counts);
    for (const r of w.fresh) seen.add(r.member_id);
    counts.members += w.fresh.length;
    counts.pages++; read++;
    if (want.tab === 'active' && want.page === 1) front = true;
    if (!fixed) {
      const last = !res.rows.length || want.page * 30 >= res.total;
      at = last ? { tab: SKOOL_TABS[(SKOOL_TABS.indexOf(at.tab) + 1) % SKOOL_TABS.length], page: 1 } : { tab: at.tab, page: at.page + 1 };
    }
  }
  if (failed && !counts.pages) throw failed; // nothing read: a failed tick, retried up to MAX_FAILS times today
  if (failed) return { counts, cursor: save(), done: false, error: failed.message }; // carries on next tick
  // Zapier paid joins (src/skool.js skool_sales) the roster has not reached yet, so a sale shows the day it happens.
  if (!zap) {
    const list = (await db.prepare('SELECT id, email, at, amount FROM skool_sales WHERE at >= ?').bind(iso(nowMs - DAILY_DAYS * 864e5)).all()).results || [];
    if (2 * list.length > left(db)) return { counts, cursor: save(), done: false };
    for (const z of list) {
      const have = z.email && await db.prepare("SELECT 1 FROM tr_sales WHERE source = 'skool' AND kind = 'join' AND email = ? AND ABS(julianday(at) - julianday(?)) < 3").bind(z.email, z.at).first();
      if (have) continue;
      const r = await recordSale(db, { id: `skool:zap:${z.id}`, source: 'skool', kind: 'join', amount: z.amount, email: z.email, at: z.at }, nowMs);
      if (r.added) {
        counts.joins++;
        let miss = r.flagged;
        if (miss && z.email && left(db) > 30) miss = !(await matchSale(db, `skool:zap:${z.id}`).catch(() => null))?.piece_id;
        if (miss) counts.no_source++;
      }
    }
    zap = true;
  }
  // Store Track's attribution (last content-piece click rule) on sales that have none yet, so MacFrames reads it from D1.
  if (left(db) > 60) {
    try { counts.attributed = (await saveAttribution(db, { limit: 50 }, nowMs)).written; } catch (err) { console.error('skool attribution', err); }
  }
  // Append-only self-heal for any unrecorded Skool renewals within BACKFILL_DAYS (INSERT OR IGNORE; existing rows never change).
  // Members whose join row is read as a lumped total (skoolFirstCents) are left to the read side: that reading is a guess
  // that can change as months pass, so it is never stored. A backlog bigger than the budget is written over several ticks.
  if (!ren) {
    if (left(db) < 3) return { counts, cursor: save(), done: false };
    const members = (await skoolMembers(db).catch(() => []))
      .filter((m) => !(Number(m.first_cents) > 0) || skoolFirstCents(m, nowMs) === Math.round(Number(m.first_cents)));
    const recorded = (await db.prepare("SELECT id, at, amount FROM tr_sales WHERE source = 'skool' AND kind = 'renewal'").all()).results || [];
    const missing = missingSkoolRenewals(members, recorded, nowMs - BACKFILL_DAYS * 864e5, nowMs + 1, nowMs);
    const part = missing.slice(0, Math.max(0, left(db)));
    if (part.length) {
      const done = await db.batch(part.map((s) => saleStmt(db, s, { piece_id: null, click_id: null, flagged: true }, nowMs)));
      for (const r of done) if (r?.meta?.changes === 1) { counts.renewals++; counts.no_source++; }
    }
    if (part.length < missing.length) return { counts, cursor: save(), done: false };
    ren = true;
  }
  return { counts, cursor: save(), done: true };
}

// ---- same-day Skool (owner: "all sales must be tracked 100%") --------------------------------------------------
// The existing 10-minute tick reads page 1 of the active roster every tick (9-minute gate, so always within 15 minutes), with the daily collector's own
// writes (skoolPageWrites), so a join, renewal or cancel lands in tr_sales the same day. Same ids: never a duplicate.
// The window is stamped in tr_collectors (skool_quick), like the YouTube feed's hour.
export const SKOOL_QUICK = 'skool_quick';
export const QUICK_EVERY_MS = 9 * 60e3; // under the 10-minute tick: runs every tick
const QUICK_BUDGET = 100; // feed 100 + social 100 + quick 100 + daily 400 + reconcile (a few) stays far under D1 1000
const QUICK_MAX_PAGES = 5; // up to 150 active members every 10 min; stops at a page with no paying member (order is not by plan)
export async function quickSkool(env, { fetchFn = globalThis.fetch, nowMs = Date.now(), force = false } = {}) {
  const token = String(env?.SKOOL_AUTH_TOKEN || '').trim();
  if (!env?.DB || !token) return null;
  const last = await env.DB.prepare('SELECT last_run_at FROM tr_collectors WHERE name = ?').bind(SKOOL_QUICK).first();
  if (!force && last?.last_run_at && nowMs - Date.parse(last.last_run_at) < QUICK_EVERY_MS) return null;
  const counts = { members: 0, joins: 0, renewals: 0, cancels: 0, no_source: 0 };
  const seen = new Set();
  let pages = 0;
  try {
    const db = meter(env.DB, QUICK_BUDGET);
    for (let p = 1; p <= QUICK_MAX_PAGES; p++) {
      if (p > 1 && left(db) < 5) break;
      const res = await skoolPage(fetchFn, token, 'active', p);
      const w = await skoolPageWrites(db, res.rows, seen, nowMs, () => left(db));
      if (!w) { if (p === 1) throw new Error('page 1 did not fit the query budget'); break; }
      await countSales(db, w, await db.batch(w.stmts), counts);
      for (const r of w.fresh) seen.add(r.member_id);
      counts.members += w.fresh.length;
      pages++;
      if (!res.rows.length || p * 30 >= res.total || !res.rows.some((r) => r.ltv_cents > 0)) break;
    }
    const pg = pages <= 1 ? 'page 1' : `pages 1..${pages}`;
    await setCollector(env.DB, SKOOL_QUICK, { status: 'live', ok: true, items: counts.members, reason: `${pg} every 10 min: ${counts.joins} new joins, ${counts.renewals} renewals, ${counts.cancels} cancels`, cursor: counts }, nowMs);
    return counts;
  } catch (err) {
    // Still stamp the window, so a failing read is shown and is not retried every tick.
    await setCollector(env.DB, SKOOL_QUICK, { status: 'blocked', reason: err instanceof Blocked ? err.message : `failed: ${String(err?.message || err).slice(0, 200)}`, error: String(err?.message || err).slice(0, 300) }, nowMs);
    throw err;
  }
}

// ---- daily reconcile: Skool's joins for yesterday (Kelowna) vs tr_sales --------------------------------------
// Once a day after 08:00 Kelowna: the active roster (newest first, up to 3 pages) gives yesterday's joins and their first
// payments; tr_sales must have the same count and dollars. A gap is a blocked skool_reconcile row, which the Track
// Insights health list shows as a Fix line (src/trackv2_api.js insights) and Dashboard 3's Needs you shows (src/d3.js, display only). A failed check retries hourly.
export const SKOOL_RECONCILE = 'skool_reconcile';
const RECONCILE_PAGES = 3;
export async function reconcileSkool(env, { fetchFn = globalThis.fetch, nowMs = Date.now(), force = false } = {}) {
  const token = String(env?.SKOOL_AUTH_TOKEN || '').trim();
  if (!env?.DB || !token) return null;
  const { day: today, time } = pacific(iso(nowMs));
  if (!force && time < '08:00') return null;
  const day = addDays(today, -1);
  const row = await env.DB.prepare('SELECT last_run_at, cursor FROM tr_collectors WHERE name = ?').bind(SKOOL_RECONCILE).first();
  let c = null;
  try { c = JSON.parse(row?.cursor || 'null'); } catch { /* bad cursor: run */ }
  if (!force && c?.day === day && c.done) return null;
  if (!force && row?.last_run_at && nowMs - Date.parse(row.last_run_at) < FEED_EVERY_MS) return null;
  const from = dayStartUtc(day), to = dayStartUtc(today);
  try {
    const skool = { joins: 0, amount: 0 };
    for (let p = 1; p <= RECONCILE_PAGES; p++) {
      const res = await skoolPage(fetchFn, token, 'active', p);
      let older = false;
      for (const m of res.rows) {
        const t = Date.parse(m.approved_at || '');
        if (t < from) older = true;
        else if (t < to) { skool.joins++; skool.amount += m.ltv_cents / 100; }
      }
      if (older || !res.rows.length || p * 30 >= res.total) break;
    }
    const t = await env.DB.prepare("SELECT COUNT(*) n, SUM(COALESCE(amount, 0)) amt FROM tr_sales WHERE source = 'skool' AND kind = 'join' AND at >= ? AND at < ?")
      .bind(iso(from), iso(to)).first();
    const track = { joins: t?.n || 0, amount: Math.round((t?.amt || 0) * 100) / 100 };
    skool.amount = Math.round(skool.amount * 100) / 100;
    const gap = skool.joins !== track.joins || Math.abs(skool.amount - track.amount) >= 0.01;
    const said = (x) => `${x.joins} joins ($${x.amount})`;
    const reason = gap ? `Sales gap on ${day}: Skool has ${said(skool)}, Track has ${said(track)}` : `Skool and Track agree on ${day}: ${said(skool)}`;
    await setCollector(env.DB, SKOOL_RECONCILE, { status: gap ? 'blocked' : 'live', ok: !gap, reason, items: skool.joins, cursor: { day, done: true, gap, skool, track } }, nowMs);
    return { day, gap, skool, track };
  } catch (err) {
    await setCollector(env.DB, SKOOL_RECONCILE, { status: 'blocked', reason: `reconcile not run: ${String(err?.message || err).slice(0, 200)}`, error: String(err?.message || err).slice(0, 300), cursor: { day, done: false } }, nowMs);
    throw err;
  }
}

// ---- YouTube -------------------------------------------------------------------------------------------------
const seconds = (d) => { const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(d || ''); return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : null; };

// One channel from day `from` on; stops (returns next day to do) when the budget runs short.
async function ytChannel(env, fetchFn, row, days, from, nowMs) {
  const db = env.DB;
  const token = await accessToken(env, fetchFn, row);
  const sinceMs = nowMs - BACKFILL_DAYS * 864e5; // pieces of the last 90 days; metrics for the last `days` days
  const ch = (await getJson(fetchFn, `${YT}/channels?part=contentDetails&mine=true`, token)).items?.[0];
  if (!ch || ch.id !== row.channel_id) throw new Blocked(`${YT_CHANNELS[row.channel]}: the saved Google login no longer opens this channel, needs Jon's Google Allow again`);
  const items = [];
  for (let pageToken = '', n = 0; n < 4; n++) {
    const p = await getJson(fetchFn, `${YT}/playlistItems?${new URLSearchParams({ part: 'snippet,contentDetails', maxResults: '50', playlistId: ch.contentDetails.relatedPlaylists.uploads, ...(pageToken ? { pageToken } : {}) })}`, token);
    items.push(...(p.items || []));
    const oldest = Date.parse(p.items?.at(-1)?.contentDetails?.videoPublishedAt || '');
    if (!p.nextPageToken || oldest < sinceMs) break;
    pageToken = p.nextPageToken;
  }
  const recent = items.filter((i) => /^[\w-]{11}$/.test(i.contentDetails?.videoId || '') && Date.parse(i.contentDetails?.videoPublishedAt || '') >= sinceMs);
  const videos = new Map();
  for (let i = 0; i < recent.length; i += 50) {
    const ids = recent.slice(i, i + 50).map((x) => x.contentDetails.videoId).join(',');
    for (const v of (await getJson(fetchFn, `${YT}/videos?part=contentDetails,statistics,status&id=${ids}`, token)).items || []) videos.set(v.id, v);
  }
  // Newest 100 public videos: their pieces fit in one tick's budget (2 a day at most is ~180 in 90 days, both channels).
  const pub = recent.filter((it) => videos.get(it.contentDetails.videoId)?.status?.privacyStatus === 'public').slice(0, YT_MAX_VIDEOS);
  const pieces = new Map();
  const c = { pieces: 0, links: 0, rows: 0 };
  if (from === 1) { // the channel's first slice today: pieces, links and today's lifetime count
    if (piecesCost(pub.length) + pub.length > left(db)) return { ...c, next: 1 };
    for (const part of chunks(pub, 50)) {
      const made = await ensurePieces(db, part.map((it) => {
        const id = it.contentDetails.videoId;
        const len = seconds(videos.get(id).contentDetails?.duration);
        const sn = it.snippet || {};
        const format = len != null && len <= 180 ? 'short' : 'long';
        return { platform: 'yt', external_id: id, account: row.channel, title: sn.title, url: `https://www.youtube.com/watch?v=${id}`,
          thumbnail: sn.thumbnails?.medium?.url || sn.thumbnails?.default?.url, posted_at: it.contentDetails.videoPublishedAt,
          format, tags: sn.title ? ytAutoTags(sn.title, format) : null };
      }), nowMs);
      for (const it of part) {
        const p = made.get(`yt ${it.contentDetails.videoId}`);
        if (!p) continue;
        pieces.set(it.contentDetails.videoId, p.id);
        c.links += p.made ? 1 : 0;
      }
    }
    await db.batch([...pieces].map(([id, pieceId]) => dailyStmt(db, pieceId, dayOf(nowMs), { views_total: videos.get(id).statistics?.viewCount }, nowMs)));
    c.pieces = pieces.size;
  } else { // carrying on: the pieces exist, read their ids
    for (const part of chunks(pub.map((it) => it.contentDetails.videoId), 90)) {
      for (const r of (await db.prepare(`SELECT id, external_id FROM tr_pieces WHERE platform = 'yt' AND external_id IN (${marks(part.length)})`).bind(...part).all()).results || []) pieces.set(r.external_id, r.id);
    }
  }
  // Per day: views and AVD from Analytics (one call a day), impressions and CTR from the stored reach reports.
  const firstDay = dayOf(nowMs - (days + 1) * 864e5);
  const reach = new Map(((await db.prepare('SELECT youtube_id, day, impressions, ctr FROM yt_reach WHERE channel = ? AND day >= ?').bind(row.channel, firstDay).all()).results || [])
    .map((r) => [`${r.youtube_id} ${r.day}`, r]));
  let d = from;
  for (; d <= days && pieces.size; d++) {
    if (pieces.size > left(db)) return { ...c, next: d };
    const day = dayOf(nowMs - d * 864e5);
    const q = new URLSearchParams({ ids: 'channel==MINE', startDate: day, endDate: day, dimensions: 'video', metrics: 'views,averageViewDuration', sort: '-views', maxResults: '200' });
    const got = new Map(((await getJson(fetchFn, `${ANALYTICS}?${q}`, token)).rows || []).map(([id, views, avd]) => [id, { views, avd }]));
    const stmts = [];
    for (const [id, pieceId] of pieces) {
      const a = got.get(id);
      const r = reach.get(`${id} ${day}`);
      if (!a && !r) continue;
      stmts.push(dailyStmt(db, pieceId, day, { views: a?.views, avd: a && Number(a.views) > 0 ? a.avd : null, impressions: r?.impressions, ctr: r?.ctr }, nowMs));
    }
    await db.batch(stmts);
    c.rows += stmts.length;
  }
  return { ...c, next: null };
}

// Jon Mac main and @JonMacAI, through the read-only Google logins in yt_api. A channel without one is skipped.
// Jon Mac Creates and Jon Mac Future are not asked for here: their Studio numbers come from the MacFrames Studio sync (ingest metrics).
export const YT_LOGIN_CHANNELS = ['jon-mac', 'jonmacai'];
// cursor: { ch, d, days } = channel index, next day to read, and the day count this run started with (90 on the backfill).
export async function collectYouTube(env, { fetchFn = globalThis.fetch, nowMs = Date.now(), days = DAILY_DAYS, cursor = null, fresh = true } = {}) {
  if (!(env.YT_CLIENT_ID && env.YT_CLIENT_SECRET && env.YT_TOKEN_KEY)) throw new Blocked('YouTube app secrets missing in the Worker');
  const slugs = YT_LOGIN_CHANNELS;
  const rows = (((await env.DB.prepare(`SELECT channel, channel_id, token FROM yt_api WHERE channel IN (${slugs.map(() => '?').join(', ')})`).bind(...slugs).all()).results) || [])
    .sort((a, b) => slugs.indexOf(a.channel) - slugs.indexOf(b.channel));
  const missing = slugs.filter((s) => !rows.some((r) => r.channel === s)).map((s) => YT_CHANNELS[s]);
  if (!rows.length) throw new Blocked(`needs Jon's Google Allow (${missing.join(', ')})`);
  const st = !fresh && cursor ? { ch: cursor.ch | 0, d: Math.max(1, cursor.d | 0), days: cursor.days | 0 || days } : { ch: 0, d: 1, days };
  const counts = { pieces: 0, links: 0, rows: 0 };
  const errors = [];
  const note = missing.length ? `needs Jon's Google Allow (${missing.join(', ')})` : null;
  const started = st.ch;
  for (; st.ch < rows.length; st.ch++, st.d = 1) {
    const row = rows[st.ch];
    try {
      const c = await ytChannel(env, fetchFn, row, st.days, st.d, nowMs);
      for (const k of Object.keys(counts)) counts[k] += c[k];
      if (c.next != null) return { counts, note, error: errors.join('; ') || null, cursor: { ...st, d: c.next }, done: false };
    } catch (err) {
      if (err instanceof OverBudget) throw err;
      errors.push(/connect this channel again/.test(err.message) ? `${YT_CHANNELS[row.channel]}: needs Jon's Google Allow again` : `${YT_CHANNELS[row.channel]}: ${err.message}`);
    }
  }
  if (started === 0 && errors.length === rows.length) throw new Blocked(errors.join('; '));
  return { counts, note, error: errors.join('; ') || null, cursor: st, done: true };
}

// ---- Zernio: Instagram (jonmacbiz) and TikTok (jonmacofficial), lifetime numbers per post -----------------------
export const ZERNIO_PLATFORMS = { instagram: 'ig', tiktok: 'tt', linkedin: 'li', twitter: 'x', x: 'x', threads: 'th', facebook: 'fb', youtube: 'yt' };
const FORMAT = { REELS: 'short', REEL: 'short', STORY: 'story', CAROUSEL_ALBUM: 'carousel', FEED: 'post', IMAGE: 'post' };
export const postFormat = (code, kind, media) => (code === 'tt' ? 'short' : FORMAT[String(kind || '').toUpperCase()] || (media === 'video' ? 'short' : media === 'carousel' ? 'carousel' : 'post'));
// TikTok's id is the video id in its link (Zernio can give a publish id instead).
export const nativeId = (code, id, url) => (code === 'tt' && /\/(?:video|photo)\/(\d{10,25})/.exec(url || '')?.[1]) || String(id || '').trim();

// The pieces these posts already are, by id or by link: Map "<platform> <external_id>" -> { id, external_id, format, bare }.
export async function samePosts(db, pieces) {
  const out = new Map();
  const bare = (u) => String(u || '').replace(/\/$/, '');
  for (const code of new Set(pieces.map((p) => p.platform))) {
    for (const part of chunks(pieces.filter((p) => p.platform === code), 30)) {
      const urls = part.filter((p) => p.url).flatMap((p) => [bare(p.url), `${bare(p.url)}/`]);
      const found = (await db.prepare(`SELECT id, external_id, url, format, tags FROM tr_pieces WHERE platform = ? AND (external_id IN (${marks(part.length)})${urls.length ? ` OR url IN (${marks(urls.length)})` : ''}) ORDER BY id`)
        .bind(code, ...part.map((p) => p.external_id), ...urls).all()).results || [];
      for (const p of part) {
        const r = found.find((x) => x.external_id === p.external_id) || (p.url && found.find((x) => x.url && bare(x.url) === bare(p.url)));
        if (r) out.set(`${code} ${p.external_id}`, { id: r.id, external_id: r.external_id, format: r.format, bare: !r.tags || r.tags === '{}' });
      }
    }
  }
  return out;
}
// A post Track already has under another id (same link) keeps that piece: never a second one.
async function ontoKnown(db, list) {
  const have = await samePosts(db, list.map((x) => x.piece));
  for (const x of list) x.piece.external_id = have.get(`${x.piece.platform} ${x.piece.external_id}`)?.external_id || x.piece.external_id;
  return list;
}

// One Zernio analytics post on one of its platforms. Posted to several: each platform has its own id, link and numbers.
export function zernioPiece(p, pl = (p.platforms || [])[0] || {}) {
  const many = (p.platforms || []).length > 1;
  const name = many ? pl.platform : p.platform || pl.platform;
  const platform = ZERNIO_PLATFORMS[String(name || '').toLowerCase()] || platformCode(name);
  const a = (many ? pl.analytics : p.analytics || pl.analytics) || {};
  const url = many ? pl.platformPostUrl : p.platformPostUrl || pl.platformPostUrl;
  const avgMs = num(a.igReelsAvgWatchTime);
  return {
    piece: {
      platform, external_id: nativeId(platform, pl.platformPostId || (many ? '' : p._id), url), account: pl.accountUsername || null,
      title: String(p.content || '').split('\n')[0].slice(0, 200) || null, url, thumbnail: p.thumbnailUrl,
      posted_at: p.publishedAt || null, format: postFormat(platform, p.mediaProductType, p.mediaType),
    },
    total: num(a.views), metrics: { impressions: num(a.impressions), clicks: num(a.websiteClicks ?? a.clicks), avd: avgMs ? avgMs / 1000 : null },
  };
}

// Pieces and today's lifetime rows for a list of { piece, total, metrics }; returns how many were stored.
async function storeLifetime(db, list, today, nowMs, counts, opts = {}) {
  const made = await ensurePieces(db, list.map((x) => x.piece), nowMs, opts);
  const rows = [];
  for (const x of list) {
    const p = made.get(`${platformCode(x.piece.platform)} ${String(x.piece.external_id).trim()}`);
    if (!p) continue;
    counts.pieces++; counts.links += p.made ? 1 : 0;
    rows.push({ id: p.id, total: x.total, extra: x.metrics });
  }
  if (rows.length) await lifetimeToday(db, rows, today, nowMs);
  counts.rows += rows.length;
}
const lifetimeCost = (n) => piecesCost(n) + n + 1 + Math.ceil(n / 90);
// Worst-case cost for storeLifetime(..., { skipUnchanged: true }) across `plats` platforms, including 2 daily rows on first read.
const zernioCost = (n, plats = 2) => 4 * n + 3 * Math.min(n, plats) + 2 * Math.ceil(n / 50) + 2 * Math.ceil(n / 90);
const fitting = (db, max, plats = 2) => { let n = Math.min(max, 50); while (n > 0 && zernioCost(n, plats) > left(db)) n--; return n; };

// The social accounts with no Zernio connection: their cards say "No posts tracked" and Insights gives this reason.
// No public counts without a sign-in exist for them (X, Threads, LinkedIn and Facebook post views are owner-only).
const SOCIAL = { facebook: 'Facebook', linkedin: 'LinkedIn', twitter: 'X', threads: 'Threads' };
export function zernioMissing(accounts) {
  const have = new Set(accounts.map((a) => String(a.platform || '').toLowerCase().replace(/^x$/, 'twitter')));
  const miss = Object.entries(SOCIAL).filter(([k]) => !have.has(k)).map(([, v]) => v);
  return miss.length ? `${miss.join(', ')} not connected in Zernio (needs Jon's connect there); no public view counts without a sign-in` : null;
}

// cursor: { page, off } = the analytics page and the post on it to carry on from.
export async function collectZernio(env, { fetchFn = globalThis.fetch, nowMs = Date.now(), cursor = null, fresh = true } = {}) {
  const key = String(env.ZERNIO_API_KEY || '').trim();
  if (!key) throw new Blocked('no Zernio key in the Worker');
  const get = async (path) => {
    const res = await fetchFn(`${ZERNIO}${path}`, { headers: { Authorization: `Bearer ${key}` } });
    if (res.status === 401) throw new Blocked('Zernio key refused (401)');
    if (res.status === 402) throw new Blocked('Zernio analytics add-on not active (402)');
    if (!res.ok) throw new Error(`Zernio ${path.split('?')[0]} answered ${res.status}`);
    return res.json();
  };
  const accounts = ((await get('/accounts')).accounts || []).filter((a) => a.isActive !== false);
  const from = dayOf(nowMs - BACKFILL_DAYS * 864e5); // lifetime numbers for every post of the last 90 days
  const counts = { pieces: 0, links: 0, rows: 0, platforms: [...new Set(accounts.map((a) => a.platform))].join(',') };
  const note = zernioMissing(accounts);
  const today = dayOf(nowMs);
  let page = !fresh && cursor ? Math.max(1, cursor.page | 0) : 1;
  let off = !fresh && cursor ? Math.max(0, cursor.off | 0) : 0;
  for (; page <= ZERNIO_PAGES; page++, off = 0) {
    const j = await get(`/analytics?${new URLSearchParams({ source: 'all', fromDate: from, toDate: today, limit: '100', page: String(page) })}`);
    const posts = (j.posts || []).flatMap((p) => ((p.platforms || []).length > 1 ? p.platforms.filter((pl) => pl.status !== 'failed').map((pl) => zernioPiece(p, pl)) : [zernioPiece(p)]))
      .filter((x) => x.piece.platform && x.piece.external_id && x.piece.platform !== 'yt'); // YouTube comes from Google itself
    if (Math.ceil(posts.length / 30) + 8 > left(env.DB)) return { counts, note, cursor: { page, off }, done: false };
    await ontoKnown(env.DB, posts);
    const plats = Math.max(1, new Set(posts.map((x) => x.piece.platform)).size);
    while (off < posts.length) {
      const n = fitting(env.DB, posts.length - off, plats);
      if (!n) return { counts, note, cursor: { page, off }, done: false };
      await storeLifetime(env.DB, posts.slice(off, off + n), today, nowMs, counts, { skipUnchanged: true });
      off += n;
    }
    if (!j.pagination || page >= (j.pagination.pages || 1)) break;
  }
  return { counts, note, cursor: null, done: true };
}

// ---- TikTok public embed (tools/social_public.py): newest videos' plays, a fallback when Zernio misses one -----
export function parseTikTokEmbed(html, user = TT_USER) {
  const m = /<script id="__FRONTITY_CONNECT_STATE__"[^>]*>([\s\S]*?)<\/script>/.exec(String(html));
  if (!m) return null;
  let data;
  try { data = JSON.parse(m[1]).source.data; } catch { return null; }
  const page = Object.entries(data || {}).find(([k]) => k.replace(/\/$/, '').endsWith(`@${user}`))?.[1];
  if (!page || page.isError || !page.userInfo) return null;
  return (page.videoList || []).filter((v) => /^\d{10,25}$/.test(String(v.id || ''))).map((v) => ({
    id: String(v.id), plays: num(v.playCount), desc: String(v.desc || '').split('\n')[0].slice(0, 200) || null,
    posted_at: iso(Number(BigInt(String(v.id)) >> 32n) * 1000),
  }));
}

export async function collectTikTokPublic(env, { fetchFn = globalThis.fetch, nowMs = Date.now() } = {}) {
  const res = await fetchFn(`https://www.tiktok.com/embed/@${TT_USER}`, { headers: { 'User-Agent': CHROME_UA, 'Accept-Language': 'en-US,en;q=0.9' } });
  if (!res.ok) throw new Blocked(`TikTok public page answered ${res.status}`);
  const vids = parseTikTokEmbed(await res.text());
  if (!vids) throw new Blocked('TikTok public page has no video data (blocked or layout changed)');
  const db = env.DB;
  const today = dayOf(nowMs);
  const counts = { pieces: 0, links: 0, rows: 0 };
  const list = vids.slice(0, 50).map((v) => ({ piece: { platform: 'tt', external_id: v.id, account: TT_USER, title: v.desc, url: `https://www.tiktok.com/@${TT_USER}/video/${v.id}`, posted_at: v.posted_at, format: 'short' }, total: v.plays, metrics: {} }));
  if (lifetimeCost(list.length) + 3 > left(db)) return { counts, done: false };
  await ontoKnown(db, list);
  const made = await ensurePieces(db, list.map((x) => x.piece), nowMs);
  const ids = [...made.values()].map((p) => p.id);
  const have = new Set(ids.length ? ((await db.prepare(`SELECT piece_id FROM tr_daily WHERE date = ? AND views_total IS NOT NULL AND piece_id IN (${marks(ids.length)})`).bind(today, ...ids).all()).results || []).map((r) => r.piece_id) : []);
  const rows = [];
  for (const x of list) {
    const p = made.get(`tt ${x.piece.external_id}`);
    if (!p) continue;
    counts.pieces++; counts.links += p.made ? 1 : 0;
    if (have.has(p.id)) continue; // Zernio already gave today's number
    rows.push({ id: p.id, total: x.total });
  }
  if (rows.length) await lifetimeToday(db, rows, today, nowMs);
  counts.rows = rows.length;
  return { counts, done: true };
}

// ---- YouTube public counts, no Google login: each channel's feed (newest 15 videos: views, likes) ----------------
// Watch time, CTR and per-day views still need Jon's Google Allow (collector youtube); a channel with that login is skipped here.
// Jon Mac Creates and Jon Mac Future (Doom or Boom) since t_084b33d2b8324c0c; their Track accounts are these slugs, not the
// persona slugs youtube.js keeps for the same channel ids (theo-creates, giovanni-moretti), so no Google login is used here.
export const YT_CHANNEL_IDS = { 'jon-mac': 'UC21BTzNwbWbQF4d22iq950w', jonmacai: 'UCVLKdNuEVq3dxNCU2EMxqOg',
  'jon-mac-creates': 'UCkFjK8d-7lfxqv3QUg8cI5Q', 'jon-mac-future': 'UC-IKqe1B22dw4ki-C_L_Aig' };
const unxml = (s) => (s == null ? null : String(s).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&'));
export function parseYtFeed(xml) {
  return [...String(xml).matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map(([, e]) => {
    const g = (re) => re.exec(e)?.[1] ?? null;
    return { id: g(/<yt:videoId>([\w-]{11})<\/yt:videoId>/), title: unxml(g(/<title>([\s\S]*?)<\/title>/))?.slice(0, 200) || null, posted_at: g(/<published>([^<]+)<\/published>/),
      views: num(g(/<media:statistics views="(\d+)"/)), likes: num(g(/<media:starRating count="(\d+)"/)), thumbnail: g(/<media:thumbnail url="([^"]+)"/),
      description: unxml(g(/<media:description>([\s\S]*?)<\/media:description>/)) || '' };
  }).filter((v) => v.id);
}
export const YT_PUBLIC_NOTE = 'public counts from the YouTube feed (newest 15 videos per channel); older videos come from the GPU1 import';
export async function collectYouTubePublic(env, { fetchFn = globalThis.fetch, nowMs = Date.now() } = {}) {
  const db = env.DB;
  const oauth = new Set(((await db.prepare('SELECT channel FROM yt_api').all()).results || []).map((r) => r.channel));
  const since = nowMs - BACKFILL_DAYS * 864e5;
  const today = dayOf(nowMs);
  const counts = { pieces: 0, links: 0, rows: 0 };
  const errors = [];
  for (const [slug, id] of Object.entries(YT_CHANNEL_IDS)) {
    if (oauth.has(slug)) continue;
    const res = await fetchFn(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, { headers: { 'User-Agent': CHROME_UA } });
    if (!res.ok) { errors.push(`${YT_CHANNELS[slug]}: feed answered ${res.status}`); continue; }
    const xml = await res.text();
    const shorts = new Set([...xml.matchAll(/youtube\.com\/shorts\/([\w-]{11})/g)].map((m) => m[1]));
    const got = parseYtFeed(xml).filter((v) => !(Date.parse(v.posted_at) < since));
    if (!got.length) continue;
    if (lifetimeCost(got.length) + 1 > left(db)) return { counts, note: YT_PUBLIC_NOTE, done: false };
    const have = new Map(((await db.prepare(`SELECT external_id, format FROM tr_pieces WHERE platform = 'yt' AND external_id IN (${marks(got.length)})`)
      .bind(...got.map((v) => v.id)).all()).results || []).map((r) => [r.external_id, r.format]));
    const list = got.map((v) => {
      const short = shorts.has(v.id);
      const knownFmt = have.get(v.id);
      const format = short ? 'short' : knownFmt ? null : 'long';
      return {
        piece: {
          platform: 'yt', external_id: v.id, account: slug, title: v.title,
          url: `https://www.youtube.com/watch?v=${v.id}`, thumbnail: v.thumbnail, posted_at: v.posted_at,
          format, tags: v.title ? ytAutoTags(v.title, short ? 'short' : knownFmt || 'long') : null,
        },
        total: v.views, metrics: { likes: v.likes },
      };
    });
    await storeLifetime(db, list, today, nowMs, counts);
  }
  if (errors.length === Object.keys(YT_CHANNEL_IDS).length) throw new Error(errors.join('; '));
  return { counts, note: YT_PUBLIC_NOTE, error: errors.join('; ') || null, done: true };
}

// ---- YouTube feed discovery: every hour, from the existing 10-minute cron tick (runTick) ----------------------
// Each new upload on either channel becomes a piece with its /go link, starting tags and real views the same hour,
// not at tomorrow's daily run. The health check: every feed video missing from Track (tr_collectors youtube_feed).
export const YT_FEED = 'youtube_feed';
export const FEED_EVERY_MS = 55 * 60e3; // the 10-minute tick runs it at most once an hour
const FEED_BUDGET = 100; // its own query cap; feed 100 + social 100 + daily 400 keeps a tick far under D1 1000
const FEED_TIMEOUT_MS = 8000;
const WORDS_KEEP = 32; // left at the word step: ~31 after its read, > 20 for canRun, then one tie (about 11 queries) fits
const HOOKS = [
  [/^how (to|i)\b/i, 'How-to'],
  [/\b(tested|tried|got access)\b/i, 'I tested it'],
  [/\?|^(what|which|why|is|can|should|does|do)\b/i, 'Question'],
  [/\b(insane|scary|yikes|dead|changed everything|hacking|shock)/i, 'Hot take / shock'],
];
const TOPICS = [
  [/antigravity|gemini|google ai/i, 'Gemini / Antigravity'],
  [/claude skills?\b/i, 'Claude skills'],
  [/video edit|edit\w* .*videos?|motion graphics|sound design/i, 'AI video editing'],
  [/\bugc\b|\bads?\b|tiktok shop|seedance|topview/i, 'AI UGC ads'],
  [/agent|openbot|ai employee/i, 'AI agents'],
  [/\bgpt|claude|opus|mythos|grok|llm|model/i, 'AI model test'],
  [/\b(bitcoin|btc|crypto(?:currenc(?:y|ies))?|ethereum|solana|blockchain|web3|defi|satoshi|xrp|dogecoin|(?:stable|alt|meme)coins?)\b/i, 'Crypto'],
];
export const TOPIC_LABELS = [...TOPICS.map(([, t]) => t), 'AI tools']; // every topic ytAutoTags can give
// Starting tags from the title, in the same words as the hand-set ones; only for a piece with no tags yet.
export function ytAutoTags(title, format = 'long') {
  const t = String(title || '');
  const pick = (rules, none) => (rules.find(([re]) => re.test(t)) || [null, none])[1];
  return { topic: pick(TOPICS, 'AI tools'), hook: pick(HOOKS, 'Statement / demo'), format, length: format === 'short' ? 'Short-form' : 'Long-form', cta: 'Skool link in description' };
}

// The same for a post on any other platform; its call to action is the one its words give.
export function autoTags(text, format = 'post') {
  const t = String(text || '');
  const cta = /skool\.com/i.test(t) ? 'Skool link in post' : /link in (my )?bio/i.test(t) ? 'Link in bio' : /\b[Cc]omment( the word)? (["\u201c\u2018]|[A-Z]{3,}\b)/.test(t) ? 'Comment a word' : 'None';
  return { ...ytAutoTags(t.split('\n')[0], format), length: format === 'short' ? 'Short-form' : format === 'story' ? 'Story' : 'Post', cta };
}

// Feed video ids with no piece in Track yet.
export async function ytFeedMissing(db, ids) {
  const want = [...new Set(ids)];
  const have = new Set();
  for (const part of chunks(want, 50)) {
    for (const r of (await db.prepare(`SELECT external_id FROM tr_pieces WHERE platform = 'yt' AND external_id IN (${marks(part.length)})`).bind(...part).all()).results || []) have.add(r.external_id);
  }
  return want.filter((id) => !have.has(id));
}

export async function discoverYouTube(env, { fetchFn = globalThis.fetch, nowMs = Date.now(), force = false, feedBudget = FEED_BUDGET } = {}) {
  if (!env?.DB) return null;
  const last = await env.DB.prepare('SELECT last_run_at FROM tr_collectors WHERE name = ?').bind(YT_FEED).first();
  if (!force && last?.last_run_at && nowMs - Date.parse(last.last_run_at) < FEED_EVERY_MS) return null;
  try {
    return await feedRun(meter(env.DB, feedBudget), fetchFn, nowMs);
  } catch (err) {
    // Still stamp the hour, so a failing run is shown and is not retried every 10 minutes.
    await setCollector(env.DB, YT_FEED, { status: 'blocked', reason: `failed: ${String(err?.message || err).slice(0, 200)}`, error: String(err?.message || err).slice(0, 300) }, nowMs);
    throw err;
  }
}

async function feedRun(db, fetchFn, nowMs) {
  const oauth = new Set(((await db.prepare('SELECT channel FROM yt_api').all()).results || []).map((r) => r.channel));
  const videos = [], errors = [];
  for (const [slug, id] of Object.entries(YT_CHANNEL_IDS)) {
    try {
      const res = await fetchFn(`https://www.youtube.com/feeds/videos.xml?channel_id=${id}`, { headers: { 'User-Agent': CHROME_UA }, signal: AbortSignal.timeout(FEED_TIMEOUT_MS) });
      if (!res.ok) { errors.push(`${YT_CHANNELS[slug]}: feed answered ${res.status}`); continue; }
      const xml = await res.text();
      const shorts = new Set([...xml.matchAll(/youtube\.com\/shorts\/([\w-]{11})/g)].map((m) => m[1]));
      const got = parseYtFeed(xml);
      if (!got.length) { errors.push(`${YT_CHANNELS[slug]}: feed had no videos`); continue; } // a consent page or a new layout, not an empty channel
      for (const v of got) videos.push({ ...v, account: slug, short: shorts.has(v.id) });
    } catch (err) { errors.push(`${YT_CHANNELS[slug]}: ${String(err?.message || err).slice(0, 120)}`); }
  }
  const ids = videos.map((v) => v.id);
  // Missing videos first, then known pieces with no tags yet (a piece the upload import made is bare and was just updated,
  // so it would wait at the back; t_f0f941d1f5f348f7), then the known ones updated longest ago: each run does what fits and
  // the next hour goes on from there. At most 60 ids (4 feeds of 15).
  const knownRows = (await db.prepare(`SELECT external_id, format FROM tr_pieces WHERE platform = 'yt' AND external_id IN (${marks(ids.length)}) ORDER BY (tags IS NULL OR tags = '{}') DESC, updated_at, id`).bind(...ids).all()).results || [];
  const known = knownRows.map((r) => r.external_id);
  const knownFmt = new Map(knownRows.map((r) => [r.external_id, r.format]));
  const fresh = ids.filter((id) => !known.includes(id));
  videos.sort((a, b) => known.indexOf(a.id) - known.indexOf(b.id));
  // The word step at the end runs only above 20 queries left, and the video loop spends the budget down to ~10 once the
  // feeds hold more videos than one run reads (39 on 2026-12-13): so a URL-less word named in the feed never got tied
  // live. When the feed names one it can tie (one video names it, alone among open words, as tieWordsFromFeed asks), the
  // loop leaves WORDS_KEEP for it; a word that can never be tied keeps nothing back (one query to know; t_f0f941d1f5f348f7).
  const descs = errors.length ? [] : videos.filter((v) => !v.short).map((v) => descriptionWords(v.description));
  const namedWords = [...new Set(descs.flat())].slice(0, 90);
  const open = new Set(namedWords.length ? ((await db.prepare(`SELECT word FROM skool_words WHERE (youtube_url IS NULL OR youtube_url = '') AND word IN (${marks(namedWords.length)})`)
    .bind(...namedWords).all().catch(() => null))?.results || []).map((r) => r.word) : []);
  const mine = descs.map((ws) => ws.filter((w) => open.has(w)));
  const keep = [...open].some((w) => mine.filter((m) => m.includes(w)).length === 1 && !mine.some((m) => m.length > 1 && m.includes(w))) ? WORDS_KEEP : 0;
  const counts = { pieces: 0, links: 0, rows: 0, tagged: 0 };
  const now = iso(nowMs);
  for (let i = 0, n; i < videos.length; i += n) {
    n = Math.min(videos.length - i, 50);
    while (n > 0 && lifetimeCost(n) + n + 3 + keep > left(db)) n--;
    if (!n) break; // the rest waits for the next hour
    const part = videos.slice(i, i + n);
    // Format: short when the feed links /shorts/; a new or format-less piece is otherwise long; a known format stays.
    const piece = (v) => ({ platform: 'yt', external_id: v.id, account: v.account, title: v.title, url: `https://www.youtube.com/watch?v=${v.id}`, thumbnail: v.thumbnail, posted_at: v.posted_at,
      format: v.short ? 'short' : knownFmt.get(v.id) ? null : 'long' });
    // A channel with Jon's Google login gets its views from the youtube collector: here only its piece, link and tags.
    const counted = part.filter((v) => !oauth.has(v.account));
    if (counted.length) await storeLifetime(db, counted.map((v) => ({ piece: piece(v), total: v.views, metrics: { likes: v.likes } })), dayOf(nowMs), nowMs, counts);
    const rest = part.filter((v) => oauth.has(v.account));
    if (rest.length) {
      const made = await ensurePieces(db, rest.map(piece), nowMs);
      counts.pieces += made.size; counts.links += [...made.values()].filter((m) => m.made).length;
    }
    const bare = new Map(((await db.prepare(`SELECT external_id, format FROM tr_pieces WHERE platform = 'yt' AND (tags IS NULL OR tags = '{}') AND external_id IN (${marks(part.length)})`)
      .bind(...part.map((v) => v.id)).all()).results || []).map((r) => [r.external_id, r.format]));
    const tagged = await db.batch(part.filter((v) => bare.has(v.id)).map((v) => db.prepare("UPDATE tr_pieces SET tags = ?, updated_at = ? WHERE platform = 'yt' AND external_id = ? AND (tags IS NULL OR tags = '{}')")
      .bind(JSON.stringify(ytAutoTags(v.title, v.short ? 'short' : bare.get(v.id) || 'long')), now, v.id)));
    counts.tagged += (tagged || []).reduce((n, r) => n + (r?.meta?.changes || 0), 0);
  }
  const missing = await ytFeedMissing(db, ids);
  const added = fresh.filter((id) => !missing.includes(id));
  const reason = missing.length ? `${missing.length} feed video(s) missing from Track: ${missing.slice(0, 10).join(', ')}`
    : errors.length ? `feed not read: ${errors.join('; ')}` : `every feed video is in Track (${ids.length} checked)`;
  await setCollector(db, YT_FEED, { status: missing.length || errors.length ? 'blocked' : 'live', reason, error: errors.join('; ') || null, ok: !missing.length && !errors.length,
    items: ids.length, cursor: { checked: ids.length, missing, added, checked_at: now } }, nowMs);
  // Link words named in a video's description, registered with no URL: tie them to that video (t_f0f941d1f5f348f7).
  // Only when every channel's feed was read (a missing feed could hide a second video naming the same word).
  let words = null;
  if (!errors.length && left(db) > 20) {
    try {
      words = await tieWordsFromFeed(db, videos, nowMs, { canRun: () => left(db) > 20 }); // one tie costs about 11 queries
      if (words.attached.length) console.log('feed words tied to videos', words.attached.join(' '));
    } catch (err) { console.error('feed words', err?.message || err); }
  }
  return { counts, checked: ids.length, added, missing, error: errors.join('; ') || null, words };
}

// One tick of the existing cron: new posts on every platform, then the daily collectors. A feed failure never stops them.
export async function runTick(env, opts = {}) {
  let feed = null;
  try { feed = await discoverYouTube(env, opts); } catch (err) { console.error('youtube feed', err?.message || err); }
  let social = null;
  try { social = await discoverSocial(env, opts); } catch (err) { console.error('social feed', err?.message || err); }
  let skool = null;
  try { skool = await quickSkool(env, opts); } catch (err) { console.error('skool quick', err?.message || err); }
  let reconcile = null;
  try { reconcile = await reconcileSkool(env, opts); } catch (err) { console.error('skool reconcile', err?.message || err); }
  const daily = await runDaily(env, opts);
  // A word whose video URL came before the collector saw the video: tie it now (src/skoolwords.js, t_9b49ff6678c14243).
  try { const w = await repointWords(env.DB, opts.nowMs); if (w.attached.length) console.log('words tied to videos', w.attached.join(' ')); } catch (err) { console.error('word repoint', err?.message || err); }
  return daily || feed || social || skool || reconcile ? { ...(daily || {}), complete: daily ? daily.complete : null, feed, social, skool, reconcile } : null;
}

// ---- import: public lifetime counts pushed from GPU1 (tools/yt_public_pull.py, yt-dlp), YouTube only ----------
// Body { pieces: [{ external_id, account, title, url, thumbnail, posted_at, format, views, likes, comments }] }, at most 100.
// Insert or update only: pieces, their links and today's lifetime row (first read: the lifetime on the posted day).
// Under jonmac.ai/dash/* so the zone routes it to this Worker (a bare /__internal path never reaches it: 404).
export const TRACK_INGEST_PATH = '/dash/__internal/track-ingest';
// Also { metrics: [{ video_id, date?, views?, impressions?, ctr?, avd?, avp?, duration_sec? }], date?, dry_run? } from the
// MacFrames Studio sync (t_084b33d2b8324c0c; contract: OpenBot/Shared/track-redesign/track-ingest-contract.md). pieces may
// then be left out. Any bad value rejects the whole body (400, nothing written); dry_run: true validates and answers what
// would be written, writing nothing.
export async function ingestPublic(env, body, { nowMs = Date.now() } = {}) {
  const hasMetrics = body?.metrics !== undefined;
  const raw = Array.isArray(body?.pieces) ? body.pieces : hasMetrics && body?.pieces === undefined ? [] : null;
  if (!raw || raw.length > 100) throw new RangeError('pieces must be a list of at most 100');
  if (body.dry_run !== undefined && typeof body.dry_run !== 'boolean') throw new RangeError('dry_run must be true or false');
  const dry = body.dry_run === true;
  const studio = hasMetrics ? studioRows(body.metrics, body.date, nowMs) : null;
  const intOrNull = (x) => (x == null ? null : Number.isInteger(x) && x >= 0 ? x : NaN);
  const list = [];
  for (const p of raw) {
    const id = String(p?.external_id || '');
    const m = { views: intOrNull(p?.views), likes: intOrNull(p?.likes), comments: intOrNull(p?.comments) };
    if (!/^[\w-]{11}$/.test(id) || !YT_CHANNELS[p.account] || Object.values(m).some(Number.isNaN) || m.views == null) throw new RangeError(`bad piece ${id.slice(0, 20)}`);
    const posted = p.posted_at && Number.isFinite(Date.parse(p.posted_at)) ? new Date(Date.parse(p.posted_at)).toISOString() : null;
    list.push({ piece: { platform: 'yt', external_id: id, account: p.account, title: p.title ? String(p.title).slice(0, 200) : null, url: `https://www.youtube.com/watch?v=${id}`,
      thumbnail: p.thumbnail || null, posted_at: posted, format: ['short', 'long'].includes(p.format) ? p.format : null }, total: m.views, metrics: { likes: m.likes, comments: m.comments } });
  }
  if (dry) return { dry_run: true, pieces: list.length, ...(studio ? { metrics: await studioWrite(env.DB, studio, nowMs, true, new Set(list.map((x) => x.piece.external_id))) } : {}) };
  const db = meter(env.DB, QUERY_BUDGET);
  const counts = { pieces: 0, links: 0, rows: 0 };
  for (const part of chunks(list, 50)) await storeLifetime(db, part, dayOf(nowMs), nowMs, counts);
  // posted_at written here, outside the cron: the stored scanner flags of the pieces just updated follow it.
  if (list.length) await syncScannerFlags(env.DB, { piecesSince: iso(nowMs) }).catch((err) => console.error('scanner sync', err?.message || err));
  if (studio) counts.metrics = await studioWrite(meter(env.DB, STUDIO_BUDGET), studio, nowMs, false); // after the pieces: a piece sent in the same body is found
  // Tags (t_6753680821b64fa7): a piece sent here with no tags yet gets the title tags the hourly feed gives (ytAutoTags), so an
  // older video the feed never lists (a back-catalog piece made by a word link, src/shortlinks.js) is not left untagged.
  if (list.length) {
    const ids = list.map((x) => x.piece.external_id);
    const untagged = new Map(((await env.DB.prepare(`SELECT external_id, format, title FROM tr_pieces WHERE platform = 'yt' AND (tags IS NULL OR tags = '{}') AND external_id IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(ids)).all()).results || []).map((r) => [r.external_id, r]));
    const sent = new Map(list.map((x) => [x.piece.external_id, x.piece]));
    if (untagged.size) await env.DB.batch([...untagged.values()].map((r) => env.DB.prepare("UPDATE tr_pieces SET tags = ?, updated_at = ? WHERE platform = 'yt' AND external_id = ? AND (tags IS NULL OR tags = '{}')")
      .bind(JSON.stringify(ytAutoTags(r.title || sent.get(r.external_id)?.title, r.format || sent.get(r.external_id)?.format || 'long')), iso(nowMs), r.external_id)));
  }
  // YouTube pieces with no posted date (a word link made the piece from its video URL, src/shortlinks.js ensureTracked): the
  // GPU1 import (tools/yt_public_pull.py) reads these by id from the YouTube Data API, whatever their age, and sends them back.
  const bare = ((await env.DB.prepare(`SELECT external_id FROM tr_pieces WHERE platform = 'yt' AND posted_at IS NULL AND external_id NOT LIKE '${PLACEHOLDER_SQL}%' ORDER BY id DESC LIMIT ?`)
    .bind(BARE_MAX).all()).results || []).map((r) => r.external_id).filter((id) => /^[\w-]{11}$/.test(id));
  if (bare.length) counts.bare = bare;
  return counts;
}
// At most this many undated YouTube video ids in one import answer (counts.bare), newest first (an id the API can never
// fill, private or removed, never crowds out a new one); one videos.list page is 50.
export const BARE_MAX = 500;
const PLACEHOLDER_SQL = 'link:'; // src/shortlinks.js PLACEHOLDER (not imported: shortlinks.js imports trackv2.js, keep this module free of it)

// ---- Studio metrics (t_084b33d2b8324c0c): per YouTube video, its "since published" numbers as of a Vancouver day --------
// ctr and avp are percent 0-100 (4.7 = 4.7%), avd and duration_sec seconds. Stored in tr_daily.studio_* (piece_id, date) and
// tr_pieces.duration_sec (migration 0061). Upsert: the same body twice leaves the same rows. A video_id with no Track piece is
// skipped and listed; a piece is never made from metrics.
export const STUDIO_MAX = 100;
const STUDIO_BUDGET = 300; // 100 rows + 100 durations + lookups, its own cap next to the pieces' 400 (D1: 1000 a request)
const STUDIO_CHECKS = {
  views: [(v) => Number.isInteger(v) && v >= 0, 'a whole number, 0 or more'],
  impressions: [(v) => Number.isInteger(v) && v >= 0, 'a whole number, 0 or more'],
  ctr: [(v) => v >= 0 && v <= 100, 'a percent from 0 to 100'],
  avd: [(v) => v >= 0 && v <= 86400, 'seconds from 0 to 86400'],
  avp: [(v) => v >= 0 && v <= 100, 'a percent from 0 to 100'],
  duration_sec: [(v) => Number.isInteger(v) && v > 0 && v <= 86400, 'whole seconds from 1 to 86400'],
};
const STUDIO_COLS = ['views', 'impressions', 'ctr', 'avd', 'avp'];
const realYmd = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
export function studioRows(raw, fallbackDate, nowMs = Date.now()) {
  if (!Array.isArray(raw) || !raw.length || raw.length > STUDIO_MAX) throw new RangeError(`metrics must be a list of 1 to ${STUDIO_MAX}`);
  const today = dayOf(nowMs);
  const seen = new Set();
  return raw.map((r, i) => {
    const at = `metrics[${i}]`;
    if (!r || typeof r !== 'object' || Array.isArray(r)) throw new RangeError(`${at} must be an object`);
    const id = typeof r.video_id === 'string' ? r.video_id : '';
    if (!/^[\w-]{11}$/.test(id)) throw new RangeError(`${at}.video_id must be an 11-character YouTube video id`);
    const date = r.date ?? fallbackDate;
    if (!realYmd(date) || date > today) throw new RangeError(`${at}.date must be YYYY-MM-DD, not after today in America/Vancouver`);
    if (seen.has(`${id} ${date}`)) throw new RangeError(`${at}: ${id} on ${date} is in the list twice`);
    seen.add(`${id} ${date}`);
    const out = { video_id: id, date };
    let any = false;
    for (const [k, [ok, rule]] of Object.entries(STUDIO_CHECKS)) {
      const v = r[k];
      out[k] = null;
      if (v == null) continue;
      if (typeof v !== 'number' || !Number.isFinite(v) || !ok(v)) throw new RangeError(`${at}.${k} must be ${rule}`);
      out[k] = v; any = true;
    }
    if (!any) throw new RangeError(`${at} has no metric (views, impressions, ctr, avd, avp or duration_sec)`);
    return out;
  });
}
// dry: pieces in the same body count as known (piece_id null: made by the real run before its metrics are written).
async function studioWrite(db, rows, nowMs, dry, pending = new Set()) {
  const ids = [...new Set(rows.map((r) => r.video_id))];
  const pieceOf = new Map();
  for (const part of chunks(ids, 50)) {
    for (const p of (await db.prepare(`SELECT id, external_id FROM tr_pieces WHERE platform = 'yt' AND external_id IN (${marks(part.length)})`).bind(...part).all()).results || []) pieceOf.set(p.external_id, p.id);
  }
  if (dry) {
    const ok = (id) => pieceOf.has(id) || pending.has(id);
    return { written: 0, would_write: rows.filter((r) => ok(r.video_id)).map((r) => ({ ...r, piece_id: pieceOf.get(r.video_id) ?? null })), skipped: ids.filter((id) => !ok(id)) };
  }
  const skipped = ids.filter((id) => !pieceOf.has(id));
  const known = rows.filter((r) => pieceOf.has(r.video_id)).map((r) => ({ ...r, piece_id: pieceOf.get(r.video_id) }));
  const now = iso(nowMs);
  const stmts = [];
  for (const r of known) {
    if (STUDIO_COLS.some((k) => r[k] != null)) {
      stmts.push(db.prepare(`INSERT INTO tr_daily (piece_id, date, studio_views, studio_impressions, studio_ctr, studio_avd, studio_avp, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT (piece_id, date) DO UPDATE SET studio_views = COALESCE(excluded.studio_views, studio_views), studio_impressions = COALESCE(excluded.studio_impressions, studio_impressions),
          studio_ctr = COALESCE(excluded.studio_ctr, studio_ctr), studio_avd = COALESCE(excluded.studio_avd, studio_avd), studio_avp = COALESCE(excluded.studio_avp, studio_avp), updated_at = excluded.updated_at`)
        .bind(r.piece_id, r.date, r.views, r.impressions, r.ctr, r.avd, r.avp, now));
    }
    if (r.duration_sec != null) stmts.push(db.prepare('UPDATE tr_pieces SET duration_sec = ? WHERE id = ?').bind(r.duration_sec, r.piece_id));
  }
  for (const part of chunks(stmts, 50)) await db.batch(part);
  return { written: known.length, skipped };
}

// ---- Commas (Viral View org, Clone funnel only) ----------------------------------------------------------------
// Jon (11-30, via Sydney): Track upsells = the Viral View Commas org's Clone funnel sales. Filtered by product id, never the
// whole org (Viral View subscriptions and Elevate sales are not upsells). Read only: GET transactions, nothing else.
const COMMAS = 'https://www.fanbasis.com/public-api';
const COMMAS_PAGES = 50;
export const CLONE_PRODUCTS = Object.freeze({
  nmGzE: 'The Clone Method - Live Training', '1pV9P': 'The Clone Method', '4vW9n': 'The Clone Method (3-Pay)',
  XXYMA: 'TikTok Shop Audit', O9gZr: 'The Vault - 5 Labs', jJYvv: 'The Vault - 5 Labs (Payment Plan)',
  wg0E8: 'Viral View - Pro (No Trial)', gq2yZ: 'Viral View Pro - $1 for 7 days',
});
// One Commas transaction as a tr_sales upsell row, or null when it is not a Clone funnel product.
// amount = paid minus refunds (dollars); a later refund lowers the stored amount on the next run.
export function commasSale(t) {
  const pid = String(t?.product?.id || t?.service?.id || '');
  if (!CLONE_PRODUCTS[pid] || t?.id == null) return null;
  const at = Date.parse(t.transaction_date);
  const paid = num(t.amount);
  if (!Number.isFinite(at) || paid == null) return null;
  const refunded = (Array.isArray(t.refunds) ? t.refunds : []).reduce((n, r) => n + (num(r?.amount) || 0), 0);
  return { id: `commas:${t.id}`, source: 'commas', kind: 'upsell', amount: Math.max(0, Math.round((paid - refunded) * 100) / 100), currency: 'USD',
    email: t.fan?.email || null, at: iso(at) };
}
export async function collectCommas(env, { fetchFn = globalThis.fetch, nowMs = Date.now() } = {}) {
  if (!env.COMMAS_API_KEY) throw new Blocked('no Commas key in the Worker');
  const db = env.DB;
  const byId = new Map();
  let page = 1;
  for (; page <= COMMAS_PAGES; page++) {
    const res = await fetchFn(`${COMMAS}/checkout-sessions/transactions?page=${page}&per_page=100`, { headers: { 'x-api-key': env.COMMAS_API_KEY, accept: 'application/json' } });
    if (res.status === 401 || res.status === 403) throw new Blocked('Commas refused the key');
    if (!res.ok) throw new Error(`Commas transactions HTTP ${res.status}`);
    const d = (await res.json())?.data || {};
    for (const t of d.transactions || []) { const s = commasSale(t); if (s) byId.set(s.id, s); } // the same order twice counts once
    if (!d.pagination?.has_more) break;
  }
  const have = new Map(((await db.prepare("SELECT id, amount FROM tr_sales WHERE source = 'commas'").all()).results || []).map((r) => [r.id, r.amount]));
  const counts = { orders: byId.size, added: 0, updated: 0 };
  const stmts = [];
  for (const s of byId.values()) {
    if (!have.has(s.id)) {
      if (s.amount > 0) { stmts.push(saleStmt(db, s, { piece_id: null, click_id: null }, nowMs)); counts.added++; } // a full refund never shows up
    } else if (Number(have.get(s.id)) !== s.amount) {
      stmts.push(db.prepare("UPDATE tr_sales SET amount = ? WHERE id = ? AND source = 'commas'").bind(s.amount, s.id)); counts.updated++;
    }
  }
  for (const part of chunks(stmts, 50)) await db.batch(part);
  return { counts, note: 'Viral View Commas org, Clone funnel products only', ...(page > COMMAS_PAGES ? { error: `stopped at ${COMMAS_PAGES} pages` } : {}) };
}

// Skool's Cashflow chart (t_4e68c68a24c444f7): affiliates, fees, refunds and disputes the members list lacks.
// One API read with the members-list token; Skool may first answer { token } while it builds the chart, then it is asked again.
export async function collectSkoolCashflow(env, { fetchFn = globalThis.fetch, nowMs = Date.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const token = String(env.SKOOL_AUTH_TOKEN || '').trim();
  if (!token) throw new Blocked('no Skool auth token in the Worker');
  let rows = null, job = '';
  for (let i = 0; i < 4 && !rows; i++) {
    if (i) await wait(1500);
    const res = await fetchFn(cashflowUrl(undefined, job), { headers: { 'User-Agent': CHROME_UA, Cookie: `auth_token=${token}` } });
    if (res.status === 401 || res.status === 403) throw new Blocked(`Skool sign-in token expired (cashflow answered ${res.status})`);
    if (!res.ok) throw new Error(`Skool cashflow answered ${res.status}`);
    const body = await res.json();
    rows = parseCashflow(body);
    job = body?.token || job;
    if (!rows && !body?.token) throw new Error('Skool cashflow answer has no chart (Skool changed it?)');
  }
  if (!rows) throw new Error('Skool cashflow still building after 4 tries');
  const db = env.DB;
  const cols = ['ym', ...CASHFLOW_FIELDS, 'updated_at'];
  await db.batch(rows.map((r) => db.prepare(`INSERT INTO tr_skool_cashflow (${cols.join(', ')}) VALUES (${marks(cols.length)})
    ON CONFLICT (ym) DO UPDATE SET ${cols.slice(1).map((c) => `${c} = excluded.${c}`).join(', ')}`).bind(r.ym, ...CASHFLOW_FIELDS.map((k) => r[k]), iso(nowMs))));
  return { counts: { months: rows.length } };
}

// ---- runner --------------------------------------------------------------------------------------------------
// No key exists for these yet: listed so the page shows them as blocked with the reason.
const KEYLESS = { meta: ['META_ACCESS_TOKEN', 'no Meta token (Facebook; Instagram comes through Zernio)'] };

// Daily views and cashflow run before the 40-page Skool roster sweep so member backfills never starve 07:00 AM views
// (page-1 Skool joins/cancels already run every 10 minutes in quickSkool).
export const COLLECTORS = {
  skool_cashflow: collectSkoolCashflow, youtube: collectYouTube, youtube_public: collectYouTubePublic, zernio: collectZernio, tiktok_public: collectTikTokPublic,
  commas: collectCommas, skool: collectSkool,
};

// tr_collectors.cursor: { day, done, fails, days, state }. An older bare Skool cursor { tab, page } is kept as its state.
const readCursor = (s) => {
  let c = null;
  try { c = JSON.parse(s || 'null'); } catch { /* bad JSON: start over */ }
  if (!c || typeof c !== 'object') return {};
  return 'day' in c ? c : { state: c };
};

// One tick: every collector not yet done today carries on from its cursor; one failing never stops the rest.
// days = 90 for the backfill. Returns { out, complete }: complete = every collector finished (or was blocked) today.
export async function runCollectors(env, { fetchFn = globalThis.fetch, nowMs = Date.now(), days = DAILY_DAYS, budget = QUERY_BUDGET } = {}) {
  const db = meter(env.DB, budget);
  const menv = { ...env, DB: db };
  const today = dayOf(nowMs);
  const out = {};
  let complete = true;
  const saved = Object.fromEntries(((await db.prepare('SELECT name, cursor FROM tr_collectors').all()).results || []).map((r) => [r.name, readCursor(r.cursor)]));
  for (const [name, fn] of Object.entries(COLLECTORS)) {
    const c = saved[name] || {};
    const fresh = c.day !== today;
    if (!fresh && c.done) { out[name] = { status: 'done' }; continue; }
    if (left(db) < 5) { complete = false; out[name] = { status: 'waiting' }; continue; }
    const runDays = fresh ? days : c.days || days;
    // since = this day's first tick for the collector (a cursor from before 'since' existed counts from now).
    const since = !fresh && Number.isFinite(Date.parse(c.since)) ? c.since : iso(nowMs);
    const base = { day: today, days: runDays, fails: fresh ? 0 : c.fails | 0, since };
    // Still not finished STALE_MS after it started: recorded as failed and given up until tomorrow (cursor kept),
    // so the day's run can finish and the next run starts clean instead of showing "in progress" for ever.
    if (!fresh && nowMs - Date.parse(since) > STALE_MS) {
      const reason = `failed: not finished ${Math.round(STALE_MS / 3600e3)} h after it started (${since})`;
      try {
        await setCollector(db, name, { status: 'blocked', reason, error: reason, cursor: { ...base, done: true, stale: true, state: c.state ?? null } }, nowMs);
      } catch (e) { if (!(e instanceof OverBudget)) throw e; complete = false; break; }
      out[name] = { status: 'blocked', reason };
      continue;
    }
    try {
      const r = await fn(menv, { fetchFn, nowMs, days: runDays, cursor: c.state ?? null, fresh });
      const done = r.done !== false;
      if (!done) complete = false;
      await setCollector(db, name, { status: 'live', reason: r.note || null, error: r.error || null, ok: !r.error && done, items: r.counts?.pieces ?? r.counts?.members ?? null,
        cursor: { ...base, done, state: r.cursor ?? null } }, nowMs);
      out[name] = { status: 'live', ...(done ? {} : { more: true }), ...r.counts, ...(r.error ? { error: r.error } : {}) };
    } catch (err) {
      if (err instanceof OverBudget) { complete = false; out[name] = { status: 'waiting' }; break; } // cursor unchanged: this slice runs again next tick
      const blocked = err instanceof Blocked;
      const fails = base.fails + (blocked ? 0 : 1);
      const done = blocked || fails >= MAX_FAILS; // blocked waits on a key or Jon; a failure is retried next tick
      if (!done) complete = false;
      const reason = blocked ? err.message : `failed: ${String(err.message).slice(0, 200)}`;
      try {
        await setCollector(db, name, { status: 'blocked', reason, error: String(err.message).slice(0, 300), cursor: { ...base, fails, done, state: c.state ?? null } }, nowMs);
      } catch (e) { if (!(e instanceof OverBudget)) throw e; complete = false; break; }
      out[name] = { status: 'blocked', reason };
    }
  }
  for (const [name, [secret, reason]] of Object.entries(KEYLESS)) {
    if (left(db) + RESERVE < 3) break;
    const why = env[secret] ? `${secret} is set but this collector is not built yet` : reason;
    await setCollector(db, name, { status: 'blocked', reason: why }, nowMs);
    out[name] = { status: 'blocked', reason: why };
  }
  return { out, complete, used: db.used };
}

// One 10-minute tick, after 07:00 Kelowna: the day row is the lease (one tick at a time, LEASE_MS), and it is marked
// finished only when every collector finished. Until one day has finished, each day is the 90-day backfill.
export async function runDaily(env, { fetchFn = globalThis.fetch, nowMs = Date.now(), budget = QUERY_BUDGET } = {}) {
  if (!env?.DB) return null;
  const { day, time } = pacific(iso(nowMs));
  if (time < '07:00') return null;
  let row;
  try {
    row = await env.DB.prepare('SELECT finished_at FROM tr_collect_runs WHERE day = ?').bind(day).first();
  } catch (err) {
    console.error('track collectors', err.message); // migration 0042 not applied
    return null;
  }
  const mine = iso(nowMs); // own claim time: the release only frees the lease while it is still ours
  if (row?.finished_at) {
    // A collector added (deployed) after today's run finished has no run today: reopen the day once so it runs now, not tomorrow.
    const saved = Object.fromEntries(((await env.DB.prepare('SELECT name, cursor FROM tr_collectors').all()).results || []).map((r) => [r.name, readCursor(r.cursor)]));
    if (Object.keys(COLLECTORS).every((n) => saved[n]?.day === day && saved[n]?.done)) return null;
    const reopen = await env.DB.prepare('UPDATE tr_collect_runs SET finished_at = NULL, started_at = ? WHERE day = ? AND finished_at IS NOT NULL').bind(mine, day).run();
    if (!reopen.meta?.changes) return null;
  }
  const claim = row?.finished_at
    ? { meta: { changes: 1 } } // reopened above: the lease is ours
    : row
    ? await env.DB.prepare('UPDATE tr_collect_runs SET started_at = ? WHERE day = ? AND finished_at IS NULL AND started_at <= ?').bind(mine, day, iso(nowMs - LEASE_MS)).run()
    : await env.DB.prepare('INSERT OR IGNORE INTO tr_collect_runs (day, started_at) VALUES (?, ?)').bind(day, mine).run();
  if (!claim.meta?.changes) return null;
  const first = !(await env.DB.prepare('SELECT 1 AS y FROM tr_collect_runs WHERE finished_at IS NOT NULL LIMIT 1').first());
  let r;
  try {
    r = await runCollectors(env, { fetchFn, nowMs, days: first ? BACKFILL_DAYS : DAILY_DAYS, budget });
  } finally {
    // Not finished: free the lease (only if still ours) so the next tick carries on at once.
    const summary = JSON.stringify(r?.out || { error: 'tick failed' }).slice(0, 4000);
    await (r?.complete
      ? env.DB.prepare('UPDATE tr_collect_runs SET finished_at = ?, summary = ? WHERE day = ?').bind(iso(Date.now()), summary, day)
      : env.DB.prepare('UPDATE tr_collect_runs SET started_at = ?, summary = ? WHERE day = ? AND started_at = ?').bind(iso(nowMs - LEASE_MS), summary, day, mine)).run();
  }
  return { ...r.out, complete: r.complete };
}

// Dry-run backfill (scripts/trackv2-backfill.mjs): ticks until every collector finished its 90 days.
export async function backfill(env, opts = {}) {
  let r;
  for (let i = 0; i < 200; i++) {
    r = await runCollectors(env, { ...opts, days: BACKFILL_DAYS });
    if (r.complete) break;
  }
  return r.out;
}

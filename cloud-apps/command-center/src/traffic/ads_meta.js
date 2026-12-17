// ING-ADS-META (TDD section 14): Meta Marketing API ad insights per ad per day into tt_ad_spend (level 'ad') and
// the campaign / ad set / ad names into tt_ad_entities. Read-only: this module only ever sends GET to Meta (TST-12).
// Upserts on the tt_ad_spend primary key, so re-pulling a range replaces rows, never doubles them (TST-F27).
// Money stays in the account's own currency (account_currency), never converted (TST-17); days are the ad
// account's own days (timezone_name), stored with account_tz (TDD section 12 rule 7).
// Off by default: the cron path runs only when tt_settings job_ing_ads_meta = '1' (JC-06); the token is the Worker
// secret META_ADS_TOKEN (JC-04), read by binding name only and never written anywhere.
// Docs (checked 2026-12-17): Graph / Marketing API v27.0 (changelog), GET /act_<id>/insights, rate-limit headers.

import { botOf } from '../bots.js';

export const JOB_NAME = 'ING-ADS-META';
export const COLLECTOR = 'tt_ing_ads_meta'; // tr_collectors row (migration 0042)
export const GRAPH_VERSION = 'v27.0';
export const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;
export const FLAG_KEY = 'job_ing_ads_meta';
const WS = 'jonmac';
const TZ = 'America/Vancouver';
const FIELDS = 'account_id,account_currency,campaign_id,campaign_name,adset_id,adset_name,ad_id,ad_name,date_start,date_stop,spend,impressions,clicks';
const CHUNK_DAYS = 7; // Meta restates the last days; small windows keep each sync report small
const MAX_CHUNKS = 13; // ~90 days a run; a longer gap carries on next run from the cursor
const MAX_PAGES = 50;
const THROTTLE_PCT = 75; // TDD 17: pause the account once any usage value passes 75%
const RESTATE_DAYS = 7; // daily re-pull of the last 7 account days
const TODAY_EVERY_MS = 15 * 60000; // "*/15 for today"
const RESTATE_AFTER = '08:05'; // Vancouver; TDD "5 15 * * *" UTC
const THROTTLE_CODES = new Set([4, 17, 32, 613, 80000, 80003, 80004, 80014]);

export class MetaError extends Error {
  constructor(message, { throttle = false, regainMin = 0 } = {}) {
    super(message);
    this.throttle = throttle;
    this.regainMin = regainMin;
  }
}

// "5339.5" -> 533950; exact on the decimal string (no float drift), half-up on a third decimal.
export function spendCents(value) {
  const s = String(value ?? '').trim();
  const m = /^(\d+)(?:\.(\d*))?$/.exec(s);
  if (!m) return null;
  const frac = (m[2] || '').padEnd(3, '0');
  return Number(m[1]) * 100 + Number(frac.slice(0, 2)) + (Number(frac[2]) >= 5 ? 1 : 0);
}

const intOrNull = (v) => (v === undefined || v === null || v === '' || !/^\d+$/.test(String(v)) ? null : Number(v));

export function dayIn(tz, ms) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

function timeIn(tz, ms) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
}

export function addDays(day, n) {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

const minDay = (a, b) => (a < b ? a : b);
const isDay = (d) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);

// Split [since, until] into windows of CHUNK_DAYS.
export function chunks(since, until, size = CHUNK_DAYS) {
  const out = [];
  for (let s = since; s <= until; s = addDays(s, size)) out.push([s, minDay(addDays(s, size - 1), until)]);
  return out;
}

// Highest usage percent in Meta's rate-limit headers, and the longest wait (minutes) it names.
export function usageOf(headers) {
  let pct = 0;
  let regainMin = 0;
  const read = (name) => {
    try { return JSON.parse(headers.get(name) || 'null'); } catch { return null; }
  };
  for (const name of ['x-business-use-case-usage', 'x-business-use-case']) {
    const buc = read(name);
    if (!buc || typeof buc !== 'object') continue;
    for (const list of Object.values(buc)) {
      for (const u of Array.isArray(list) ? list : []) {
        pct = Math.max(pct, Number(u.call_count) || 0, Number(u.total_cputime) || 0, Number(u.total_time) || 0);
        regainMin = Math.max(regainMin, Number(u.estimated_time_to_regain_access) || 0);
      }
    }
  }
  for (const name of ['x-fb-ads-insights-throttle', 'x-ad-account-usage']) {
    const t = read(name);
    if (t && typeof t === 'object') pct = Math.max(pct, Number(t.app_id_util_pct) || 0, Number(t.acc_id_util_pct) || 0);
  }
  return { pct, regainMin };
}

async function graphGet(fetchImpl, token, path, params) {
  const url = new URL(`${GRAPH}/${path}`);
  for (const [k, v] of Object.entries(params || {})) url.searchParams.set(k, v);
  // Token only in the Authorization header: never in the URL, a log or an error text.
  const res = await fetchImpl(url.toString(), { method: 'GET', headers: { Authorization: `Bearer ${token}` }, redirect: 'manual' });
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  if (!res.ok || !body || body.error) {
    const err = body?.error || {};
    const code = Number(err.code) || 0;
    const msg = `Meta ${res.status}${code ? ` code ${code}` : ''}: ${String(err.message || 'request failed').slice(0, 160)}`;
    throw new MetaError(msg, { throttle: THROTTLE_CODES.has(code), regainMin: usageOf(res.headers).regainMin });
  }
  return { body, usage: usageOf(res.headers) };
}

// One insights row (documented response shape: numeric ids, spend, impressions, clicks are strings) -> our row.
export function parseInsightsRow(r, account) {
  const text = (k) => (typeof r?.[k] === 'string' ? r[k] : r?.[k] == null ? '' : String(r[k]));
  const ad = text('ad_id');
  const day = text('date_start');
  const cents = spendCents(r?.spend);
  if (!/^\d+$/.test(ad) || !isDay(day) || cents === null) return null;
  if (text('account_id') && text('account_id') !== account) return null;
  if (text('date_stop') && text('date_stop') !== day) return null; // time_increment=1: one day a row
  return {
    ad_id: ad, ad_name: text('ad_name'), adset_id: text('adset_id'), adset_name: text('adset_name'),
    campaign_id: text('campaign_id'), campaign_name: text('campaign_name'), date: day,
    spend_cents: cents, currency: text('account_currency').toUpperCase() || null,
    impressions: intOrNull(r?.impressions), clicks: intOrNull(r?.clicks),
  };
}

// GET /act_<id>/insights for one window, every page. Stops early (throttled=true) once usage passes 75%.
export async function fetchInsights(fetchImpl, token, account, since, until) {
  const rows = [];
  let after = '';
  for (let page = 0; page < MAX_PAGES; page++) {
    const params = { level: 'ad', time_increment: '1', limit: '500', fields: FIELDS, time_range: JSON.stringify({ since, until }) };
    if (after) params.after = after;
    const { body, usage } = await graphGet(fetchImpl, token, `act_${account}/insights`, params);
    for (const r of Array.isArray(body.data) ? body.data : []) {
      const row = parseInsightsRow(r, account);
      if (row) rows.push(row);
    }
    if (usage.pct > THROTTLE_PCT) return { rows, throttled: true, regainMin: usage.regainMin, complete: !body.paging?.next };
    after = body.paging?.next ? body.paging?.cursors?.after || '' : '';
    if (!after) return { rows, throttled: false, complete: true };
  }
  throw new MetaError(`Meta report for ${since}..${until} passes ${MAX_PAGES} pages`);
}

// Idempotent writes: tt_ad_spend per ad per day, tt_ad_entities names (creative columns left to their own jobs).
export function upsertStatements(db, rows, { account, tz, now }) {
  const spend = db.prepare(`INSERT INTO tt_ad_spend (ws, platform, account_id, level, entity_id, date, account_tz, spend_cents, currency, impressions, clicks, origin, synced_at)
    VALUES (?1, 'meta', ?2, 'ad', ?3, ?4, ?5, ?6, ?7, ?8, ?9, 'meta_api', ?10)
    ON CONFLICT (ws, platform, account_id, level, entity_id, date) DO UPDATE SET account_tz = excluded.account_tz,
      spend_cents = excluded.spend_cents, currency = excluded.currency, impressions = excluded.impressions,
      clicks = excluded.clicks, origin = excluded.origin, synced_at = excluded.synced_at`);
  const entity = db.prepare(`INSERT INTO tt_ad_entities (ws, platform, level, entity_id, parent_id, account_id, name, updated_at)
    VALUES (?1, 'meta', ?2, ?3, ?4, ?5, ?6, ?7)
    ON CONFLICT (ws, platform, level, entity_id) DO UPDATE SET parent_id = COALESCE(excluded.parent_id, tt_ad_entities.parent_id),
      account_id = excluded.account_id, name = COALESCE(NULLIF(excluded.name, ''), tt_ad_entities.name), updated_at = excluded.updated_at`);
  const out = [];
  const seen = new Set();
  const ent = (level, id, parent, name) => {
    if (!id || seen.has(`${level}:${id}`)) return;
    seen.add(`${level}:${id}`);
    out.push(entity.bind(WS, level, id, parent || null, account, name || '', now));
  };
  for (const r of rows) {
    out.push(spend.bind(WS, account, r.ad_id, r.date, tz, r.spend_cents, r.currency, r.impressions, r.clicks, now));
    ent('campaign', r.campaign_id, null, r.campaign_name);
    ent('adset', r.adset_id, r.campaign_id, r.adset_name);
    ent('ad', r.ad_id, r.adset_id, r.ad_name);
  }
  return out;
}

async function settings(db) {
  const rows = (await db.prepare("SELECT key, value FROM tt_settings WHERE ws = ?1 AND key IN ('job_ing_ads_meta', 'meta_ad_account_id', 'meta_ads_start_date')")
    .bind(WS).all().catch(() => ({ results: [] }))).results || [];
  return Object.fromEntries(rows.map((r) => [r.key, r.value]));
}

async function collectorRow(db) {
  return db.prepare('SELECT status, cursor, last_run_at FROM tr_collectors WHERE name = ?1').bind(COLLECTOR).first().catch(() => null);
}

function cursorOf(row) {
  try { const c = JSON.parse(row?.cursor || '{}'); return c && typeof c === 'object' ? c : {}; } catch { return {}; }
}

async function saveCollector(db, { status, reason = null, ok = false, error = null, items = null, cursor, nowIso }) {
  await db.prepare(`INSERT INTO tr_collectors (name, status, reason, last_ok_at, last_error, last_run_at, items, cursor, updated_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?6)
    ON CONFLICT (name) DO UPDATE SET status = excluded.status, reason = excluded.reason,
      last_ok_at = COALESCE(excluded.last_ok_at, tr_collectors.last_ok_at), last_error = excluded.last_error,
      last_run_at = excluded.last_run_at, items = COALESCE(excluded.items, tr_collectors.items),
      cursor = COALESCE(excluded.cursor, tr_collectors.cursor), updated_at = excluded.updated_at`)
    .bind(COLLECTOR, status, reason, ok ? nowIso : null, error, nowIso, items, cursor === undefined ? null : JSON.stringify(cursor)).run();
}

// Which days to pull. Explicit since/until win. 'today': the account's today only. Otherwise the restate window
// (last 7 account days), widened back to cover any gap since the last good pull, or from meta_ads_start_date on
// the first run (A3: a late switch-on still gets every day since the ads began).
export function planRange({ today, cursor, startDate, since, until, mode }) {
  if (isDay(since) && isDay(until)) return { since, until: minDay(until, today) };
  if (mode === 'today') return { since: today, until: today };
  let from = addDays(today, -(RESTATE_DAYS - 1));
  if (isDay(cursor?.last_until)) from = minDay(from, addDays(cursor.last_until, -(RESTATE_DAYS - 1)));
  else if (isDay(startDate)) from = minDay(from, startDate);
  const floor = addDays(today, -36 * 31); // Meta keeps 37 months of insights
  return { since: from < floor ? floor : from, until: today };
}

// The job. opts: { now, fetchImpl, dryRun, since, until, mode: 'today' | 'restate', scheduled }.
// Returns a small summary; never throws for a Meta or D1 failure (TST-04: the other jobs in the slot still run).
export async function runIngAdsMeta(env, opts = {}) {
  const db = env?.DB;
  if (!db) return { ok: false, error: 'no DB' };
  const now = opts.now ?? Date.now();
  const nowIso = new Date(now).toISOString();
  const fetchImpl = opts.fetchImpl || fetch;
  const dry = !!opts.dryRun;
  const set = await settings(db);
  if (opts.scheduled && set[FLAG_KEY] !== '1') return { ok: true, skipped: 'off' };
  const account = String(set.meta_ad_account_id || '').replace(/^act_/, '').trim();
  const token = env.META_ADS_TOKEN;
  if (!token || !/^\d+$/.test(account)) {
    const reason = `JC-04: ${!token ? 'Worker secret META_ADS_TOKEN not set' : 'tt_settings meta_ad_account_id not set'}`;
    if (!dry) await saveCollector(db, { status: 'blocked', reason, nowIso });
    return { ok: false, blocked: reason };
  }
  const row = await collectorRow(db);
  const cursor = cursorOf(row);
  if (opts.scheduled && Number(cursor.pause_until) > now) return { ok: true, skipped: 'throttled' };
  try {
    const { body: info } = await graphGet(fetchImpl, token, `act_${account}`, { fields: 'currency,timezone_name' });
    const tz = typeof info.timezone_name === 'string' && info.timezone_name ? info.timezone_name : TZ;
    const today = dayIn(tz, now);
    const range = planRange({ today, cursor, startDate: set.meta_ads_start_date, since: opts.since, until: opts.until, mode: opts.mode });
    const windows = chunks(range.since, range.until);
    const todo = windows.slice(0, MAX_CHUNKS);
    let items = 0;
    let rowsSeen = 0;
    let lastUntil = null;
    let pauseUntil = 0;
    for (const [s, u] of todo) {
      const got = await fetchInsights(fetchImpl, token, account, s, u);
      rowsSeen += got.rows.length;
      if (!dry && got.rows.length) {
        const stmts = upsertStatements(db, got.rows, { account, tz, now });
        for (let i = 0; i < stmts.length; i += 90) await db.batch(stmts.slice(i, i + 90));
      }
      items += got.rows.length;
      if (got.throttled) {
        pauseUntil = now + Math.max(1, got.regainMin) * 60000;
        if (got.complete) lastUntil = u;
        break;
      }
      lastUntil = u;
    }
    const windowRun = opts.mode !== 'today' && !isDay(opts.since);
    const old = isDay(cursor.last_until) ? cursor.last_until : null;
    const next = {
      ...cursor,
      account_tz: tz,
      currency: info.currency || null,
      // a 'today' run never moves last_until (it must not hide an older gap); others only move it forward
      last_until: opts.mode === 'today' || !lastUntil ? old : old && old > lastUntil ? old : lastUntil,
      restated_day: windowRun && lastUntil === range.until ? dayIn(TZ, now) : cursor.restated_day ?? null,
      today_at: now,
      pause_until: pauseUntil || 0,
    };
    if (!dry) await saveCollector(db, { status: 'live', reason: pauseUntil ? 'paused: Meta usage over 75%' : null, ok: true, items, cursor: next, nowIso });
    return {
      ok: true, dry_run: dry, since: range.since, until: range.until, windows: windows.length, windows_done: todo.length,
      rows: rowsSeen, written: dry ? 0 : items, account_tz: tz, paused: !!pauseUntil, more: windows.length > todo.length,
    };
  } catch (err) {
    const msg = String(err?.message || err).slice(0, 200);
    if (!dry) {
      const pause = err?.throttle ? { ...cursor, pause_until: now + Math.max(1, err.regainMin || 60) * 60000 } : undefined;
      // cursor unchanged on a failure (TST-04); a throttle error only adds the pause time
      await saveCollector(db, { status: row?.status === 'blocked' ? 'live' : row?.status || 'live', error: msg, cursor: pause, nowIso }).catch(() => {});
    }
    return { ok: false, error: msg };
  }
}

// Cron hook (handleCron's 10-minute tick): one SELECT and out while the job is off. When on: today's spend every
// 15 minutes, and once a day after 08:05 Vancouver the restate window (TDD 14: "5 15 * * *" and "*/15").
export async function cronIngAdsMeta(env, now = Date.now(), run = runIngAdsMeta) {
  const set = await settings(env.DB);
  if (set[FLAG_KEY] !== '1') return { ok: true, skipped: 'off' };
  const cursor = cursorOf(await collectorRow(env.DB));
  const vanToday = dayIn(TZ, now);
  if (cursor.restated_day !== vanToday && timeIn(TZ, now) >= RESTATE_AFTER) return run(env, { now, scheduled: true, mode: 'restate' });
  if (!(now - Number(cursor.today_at || 0) >= TODAY_EVERY_MS)) return { ok: true, skipped: 'recent' };
  return run(env, { now, scheduled: true, mode: 'today' });
}

// Registry entry for P0's job framework (src/traffic/jobs.js, TDD 14.0).
export const ingAdsMetaJob = { name: JOB_NAME, flag: FLAG_KEY, collector: COLLECTOR, run: runIngAdsMeta, cron: cronIngAdsMeta };

// Run once (QC): POST /traffic/api/jobs/ING-ADS-META/run (alias /api/tt/jobs/ING-ADS-META/run), developer or qc bot
// token only. Query: dry_run=1 (count, write nothing), since/until=YYYY-MM-DD, mode=today. Runs even while the cron
// flag is off (it still needs META_ADS_TOKEN and the ad account id: JC-04).
export const META_RUN_PATHS = new Set([`/traffic/api/jobs/${JOB_NAME}/run`, `/api/tt/jobs/${JOB_NAME}/run`]);

export async function metaJobRoute(request, env, run = runIngAdsMeta) {
  if (request.method !== 'POST') return Response.json({ ok: false, error: 'POST only' }, { status: 405 });
  const bot = await botOf(request, env.DB).catch(() => null);
  if (bot !== 'developer' && bot !== 'qc') return Response.json({ ok: false, error: 'unauthorized' }, { status: 401 });
  const q = new URL(request.url).searchParams;
  const out = await run(env, {
    dryRun: q.get('dry_run') === '1',
    since: isDay(q.get('since')) ? q.get('since') : undefined,
    until: isDay(q.get('until')) ? q.get('until') : undefined,
    mode: q.get('mode') === 'today' ? 'today' : 'restate',
  });
  return Response.json(out, { status: out.ok || out.blocked ? 200 : 502 });
}

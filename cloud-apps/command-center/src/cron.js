import snapshot from '../fixtures/snapshot.json' with { type: 'json' };
import { listSnapshots, upsertSnapshot } from './db.js';
import { pullCalendar } from './life.js';
import { mergeSnapshot } from './snapshot.js';
import { pushCriticalTelegram } from './alerts.js';
import { funnelMonth } from './webinar.js';
import { monthWindow } from './today.js';
import { settleApproved } from './videoreview.js';
import { syncReach, syncStats } from './youtube.js';
import { syncChargeWatch } from './chargewatch.js';
import { pullFx } from './fx.js';
import { syncSlugRoutes } from './skoolroutes.js';
import { syncScannerFlags } from './trackfilter.js';
import { runTick as runTrackCollectors, TRACK_COLLECT_PATH, ingestPublic } from './trackv2_collect.js';
import { cronIngAdsMeta } from './traffic/ads_meta.js';

const SCANNER_SYNC_DAYS = 3; // clicks re-synced each run: the last 3 days, every buyer's click, slugs with a lead in that time
const VIRAL_URL = 'https://app.viralview.io/api/internal/dashboard-summary';
const MONEY_URL = 'https://moneyclaw.jonmac.ai/api/internal/dashboard-summary';
export function sourceCollectedAt(source, data, fetchedAt) {
  if (source !== 'viralview') return fetchedAt;
  const raw = data?.lastSyncAt;
  const ms = typeof raw === 'number' && Number.isFinite(raw) ? raw : Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : fetchedAt;
}


// Returns the stored {data, collectedAt}, or null when the source answered not-OK and nothing was stored.
async function pull(env, source, url, headers, extra = null) {
  const res = await fetch(url, { headers });
  if (!res.ok) return null;
  let data = await res.json();
  if (!data || data.success === false) return null;
  if (extra) data = { ...data, ...(typeof extra === 'function' ? await extra() : extra) }; // a function: read just before the write
  const fetchedAt = new Date().toISOString();
  const collectedAt = sourceCollectedAt(source, data, fetchedAt);
  await upsertSnapshot(env.DB, source, JSON.stringify(data), collectedAt, fetchedAt);
  return { data, collectedAt };
}

// The day of the last daily RBC import (Kelowna date), kept in the stored MoneyClaw summary as rbcImportDate: set by
// POST /v1/budget/refresh from a bot (rbc_watch.py calls it only after a successful import), carried over by every
// other pull. The Budget page's Yesterday card shows numbers only when it is today (card t_717b58cc8aed49db).
async function lastImportDate(db) {
  try {
    const row = await db.prepare("SELECT data FROM snapshots WHERE source = 'moneyclaw'").first();
    const d = row ? JSON.parse(row.data)?.rbcImportDate : null;
    return /^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : null;
  } catch { return null; }
}

// The MoneyClaw summary the Budget page reads: the 10-minute cron and POST /v1/budget/refresh (after a bank import).
// importDate: the Kelowna day of a just-finished bank import (refresh from a bot), else the stored one is kept.
export async function pullMoneyClaw(env, importDate = null) {
  if (!env?.DB || !env.MONEYCLAW_DASHBOARD_TOKEN) return { ok: false, error: 'MONEYCLAW_DASHBOARD_TOKEN not set' };
  // The stored mark is read after the fetch, right before the write, so a bot refresh that lands meanwhile is kept.
  const mark = async () => {
    const stored = await lastImportDate(env.DB);
    const d = [importDate, stored].filter(Boolean).sort().pop();
    return d ? { rbcImportDate: d } : {};
  };
  const got = await pull(env, 'moneyclaw', MONEY_URL, { authorization: `Bearer ${env.MONEYCLAW_DASHBOARD_TOKEN}` }, mark);
  if (!got) return { ok: false, error: 'MoneyClaw summary pull failed' };
  return { ok: true, collectedAt: got.collectedAt, latestPostedDate: got.data?.budgetSimple?.latestPostedDate || null };
}

// Webinar funnel money this month for the Today page, read every 10 minutes instead of per page load.
export async function pullWebinarMonth(env, nowMs = Date.now()) {
  const win = monthWindow(nowMs);
  const f = await funnelMonth(env.CLONE_DB, win.start, win.end);
  if (!f) return;
  const at = new Date(nowMs).toISOString();
  await upsertSnapshot(env.DB, 'webinar_funnel', JSON.stringify({ ...f, month: win.key }), at, at);
}

// Track v2 collectors run in their own Worker invocation (POST TRACK_COLLECT_PATH through the SELF service binding),
// so their D1 queries and time never count against this cron call. No SELF binding (preview, tests): inline, still
// capped by its query budget. A failure is logged and never reaches the other cron jobs.
export function startTrackCollectors(env, ctx, run = runTrackCollectors) {
  const job = (async () => {
    const started = Date.now();
    try {
      if (env.SELF && env.SESSION_SECRET) {
        const res = await env.SELF.fetch(new Request(`https://internal${TRACK_COLLECT_PATH}`, { method: 'POST', headers: { 'x-collect-key': env.SESSION_SECRET } }));
        if (!res.ok) console.error('track collectors', `internal run answered ${res.status}`);
      } else await run(env);
    } catch (err) { console.error('track collectors', err?.message || err); }
    // Collectors write posted_at (and sales); leads arrive any time: stored scanner flags follow the read-time rule, for
    // pieces updated in the last hour and clicks of the last SCANNER_SYNC_DAYS (the backfill covers older ones).
    if (env.DB) {
      await syncScannerFlags(env.DB, { piecesSince: new Date(started - 3600e3).toISOString(), recentSince: new Date(started - SCANNER_SYNC_DAYS * 864e5).toISOString() })
        .catch((err) => console.error('scanner sync', err?.message || err));
    }
  })().catch((err) => console.error('track collectors', err?.message || err));
  if (ctx?.waitUntil) ctx.waitUntil(job);
  return job;
}

// Constant-time key check (Workers crypto.subtle.timingSafeEqual; XOR fallback off-Workers).
function sameKey(a, b) {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  if (x.byteLength !== y.byteLength) return false;
  if (crypto.subtle?.timingSafeEqual) return crypto.subtle.timingSafeEqual(x, y);
  let d = 0;
  for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

// The internal route the cron calls: only with the shared key, never from a browser.
export async function trackCollectRoute(request, env, run = runTrackCollectors) {
  const key = request.headers.get('x-collect-key') || '';
  if (request.method !== 'POST' || !env.SESSION_SECRET || !sameKey(key, env.SESSION_SECRET)) return new Response('Not found', { status: 404 });
  try {
    // ?feed=now: the YouTube and social feed checks run now, not waiting out their turn (QC and manual checks; same key).
    const force = new URL(request.url).searchParams.get('feed') === 'now';
    const out = await run(env, force ? { force: true } : undefined);
    return Response.json({ ok: true, ran: !!out, complete: out?.complete ?? null, feed: out?.feed ? { checked: out.feed.checked, added: out.feed.added, missing: out.feed.missing } : null, social: out?.social ? { added: out.social.added, feeds: out.social.feeds } : null });
  } catch (err) {
    console.error('track collectors', err?.message || err);
    return Response.json({ ok: false }, { status: 500 });
  }
}

// GPU1's public-count import (tools/yt_public_pull.py): only with TRACK_INGEST_KEY, insert or update only.
export async function trackIngestRoute(request, env, ingest = ingestPublic) {
  const key = request.headers.get('x-ingest-key') || '';
  if (request.method !== 'POST' || !env.TRACK_INGEST_KEY || !sameKey(key, env.TRACK_INGEST_KEY)) return new Response('Not found', { status: 404 });
  let body;
  try { body = await request.json(); } catch { return Response.json({ ok: false, error: 'bad JSON' }, { status: 400 }); }
  try {
    return Response.json({ ok: true, ...(await ingest(env, body)) });
  } catch (err) {
    if (err instanceof RangeError) return Response.json({ ok: false, error: err.message }, { status: 400 });
    console.error('track ingest', err?.message || err);
    return Response.json({ ok: false }, { status: 500 });
  }
}

export async function handleCron(env, ctx, { trackRun } = {}) {
  if (!env?.DB) return;
  const jobs = [];
  if (env.VIRALVIEW_SUMMARY_SECRET) {
    jobs.push(pull(env, 'viralview', VIRAL_URL, {
      'x-cron-secret': env.VIRALVIEW_SUMMARY_SECRET,
      authorization: `Bearer ${env.VIRALVIEW_SUMMARY_SECRET}`,
    }));
  }
  if (env.MONEYCLAW_DASHBOARD_TOKEN) jobs.push(pullMoneyClaw(env));
  jobs.push(syncChargeWatch(env).catch((err) => console.error('charge watch', err.message))); // new subscriptions and odd charges become Questions
  jobs.push(pullWebinarMonth(env));
  jobs.push(pullCalendar(env));
  jobs.push(pullFx(env).catch((err) => console.error('fx', err.message))); // USD in CAD for Home's PnL card
  jobs.push(settleApproved(env).catch((err) => console.error('settle approved', err)));
  jobs.push(syncReach(env).catch((err) => console.error('youtube reach', err.message))); // impressions and CTR, 6-hourly a channel
  jobs.push(syncStats(env).catch((err) => console.error('youtube stats', err.message))); // views, status, subs, hourly a channel
  startTrackCollectors(env, ctx, trackRun); // Track v2: new posts on every platform each tick (YouTube and TikTok pages hourly), then after 07:00 Kelowna each tick until the day is complete; not awaited here
  jobs.push(cronIngAdsMeta(env).catch((err) => console.error('ing-ads-meta', err.message))); // Callix Meta spend; off until tt_settings job_ing_ads_meta = '1' (JC-06)
  jobs.push(syncSlugRoutes(env).catch((err) => console.error('slug routes', err.message))); // a deploy drops API-made Skool slug routes
  await Promise.allSettled(jobs);
  const snap = mergeSnapshot(snapshot, await listSnapshots(env.DB), Date.now());
  await pushCriticalTelegram(env, snap);
}

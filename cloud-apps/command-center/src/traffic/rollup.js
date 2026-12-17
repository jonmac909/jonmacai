// Callix / traffic part "view": ROLLUP and JOURNEYS jobs (TDD section 14.9, 9.2 DDL, 7.6, PQ-12).
// Both are registered OFF (tt_settings job.TT-ROLLUP / job.TT-JOURNEYS = '0'); QC runs them once through
// POST /traffic/api/jobs/<name>/run (bot token), with backfill_from=YYYY-MM-DD for a longer range.
import { registerJob, writeBatches } from './jobs.js';
import { HOME_WS } from './auth.js';
import { dayLocal } from './time.js';

export const ROLLUP_MODELS = ['last_click', 'first_click', 'linear'];
export const SALE_KINDS = ['purchase', 'upsell', 'renewal', 'rebill'];
export const REFUND_KINDS = ['refund', 'chargeback'];
export const NO_TOUCH = 'No tracked clicks';
const IN_CHUNK = 90; // D1 binds at most 100 parameters per statement

export const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

export async function hasTable(db, name) {
  const r = await db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?").bind(name).first();
  return !!r;
}

async function sha(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Credits for a list of conversion ids, in chunks: Map conversion_id -> Map model -> [credit rows].
export async function creditsFor(db, ws, ids, models = ROLLUP_MODELS) {
  const out = new Map();
  const list = [...new Set(ids.filter(Boolean))];
  for (let i = 0; i < list.length; i += IN_CHUNK) {
    const part = list.slice(i, i + IN_CHUNK);
    const { results } = await db.prepare(`SELECT conversion_id, model, weight, touch_at, platform, channel, source, campaign_id, adset_id, ad_id, creative_key
      FROM tt_credits WHERE ws = ? AND conversion_id IN (${part.map(() => '?').join(',')})`).bind(ws, ...part).all();
    for (const c of results) {
      if (!models.includes(c.model)) continue;
      if (!out.has(c.conversion_id)) out.set(c.conversion_id, new Map());
      const m = out.get(c.conversion_id);
      if (!m.has(c.model)) m.set(c.model, []);
      m.get(c.model).push(c);
    }
  }
  return out;
}

// Rebuild tt_rollup_daily for [from, to] (Vancouver days). Returns { rows, payments, days }.
export async function computeRollup(db, { ws = HOME_WS, from, to, nowMs = Date.now(), dryRun = false } = {}) {
  const acc = new Map();
  const dimsOf = (o) => [o.platform ?? null, o.channel ?? null, o.source ?? null, o.campaign_id ?? null, o.adset_id ?? null, o.ad_id ?? null, o.creative_key ?? null, o.currency ?? null];
  const bucket = (day, model, o) => {
    const dims = dimsOf(o);
    const key = `${day}|${model}|${JSON.stringify(dims)}`;
    if (!acc.has(key)) acc.set(key, { day, model, dims, visits: 0, uniques: 0, sales: 0, revenue: 0, refunds: 0, cash: 0, spend: 0 });
    return acc.get(key);
  };

  // 1. Payments: sales and revenue on the sale's day, refunds on the refund's day, both on the sale's credit weights.
  const { results: pays } = await db.prepare(`SELECT p.id, p.kind, p.day_local, p.currency, p.net_cents, p.cash_cents, p.refund_cents,
      p.event_id, p.first_purchase_id, o.event_id AS orig_event, o.first_purchase_id AS orig_fp
    FROM tt_payments p LEFT JOIN tt_payments o ON o.id = p.refund_of
    LEFT JOIN tt_people pe ON pe.id = p.person_id
    WHERE p.ws = ?1 AND p.is_test = 0 AND p.day_local BETWEEN ?2 AND ?3 AND COALESCE(pe.team, 0) = 0`).bind(ws, from, to).all();
  const fpIds = pays.map((p) => (REFUND_KINDS.includes(p.kind) ? p.orig_fp : p.first_purchase_id)).filter(Boolean);
  const fpEvents = new Map();
  for (let i = 0; i < fpIds.length; i += IN_CHUNK) {
    const part = [...new Set(fpIds.slice(i, i + IN_CHUNK))];
    const { results } = await db.prepare(`SELECT id, event_id FROM tt_payments WHERE id IN (${part.map(() => '?').join(',')})`).bind(...part).all();
    for (const r of results) fpEvents.set(r.id, r.event_id);
  }
  const evIds = [];
  for (const p of pays) {
    const refund = REFUND_KINDS.includes(p.kind);
    p._own = refund ? p.orig_event : p.event_id;
    p._fp = fpEvents.get(refund ? p.orig_fp : p.first_purchase_id) || null;
    evIds.push(p._own, p._fp);
  }
  const credits = await creditsFor(db, ws, evIds);
  for (const p of pays) {
    const refund = REFUND_KINDS.includes(p.kind);
    if (!refund && !SALE_KINDS.includes(p.kind)) continue;
    const refundAmt = refund ? (p.net_cents < 0 ? -p.net_cents : (p.refund_cents || 0)) : 0;
    for (const model of ROLLUP_MODELS) {
      // order credits: renewals and refunds reuse the first purchase's weights (7.2)
      const list = credits.get(p._own)?.get(model) || credits.get(p._fp)?.get(model) || null;
      const touches = list && list.length ? list : [{ weight: 1, source: NO_TOUCH }];
      for (const c of touches) {
        const b = bucket(p.day_local, model, { ...c, currency: p.currency || null });
        if (refund) { b.refunds += refundAmt * c.weight; continue; }
        b.sales += c.weight;
        b.revenue += (p.net_cents || 0) * c.weight;
        b.cash += (p.cash_cents || 0) * c.weight;
      }
    }
  }

  // 2. Ad spend (ad level only, so levels never add up twice); the same spend goes into every model's rows.
  let spendRows = [];
  if (await hasTable(db, 'tt_ad_spend')) {
    ({ results: spendRows } = await db.prepare(`SELECT s.platform, s.entity_id, s.date, s.currency, s.spend_cents, e.parent_id AS adset_id,
        a.parent_id AS campaign_id, e.creative_key
      FROM tt_ad_spend s
      LEFT JOIN tt_ad_entities e ON e.ws = s.ws AND e.platform = s.platform AND e.level = 'ad' AND e.entity_id = s.entity_id
      LEFT JOIN tt_ad_entities a ON a.ws = s.ws AND a.platform = s.platform AND a.level = 'adset' AND a.entity_id = e.parent_id
      WHERE s.ws = ?1 AND s.level = 'ad' AND s.date BETWEEN ?2 AND ?3`).bind(ws, from, to).all());
  }
  for (const s of spendRows) {
    for (const model of ROLLUP_MODELS) {
      bucket(s.date, model, { platform: s.platform, channel: 'Paid', source: s.platform, campaign_id: s.campaign_id, adset_id: s.adset_id, ad_id: s.entity_id, creative_key: s.creative_key, currency: s.currency || null }).spend += s.spend_cents || 0;
    }
  }

  // 3. Clean visits and unique visitors per day and session label (model-independent, copied into every model).
  let visitRows = [];
  if (await hasTable(db, 'tt_sessions')) {
    const cls = await hasTable(db, 'tt_session_class');
    const sql = cls
      ? `SELECT s.day_local, sc.platform, sc.channel, COALESCE(sc.source, s.utm_source) AS source, sc.campaign AS campaign_id, sc.adset AS adset_id, sc.ad AS ad_id,
           COUNT(*) AS visits, COUNT(DISTINCT s.visitor_id) AS uniques
         FROM tt_sessions s LEFT JOIN tt_session_class sc ON sc.session_id = s.id
         WHERE s.ws = ?1 AND s.day_local BETWEEN ?2 AND ?3 AND s.team = 0 AND s.is_bot = 0 AND s.is_test = 0
         GROUP BY 1, 2, 3, 4, 5, 6, 7`
      : `SELECT s.day_local, NULL AS platform, NULL AS channel, s.utm_source AS source, s.utm_campaign AS campaign_id, s.utm_content AS adset_id, s.utm_term AS ad_id,
           COUNT(*) AS visits, COUNT(DISTINCT s.visitor_id) AS uniques
         FROM tt_sessions s
         WHERE s.ws = ?1 AND s.day_local BETWEEN ?2 AND ?3 AND s.team = 0 AND s.is_bot = 0 AND s.is_test = 0
         GROUP BY 1, 2, 3, 4, 5, 6, 7`;
    ({ results: visitRows } = await db.prepare(sql).bind(ws, from, to).all());
  }
  for (const v of visitRows) {
    for (const model of ROLLUP_MODELS) {
      const b = bucket(v.day_local, model, { ...v, currency: null });
      b.visits += v.visits; b.uniques += v.uniques;
    }
  }

  if (dryRun) return { rows: acc.size, payments: pays.length, from, to };
  const stmts = [db.prepare('DELETE FROM tt_rollup_daily WHERE ws = ?1 AND day_local BETWEEN ?2 AND ?3').bind(ws, from, to)];
  for (const b of acc.values()) {
    const [platform, channel, source, campaign, adset, ad, creative, currency] = b.dims;
    stmts.push(db.prepare(`INSERT OR REPLACE INTO tt_rollup_daily (ws, day_local, model, dims_hash, platform, channel, source, campaign_id, adset_id, ad_id,
        creative_key, currency, visits, uniques, sales, revenue_cents, refunds_cents, cash_cents, spend_cents, computed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(ws, b.day, b.model, await sha(JSON.stringify(b.dims)), platform, channel, source, campaign, adset, ad, creative, currency,
        b.visits, b.uniques, Math.round(b.sales * 1e6) / 1e6, Math.round(b.revenue), Math.round(b.refunds), Math.round(b.cash), Math.round(b.spend), nowMs));
  }
  await writeBatches(db, stmts);
  return { rows: acc.size, payments: pays.length, from, to };
}

// JOURNEYS (7.6): one row per buyer, touch labels in time order up to the first purchase, same-label repeats collapsed.
export const labelOf = (c) => c.source || c.platform || c.channel || 'Unknown';

export function buildPath(touches) {
  const steps = [];
  for (const t of [...touches].sort((a, b) => (a.touch_at ?? 0) - (b.touch_at ?? 0))) {
    const label = labelOf(t);
    if (steps.length && steps[steps.length - 1].label === label) steps[steps.length - 1].n += 1;
    else steps.push({ label, at: t.touch_at ?? null, n: 1 });
  }
  return steps;
}

export async function computeJourneys(db, { ws = HOME_WS, sinceMs = 0, nowMs = Date.now(), dryRun = false } = {}) {
  // each buyer's first purchase (any time), kept when it falls on or after sinceMs
  const { results: firsts } = await db.prepare(`SELECT p.person_id, p.event_id, p.at, pe.first_seen_at
    FROM tt_payments p JOIN tt_people pe ON pe.id = p.person_id
    WHERE p.ws = ?1 AND p.is_test = 0 AND p.kind = 'purchase' AND p.person_id IS NOT NULL
      AND p.at = (SELECT MIN(q.at) FROM tt_payments q WHERE q.person_id = p.person_id AND q.ws = ?1 AND q.is_test = 0 AND q.kind = 'purchase')
      AND p.at >= ?2`).bind(ws, sinceMs).all();
  const seen = new Set();
  const buyers = firsts.filter((b) => (seen.has(b.person_id) ? false : seen.add(b.person_id)));
  const credits = await creditsFor(db, ws, buyers.map((b) => b.event_id), ['linear']);
  const stmts = [];
  for (const b of buyers) {
    const touches = (credits.get(b.event_id)?.get('linear') || []).filter((c) => c.touch_at == null || c.touch_at <= b.at);
    const steps = buildPath(touches);
    const firstTouch = touches.length ? Math.min(...touches.map((t) => t.touch_at ?? b.at)) : null;
    const start = firstTouch ?? b.first_seen_at ?? null;
    const days = start == null ? null : Math.round(((b.at - start) / 864e5) * 100) / 100;
    stmts.push(db.prepare(`INSERT OR REPLACE INTO tt_journeys (ws, person_id, path_label, path, clicks, days_to_buy, first_touch_at, first_purchase_at, computed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(ws, b.person_id, steps.length ? steps.map((s) => s.label).join(' → ') : null,
      JSON.stringify(steps), touches.length, days, firstTouch, b.at, nowMs));
  }
  if (!dryRun) await writeBatches(db, stmts);
  return { buyers: buyers.length };
}

const today = (nowMs) => dayLocal(nowMs);

registerJob('TT-ROLLUP', {
  slot: '*/10 * * * *',
  note: 'ROLLUP: tt_rollup_daily for today and yesterday (backfill_from for longer); off by default',
  async run({ db, dryRun, backfillFrom, nowMs }) {
    const to = today(nowMs);
    const from = backfillFrom && backfillFrom < to ? backfillFrom : addDays(to, -1);
    const out = await computeRollup(db, { from, to, nowMs, dryRun });
    return { items: out.rows, counts: out, cursor: { from, to } };
  },
});

registerJob('TT-JOURNEYS', {
  slot: '30 9 * * *',
  note: 'JOURNEYS: tt_journeys per buyer (first purchase in the last 400 days, or since backfill_from); off by default',
  async run({ db, dryRun, backfillFrom, nowMs }) {
    const sinceMs = backfillFrom ? Date.parse(`${backfillFrom}T00:00:00-08:00`) : nowMs - 400 * 864e5;
    const out = await computeJourneys(db, { sinceMs, nowMs, dryRun });
    return { items: out.buyers, counts: out, cursor: { since: sinceMs } };
  },
});

// Callix / traffic part "view": F93 day-one Dashboard view (PQ-6), report templates 9 Total sales and 12 Lead journeys
// (PQ-11, PQ-12). Money is always grouped per currency, never summed across currencies (TDD 9.0, TST-17).
import { HttpError, HOME_WS } from './auth.js';
import { dayLocal, addDays, hasTable } from './time.js';
import { computeRollup, SALE_KINDS, NO_TOUCH } from './rollup.js';

export const SCREEN_MODELS = ['last_click', 'first_click']; // P1a model switch: Last / First
export const TARGET_PCT = 90;
export const VIEW_ID = 'day-one';
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 366;
const PAGE = 100;

const pct = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : null);

// "This month through yesterday" in Vancouver (PQ-6 default range).
export function defaultRange(nowMs = Date.now()) {
  const to = addDays(dayLocal(nowMs), -1);
  return { from: `${to.slice(0, 8)}01`, to };
}

export function rangeOf(from, to, nowMs = Date.now()) {
  const d = defaultRange(nowMs);
  from = from || d.from; to = to || d.to;
  if (!DAY_RE.test(from) || !DAY_RE.test(to) || from > to) throw new HttpError(400, 'from and to must be YYYY-MM-DD, from <= to');
  if ((Date.parse(to) - Date.parse(from)) / 864e5 + 1 > MAX_DAYS) throw new HttpError(400, `Range over ${MAX_DAYS} days`);
  return { from, to };
}

async function screenModel(db, ws, asked) {
  if (asked) {
    if (!SCREEN_MODELS.includes(asked)) throw new HttpError(400, 'model must be last_click or first_click');
    return asked;
  }
  const row = await db.prepare("SELECT value FROM tt_settings WHERE ws = ? AND key = 'default_model'").bind(ws).first().catch(() => null);
  return SCREEN_MODELS.includes(row?.value) ? row.value : 'last_click';
}

// PQ-6 F93 header query, exactly as TDD v3 (traced = a linear credit with ad_id IS NOT NULL).
export const HEADER_SQL = `WITH s AS (SELECT p.id, p.currency, p.net_cents +
  COALESCE((SELECT SUM(r.net_cents) FROM
  tt_payments r WHERE r.refund_of = p.id), 0) AS net,
  EXISTS (SELECT 1 FROM tt_credits c WHERE
  c.conversion_id = p.event_id AND c.model =
  'linear' AND c.ad_id IS NOT NULL) AS traced
FROM tt_payments p
WHERE p.ws = ?1 AND p.kind = 'purchase' AND
  p.is_test = 0 AND p.day_local BETWEEN ?2 AND ?3)
SELECT currency, COUNT(*) AS sales, SUM(traced) AS
  traced_sales, SUM(net) AS net_cents, SUM(CASE
  WHEN traced = 1 THEN net ELSE 0 END) AS
  traced_net_cents
FROM s GROUP BY currency;`;

// The same sales, one row each, for the untraced list and the per-row tables.
const SALES_CTE = `WITH s AS (SELECT p.id, p.event_id, p.person_id, p.at, p.day_local, p.product, p.currency, p.net_cents +
  COALESCE((SELECT SUM(r.net_cents) FROM tt_payments r WHERE r.refund_of = p.id), 0) AS net,
  EXISTS (SELECT 1 FROM tt_credits c WHERE c.conversion_id = p.event_id AND c.model = 'linear' AND c.ad_id IS NOT NULL) AS traced
FROM tt_payments p
WHERE p.ws = ?1 AND p.kind = 'purchase' AND p.is_test = 0 AND p.day_local BETWEEN ?2 AND ?3)`;

// Why a sale is untraced (our reading of TDD 6.9's three reasons):
// - link without UTMs: the buyer has touches, but none resolves to a video or an ad;
// - missing pixel: the buyer is tied to a browser (visitor) but no touch was seen at or before the purchase;
// - missing identify: no person on the sale, or the person was never tied to a browser.
export function untracedSql(withVisitors) {
  const visitor = withVisitors ? 'EXISTS (SELECT 1 FROM tt_visitors v WHERE v.person_id = s.person_id)' : '0';
  return `${SALES_CTE}
SELECT s.id, s.at, s.day_local, s.product, s.currency, s.net AS net_cents, pe.name AS buyer, pe.email,
  CASE WHEN s.person_id IS NULL THEN 'missing identify'
       WHEN EXISTS (SELECT 1 FROM tt_credits c WHERE c.conversion_id = s.event_id AND c.model = 'linear') THEN 'link without UTMs'
       WHEN ${visitor} THEN 'missing pixel'
       ELSE 'missing identify' END AS reason
FROM s LEFT JOIN tt_people pe ON pe.id = s.person_id
WHERE s.traced = 0 ORDER BY s.at DESC LIMIT 200`;
}

// Per credited touch in the screen model: video/ad, channel, sales (weighted), net, traced share.
const ROWS_SQL = `${SALES_CTE}
SELECT c.ad_id, c.platform, c.channel, c.source, c.campaign_id, s.currency, SUM(c.weight) AS sales, SUM(c.weight * s.net) AS net_cents,
  SUM(c.weight * s.traced) AS traced_sales
FROM s JOIN tt_credits c ON c.ws = ?1 AND c.conversion_id = s.event_id AND c.model = ?4
GROUP BY c.ad_id, c.platform, c.channel, c.source, c.campaign_id, s.currency`;

const NO_CREDIT_SQL = `${SALES_CTE}
SELECT s.currency, COUNT(*) AS sales, SUM(s.net) AS net_cents, SUM(s.traced) AS traced_sales
FROM s WHERE NOT EXISTS (SELECT 1 FROM tt_credits c WHERE c.ws = ?1 AND c.conversion_id = s.event_id AND c.model = ?4)
GROUP BY s.currency`;

export function kindOf(channel) {
  const c = String(channel || '').toLowerCase();
  if (c.includes('organic')) return 'organic';
  if (c.includes('paid')) return 'paid';
  return 'other';
}

const round = (n) => Math.round((Number(n) || 0) * 100) / 100;

export async function dayOneData(db, { ws = HOME_WS, from, to, model, nowMs = Date.now() } = {}) {
  ({ from, to } = rangeOf(from, to, nowMs));
  model = await screenModel(db, ws, model);
  const withVisitors = await hasTable(db, 'tt_visitors');
  const withSpend = await hasTable(db, 'tt_ad_spend');
  const [head, untraced, rows, none, upd, spend] = await db.batch([
    db.prepare(HEADER_SQL).bind(ws, from, to),
    db.prepare(untracedSql(withVisitors)).bind(ws, from, to),
    db.prepare(ROWS_SQL).bind(ws, from, to, model),
    db.prepare(NO_CREDIT_SQL).bind(ws, from, to, model),
    db.prepare('SELECT MAX(computed_at) AS at FROM tt_rollup_daily WHERE ws = ?1 AND day_local BETWEEN ?2 AND ?3').bind(ws, from, to),
    withSpend
      ? db.prepare(`SELECT s.entity_id AS ad_id, s.platform, s.currency, SUM(s.spend_cents) AS spend_cents, MAX(e.name) AS name
          FROM tt_ad_spend s LEFT JOIN tt_ad_entities e ON e.ws = s.ws AND e.platform = s.platform AND e.level = 'ad' AND e.entity_id = s.entity_id
          WHERE s.ws = ?1 AND s.level = 'ad' AND s.date BETWEEN ?2 AND ?3 GROUP BY s.entity_id, s.platform, s.currency`).bind(ws, from, to)
      : db.prepare('SELECT NULL AS ad_id WHERE 0'),
  ]);
  const header = head.results.map((h) => {
    const tp = pct(h.traced_sales, h.sales);
    return {
      currency: h.currency, sales: h.sales, traced_sales: h.traced_sales, traced_pct: tp,
      status: tp != null && tp >= TARGET_PCT ? 'Pass' : 'Below 90%', target_pct: TARGET_PCT,
      net_cents: h.net_cents, traced_net_cents: h.traced_net_cents, traced_net_pct: pct(h.traced_net_cents, h.net_cents),
    };
  });

  const videos = new Map(), ads = new Map(), split = new Map();
  const add = (map, key, base, r) => {
    if (!map.has(key)) map.set(key, { ...base, sales: 0, net_cents: 0, traced_sales: 0 });
    const t = map.get(key);
    t.sales += r.sales; t.net_cents += r.net_cents; t.traced_sales += r.traced_sales;
  };
  for (const r of rows.results) {
    const kind = kindOf(r.channel);
    add(split, `${kind}|${r.currency}`, { kind, currency: r.currency }, r);
    if (r.ad_id == null) continue;
    if (kind === 'organic') add(videos, `${r.ad_id}|${r.currency}`, { video_id: r.ad_id, platform: r.platform, source: r.source, currency: r.currency }, r);
    else add(ads, `${r.ad_id}|${r.currency}`, { ad_id: r.ad_id, platform: r.platform, source: r.source, campaign_id: r.campaign_id, currency: r.currency }, r);
  }
  for (const n of none.results) add(split, `none|${n.currency}`, { kind: 'none', label: NO_TOUCH, currency: n.currency }, n);
  // spend and ROAS per ad, same currency only
  for (const s of spend.results) {
    const key = `${s.ad_id}|${s.currency}`;
    if (!ads.has(key)) ads.set(key, { ad_id: s.ad_id, platform: s.platform, source: null, campaign_id: null, currency: s.currency, sales: 0, net_cents: 0, traced_sales: 0 });
    const a = ads.get(key);
    a.spend_cents = (a.spend_cents || 0) + s.spend_cents;
    a.name = s.name || a.name || null;
  }
  const finish = (list) => list.map((r) => ({
    ...r, sales: round(r.sales), net_cents: Math.round(r.net_cents), traced_sales: round(r.traced_sales), traced_pct: pct(r.traced_sales, r.sales),
    ...(r.spend_cents != null || 'ad_id' in r ? { spend_cents: r.spend_cents || 0, roas: r.spend_cents ? round(r.net_cents / r.spend_cents) : null } : {}),
  })).sort((a, b) => b.net_cents - a.net_cents || b.sales - a.sales);
  return {
    view: VIEW_ID, from, to, model, target_pct: TARGET_PCT, updated_at: upd.results[0]?.at ?? null,
    header, untraced: untraced.results, split: finish([...split.values()]), videos: finish([...videos.values()]), ads: finish([...ads.values()]),
  };
}

// ---- Report templates (PQ-11). P1a builds 9 and 12; the others list as not built.
export const TEMPLATES = [
  { n: 9, id: 'total-sales', name: 'Total sales', type: 'sales', grouping: 'one row per sale', columns: ['date', 'buyer', 'product', 'amount paid', 'source'], built: true },
  { n: 12, id: 'lead-journeys', name: 'Lead journeys', type: 'journeys', grouping: 'Click paths', columns: ['Path', 'Buyers', 'Sales', 'Net revenue', 'Revenue per customer', 'Clicks per buyer', 'Days to buy'], built: true },
];

// Reversals no sale nets: Skool's month-level ones (no contact) and Commas ones that name no original payment or one never imported.
const UNASSIGNED = (source) => `Unassigned refunds (${source === 'skool' ? 'Skool' : 'Commas'})`;
const UNASSIGNED_SQL = `SELECT p.source, p.currency, COUNT(*) AS n, SUM(p.net_cents) AS net_cents FROM tt_payments p
  WHERE p.ws = ?1 AND p.is_test = 0 AND p.kind IN ('refund', 'chargeback') AND p.day_local BETWEEN ?2 AND ?3
    AND ((p.source = 'skool' AND p.person_id IS NULL) OR (p.source = 'commas' AND (p.refund_of IS NULL OR NOT EXISTS (SELECT 1 FROM tt_payments o WHERE o.id = p.refund_of))))
  GROUP BY p.source, p.currency ORDER BY p.source DESC, p.currency`;

// Template 9 Total sales: one row per sale, credited source by model, newest first, pages of 100.
export async function totalSales(db, { ws = HOME_WS, from, to, model, page = 0, business = null, nowMs = Date.now() }) {
  ({ from, to } = rangeOf(from, to, nowMs));
  model = await screenModel(db, ws, model);
  const kinds = SALE_KINDS.map((k) => `'${k}'`).join(', ');
  const where = `p.ws = ?1 AND p.is_test = 0 AND p.kind IN (${kinds}) AND p.day_local BETWEEN ?2 AND ?3 AND COALESCE(pe.team, 0) = 0
    AND (?5 IS NULL OR p.business = ?5)`;
  const off = Math.max(0, Number(page) || 0) * PAGE;
  const [rows, totals, unassigned] = await db.batch([
    db.prepare(`SELECT p.id, p.at, p.day_local, p.kind, p.product, p.gross_cents AS amount_cents, p.net_cents, p.currency, p.business,
        p.source AS pay_source, pe.name AS buyer, pe.email,
        COALESCE((SELECT c.source FROM tt_credits c WHERE c.ws = ?1 AND c.model = ?4 AND c.conversion_id IN (p.event_id,
            (SELECT f.event_id FROM tt_payments f WHERE f.id = p.first_purchase_id))
          ORDER BY c.conversion_id = p.event_id DESC, c.weight DESC LIMIT 1), '${NO_TOUCH}') AS source
      FROM tt_payments p LEFT JOIN tt_people pe ON pe.id = p.person_id
      WHERE ${where} ORDER BY p.at DESC, p.id DESC LIMIT ${PAGE + 1} OFFSET ${off}`).bind(ws, from, to, model, business),
    db.prepare(`SELECT p.currency, COUNT(*) AS sales, SUM(p.gross_cents) AS amount_cents, SUM(p.net_cents) AS net_cents
      FROM tt_payments p LEFT JOIN tt_people pe ON pe.id = p.person_id WHERE ${where} GROUP BY p.currency`).bind(ws, from, to, model, business),
    db.prepare(UNASSIGNED_SQL).bind(ws, from, to),
  ]);
  return {
    template: 9, type: 'sales', from, to, model, page: off / PAGE, more: rows.results.length > PAGE,
    rows: rows.results.slice(0, PAGE), totals: totals.results,
    unassigned_refunds: unassigned.results.map((u) => ({ label: UNASSIGNED(u.source), ...u })),
  };
}

// PQ-12 table query as TDD v3, plus currency in the grouping (money stays per currency, TST-17).
export const JOURNEYS_SQL = `WITH buyers AS (
  SELECT p.person_id, p.currency, COUNT(*) AS sales,
    SUM(p.net_cents) AS net_cents
  FROM tt_payments p JOIN tt_people pe ON pe.id =
    p.person_id AND pe.team = 0
  WHERE p.ws = ?1 AND p.is_test = 0
    AND p.kind IN ('purchase', 'upsell',
      'renewal', 'rebill')
    AND p.day_local BETWEEN ?2 AND ?3
    AND (?4 IS NULL OR p.person_id IN (
          SELECT person_id FROM tt_person_tags
          WHERE ws = ?1 AND tag IN (SELECT value
            FROM json_each(?4))))
  GROUP BY p.person_id, p.currency)
SELECT COALESCE(j.path_label, '${NO_TOUCH}')
  AS path, b.currency,
       COUNT(*)                      AS buyers,
       SUM(b.sales)                  AS sales,
       SUM(b.net_cents)              AS net_cents,
       SUM(b.net_cents) / COUNT(*) AS
         rev_per_customer_cents,
       AVG(COALESCE(j.clicks, 0)) AS
         clicks_per_buyer,
       AVG(j.days_to_buy) AS days_to_buy
FROM buyers b LEFT JOIN tt_journeys j ON
  j.person_id = b.person_id`;

export async function leadJourneys(db, { ws = HOME_WS, from, to, tags = null, nowMs = Date.now() }) {
  ({ from, to } = rangeOf(from, to, nowMs));
  const withTags = tags && tags.length && (await hasTable(db, 'tt_person_tags'));
  const sql = withTags ? JOURNEYS_SQL : JOURNEYS_SQL.replace(/AND \(\?4 IS NULL OR[\s\S]*?json_each\(\?4\)\)\)\)/, 'AND (?4 IS NULL)');
  const tagArg = withTags ? JSON.stringify(tags) : null;
  const [rows, total, unassigned] = await db.batch([
    db.prepare(`${sql} GROUP BY 1, 2 ORDER BY buyers DESC, net_cents DESC`).bind(ws, from, to, tagArg),
    db.prepare(`${sql} GROUP BY b.currency`).bind(ws, from, to, tagArg),
    db.prepare(UNASSIGNED_SQL).bind(ws, from, to),
  ]);
  const unRows = unassigned.results.map((u) => ({ path: UNASSIGNED(u.source), currency: u.currency, buyers: 0, sales: 0, net_cents: u.net_cents, rev_per_customer_cents: null, clicks_per_buyer: 0, days_to_buy: null }));
  const totals = total.results.map((t) => {
    const net = t.net_cents + unassigned.results.filter((x) => x.currency === t.currency).reduce((a, x) => a + x.net_cents, 0);
    return { ...t, path: 'Total', net_cents: net, rev_per_customer_cents: t.buyers ? Math.trunc(net / t.buyers) : null };
  });
  for (const u of unassigned.results) {
    if (total.results.some((t) => t.currency === u.currency)) continue; // already in that currency's total
    const t = totals.find((x) => x.currency === u.currency);
    if (t) t.net_cents += u.net_cents;
    else totals.push({ path: 'Total', currency: u.currency, buyers: 0, sales: 0, net_cents: u.net_cents, rev_per_customer_cents: null, clicks_per_buyer: 0, days_to_buy: null });
  }
  return { template: 12, type: 'journeys', from, to, rows: [...rows.results, ...unRows], totals };
}

// ---- Routes
async function readBody(request) {
  try { const b = await request.json(); if (b && typeof b === 'object') return b; } catch { /* fall through */ }
  throw new HttpError(400, 'Body must be a JSON object');
}

function viewId(params) { if (params.id !== VIEW_ID) throw new HttpError(404, 'No such view'); }

async function getViews(request, env, ctx) {
  return { views: [{ id: VIEW_ID, name: 'Day-one sales', default: true }] };
}

async function getViewData(request, env, ctx, params) {
  viewId(params);
  const u = new URL(request.url).searchParams;
  return dayOneData(env.DB, { ws: ctx.ws, from: u.get('from'), to: u.get('to'), model: u.get('model') });
}

async function refreshView(request, env, ctx, params) {
  viewId(params);
  const u = new URL(request.url).searchParams;
  const { from, to } = rangeOf(u.get('from'), u.get('to'));
  await computeRollup(env.DB, { ws: ctx.ws, from, to });
  return dayOneData(env.DB, { ws: ctx.ws, from, to, model: u.get('model') });
}

async function runReport(request, env, ctx) {
  const b = await readBody(request);
  const spec = b.spec && typeof b.spec === 'object' ? b.spec : b;
  if (spec.type === 'sales') return totalSales(env.DB, { ws: ctx.ws, from: spec.from, to: spec.to, model: spec.model, page: spec.page, business: spec.business || null });
  if (spec.type === 'journeys') return leadJourneys(env.DB, { ws: ctx.ws, from: spec.from, to: spec.to, tags: Array.isArray(spec.tags) ? spec.tags : null });
  throw new HttpError(400, 'spec.type must be sales or journeys in P1a');
}

export const VIEW_ROUTES = [
  { method: 'GET', path: '/views', auth: 'R', handler: getViews },
  { method: 'GET', path: '/views/:id/data', auth: 'R', handler: getViewData },
  { method: 'POST', path: '/views/:id/refresh', auth: 'W', handler: refreshView },
  { method: 'GET', path: '/report-templates', auth: 'R', handler: async () => ({ templates: TEMPLATES }) },
  { method: 'POST', path: '/reports/run', auth: 'R', handler: runReport },
];

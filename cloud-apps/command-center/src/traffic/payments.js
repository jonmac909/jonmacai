// Callix part pay (TDD v3 9.2 tt_payments, 14.3): ING-PAY-COMMAS (+ daily reconcile), ING-PAY-SKOOL, ING-PAY-MANUAL.
// Money is INTEGER cents + the source's currency; totals are per currency, never converted or summed across currencies
// (9.0, TST-17). A refund or chargeback is its own row with negative gross/cash/net and refund_of = the payment it
// reverses, so an order's net = purchase net + SUM(refund rows' net) (PQ-6 SQL). Jobs are registered OFF (tt_settings
// job.<name> = '0', JC-06). Reads only: Commas GET transactions with the Worker's existing COMMAS_API_KEY binding, and
// the hub's own Skool tables (tr_sales source skool, skool_sales, tr_skool_cashflow); nothing in those is changed.
import { dayLocal } from './time.js';
import { registerJob, writeBatches } from './jobs.js';
import { HttpError } from './auth.js';
import { json, body } from './api_core.js';
import { CLONE_PRODUCTS } from '../trackv2_collect.js';

export const BUSINESSES = Object.freeze(['macframes', 'viralview', 'hgp', 'clone', 'untagged']);
export const KINDS = Object.freeze(['purchase', 'renewal', 'upsell', 'rebill', 'refund', 'chargeback']);
export const REVERSALS = Object.freeze(['refund', 'chargeback']);
export const SKOOL_REFUND_PRODUCT = 'Unassigned refunds (Skool)';
const COMMAS_API = 'https://www.fanbasis.com/public-api';
const COMMAS_PAGES = 50;
const COLS = ['id', 'ws', 'event_id', 'person_id', 'source', 'external_id', 'kind', 'at', 'day_local', 'product', 'gross_cents',
  'cash_cents', 'refund_cents', 'net_cents', 'refund_of', 'is_test', 'currency', 'method', 'is_manual', 'first_purchase_id',
  'business', 'email', 'product_id'];

const num = (x) => (x == null || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));
const cents = (dollars) => Math.round(num(dollars) * 100);
const lower = (s) => (s ? String(s).trim().toLowerCase() : null);
const cur = (c) => (c && /^[A-Za-z]{3}$/.test(String(c)) ? String(c).toUpperCase() : 'USD');
const PLAN_RE = /\b(\d+-?pay|payment plan|installment)/i;

// One tt_payments row with every column (defaults for the ones a source does not give).
export function paymentRow(p) {
  const at = Number(p.at);
  const row = { ws: 'jonmac', event_id: null, person_id: null, product: null, gross_cents: 0, cash_cents: 0, refund_cents: 0,
    net_cents: 0, refund_of: null, is_test: 0, currency: 'USD', method: null, is_manual: 0, first_purchase_id: null,
    business: null, email: null, product_id: null, ...p, at };
  row.day_local = p.day_local || dayLocal(at);
  row.id = row.id || `${row.source}:${row.external_id}`;
  row.event_id = row.event_id || row.id; // attribution credits a payment under this id (view/rollup join on it)
  if (!KINDS.includes(row.kind)) throw new Error(`bad payment kind ${row.kind}`);
  return row;
}
// A reversal row for `of` (refund or chargeback): negative money, refund_cents = the positive amount.
function reversalRow(of, { external_id, kind, amountCents, at }) {
  const a = Math.abs(amountCents);
  return paymentRow({ source: of.source, external_id, kind, at, gross_cents: -a, cash_cents: -a, refund_cents: a, net_cents: -a,
    refund_of: of.id, currency: of.currency, product: of.product, product_id: of.product_id, business: of.business,
    email: of.email, is_test: of.is_test, method: of.method, is_manual: of.is_manual });
}

// ---- business tag (Jon 12-17: MacFrames deals come through Commas) ----
export function parseBusinessMap(text) {
  let m = {};
  try { m = JSON.parse(text || '{}'); } catch { m = {}; }
  return m && typeof m === 'object' && !Array.isArray(m) ? m : {};
}
// Matched on the Commas product id first, then the exact product name; anything else is 'untagged'.
export function businessFor(map, productId, productName) {
  const b = (productId != null && map[String(productId)]) || (productName && map[String(productName)]);
  return BUSINESSES.includes(b) ? b : 'untagged';
}
async function readMap(db, ws = 'jonmac') {
  const r = await db.prepare("SELECT value FROM tt_settings WHERE ws = ? AND key = 'commas_business_map'").bind(ws).first();
  return parseBusinessMap(r?.value);
}

// ---- Commas ----
// One Commas transaction (fanbasis public API, same shape trackv2_collect.commasSale reads) -> its payment row plus one
// reversal row per refund. Kind comes from the transaction's own type when it names one; otherwise 'purchase' and
// orderRows() below turns later payments of the same buyer + product into renewal / rebill. A transaction typed refund,
// chargeback or dispute is itself a reversal row (negative money, refund_of = the transaction it names, else null).
export function commasRows(t, map = {}) {
  if (t?.id == null) return [];
  const at = Date.parse(t.transaction_date);
  const paid = num(t.amount);
  if (!Number.isFinite(at) || paid == null) return [];
  const pid = String(t.product?.id || t.service?.id || '') || null;
  const product = t.product?.name || t.service?.name || CLONE_PRODUCTS[pid] || null;
  const type = String(t.type || t.payment_type || t.transaction_type || '');
  const kind = /chargeback|dispute/i.test(type) ? 'chargeback' : /refund/i.test(type) ? 'refund'
    : /upsell|order.?bump/i.test(type) ? 'upsell' : /install|rebill/i.test(type) ? 'rebill' : /renew|recurr/i.test(type) ? 'renewal' : null;
  const reversal = REVERSALS.includes(kind);
  const g = reversal ? -Math.abs(cents(paid)) : cents(paid);
  const parent = t.original_transaction_id ?? t.parent_transaction_id ?? t.parent_id ?? null;
  const base = paymentRow({ source: 'commas', external_id: String(t.id), kind: kind || 'purchase', at, product, product_id: pid,
    gross_cents: g, cash_cents: g, refund_cents: reversal ? -g : 0, net_cents: g, refund_of: reversal && parent != null ? `commas:${parent}` : null, currency: cur(t.currency),
    method: t.payment_method || t.method || null, email: lower(t.fan?.email || t.customer?.email), business: businessFor(map, pid, product),
    is_test: t.test_mode || t.is_test || t.livemode === false ? 1 : 0 });
  base.explicitKind = !!kind;
  const refunds = (!reversal && Array.isArray(t.refunds) ? t.refunds : []).map((r, i) => reversalRow(base, {
    external_id: `${t.id}:refund:${r?.id ?? i}`, kind: /chargeback|dispute/i.test(String(r?.type || r?.reason || '')) ? 'chargeback' : 'refund',
    amountCents: cents(r?.amount || 0), at: Date.parse(r?.created_at || r?.date || r?.refunded_at) || at }));
  return [base, ...refunds.filter((r) => r.refund_cents > 0)];
}

// Orders (section 7.2): per buyer email + product, the earliest payment is the purchase; later ones point at it with
// first_purchase_id and become 'rebill' (payment-plan products, e.g. "(3-Pay)") or 'renewal'. Explicit kinds stay.
// `known` = rows already in tt_payments for the source (id, email, product_id, at, first_purchase_id, refund_of).
export function orderRows(rows, known = []) {
  const first = new Map();
  const key = (r) => (r.email ? `${r.email}|${r.product_id || r.product || ''}` : null);
  const sale = (x) => !x.refund_of && !REVERSALS.includes(x.kind) && key(x);
  for (const r of [...known, ...rows].filter(sale).sort((a, b) => a.at - b.at)) {
    const k = key(r);
    if (!first.has(k)) first.set(k, r.first_purchase_id || r.id);
  }
  for (const r of rows) {
    if (!sale(r)) continue;
    const f = first.get(key(r));
    if (f && f !== r.id) {
      r.first_purchase_id = f;
      if (!r.explicitKind || r.kind === 'purchase') r.kind = PLAN_RE.test(r.product || '') ? 'rebill' : 'renewal';
    }
  }
  return rows;
}

async function fetchCommasPage(env, fetchFn, page) {
  const res = await fetchFn(`${COMMAS_API}/checkout-sessions/transactions?page=${page}&per_page=100`,
    { headers: { 'x-api-key': env.COMMAS_API_KEY, accept: 'application/json' } });
  if (res.status === 401 || res.status === 403) throw new Error('Commas refused the key');
  if (!res.ok) throw new Error(`Commas transactions HTTP ${res.status}`);
  const d = await res.json();
  return { list: d.transactions || d.data || [], more: !!(d.pagination?.has_more ?? d.has_more ?? (d.transactions || d.data || []).length >= 100) };
}

async function knownRows(db, ws, source) {
  return (await db.prepare('SELECT id, external_id, kind, email, product_id, product, at, first_purchase_id, refund_of FROM tt_payments WHERE ws = ? AND source = ?')
    .bind(ws, source).all()).results || [];
}

// Insert new rows (ON CONFLICT DO NOTHING), or upsert the money of month-level rows (`upsert` = true). Returns new rows.
async function writeRows(db, rows, known, { dryRun = false, upsert = false } = {}) {
  const have = new Set(known.map((k) => k.external_id));
  const fresh = rows.filter((r) => !have.has(r.external_id));
  const out = upsert ? rows : fresh;
  if (!dryRun && out.length) {
    const sql = `INSERT INTO tt_payments (${COLS.join(', ')}) VALUES (${COLS.map(() => '?').join(', ')}) ON CONFLICT (ws, source, external_id) `
      + (upsert ? 'DO UPDATE SET gross_cents = excluded.gross_cents, cash_cents = excluded.cash_cents, refund_cents = excluded.refund_cents, net_cents = excluded.net_cents' : 'DO NOTHING');
    await writeBatches(db, out.map((r) => db.prepare(sql).bind(...COLS.map((c) => (r[c] === undefined ? null : r[c])))));
  }
  return fresh;
}

// Called with the new rows after each write, so the identity / attribution parts (CONV-EVAL, ATTR-RECALC, stage
// "Closed sale" and timeline rows, 14.3) can plug in without touching this file: paymentHooks.push(async (env, rows) => ...).
export const paymentHooks = [];
async function runHooks(env, rows) {
  if (!rows.length) return;
  for (const h of paymentHooks) { try { await h(env, rows); } catch (e) { console.error('payment hook', String(e?.message || e).slice(0, 160)); } }
}

// full = every page (daily reconcile, back-fill); otherwise stop at the first page that brings nothing new.
export async function ingestCommas(env, { fetchFn = globalThis.fetch, full = false, dryRun = false, ws = 'jonmac' } = {}) {
  if (!env.COMMAS_API_KEY) throw new Error('no Commas key in the Worker (COMMAS_API_KEY)');
  const db = env.DB;
  const map = await readMap(db, ws);
  const known = await knownRows(db, ws, 'commas');
  const have = new Set(known.map((k) => k.external_id));
  const byId = new Map();
  let page = 1;
  for (; page <= COMMAS_PAGES; page++) {
    const { list, more } = await fetchCommasPage(env, fetchFn, page);
    let news = 0;
    for (const t of list) for (const r of commasRows(t, map)) { if (!byId.has(r.external_id)) { byId.set(r.external_id, r); if (!have.has(r.external_id)) news++; } }
    if (!more || !list.length || (!full && news === 0)) break;
  }
  const rows = orderRows([...byId.values()].map((r) => ({ ...r, ws })), known);
  rows.forEach((r) => delete r.explicitKind);
  const fresh = await writeRows(db, rows, known, { dryRun });
  if (!dryRun) await runHooks(env, fresh);
  return { items: fresh.length, counts: { seen: rows.length, new: fresh.length, untagged: fresh.filter((r) => r.business === 'untagged').length, pages: Math.min(page, COMMAS_PAGES) } };
}

// ---- Skool (Zapier rows already in the hub) ----
const SKOOL_KIND = { join: 'purchase', renewal: 'renewal', upsell: 'upsell' }; // cancel = no money (an event, not a payment)
export async function skoolRows(db, ws = 'jonmac') {
  const tr = (await db.prepare("SELECT id, kind, amount, currency, email, at FROM tr_sales WHERE source = 'skool'").all()).results || [];
  const rows = [];
  const joinDays = new Set();
  for (const s of tr) {
    const kind = SKOOL_KIND[s.kind];
    const at = Date.parse(s.at);
    if (!kind || !Number.isFinite(at)) continue;
    const g = cents(s.amount || 0);
    if (kind === 'purchase' && s.email) joinDays.add(`${lower(s.email)}|${s.at.slice(0, 10)}`);
    rows.push(paymentRow({ ws, source: 'skool', external_id: String(s.id).replace(/^skool:/, ''), kind, at, product: 'Skool membership',
      product_id: 'skool', gross_cents: g, cash_cents: g, net_cents: g, currency: cur(s.currency), email: lower(s.email), method: 'skool' }));
  }
  // skool_sales (older Zapier "New Paid Member" rows): only when tr_sales has no join for the same email that UTC day.
  const ss = (await db.prepare('SELECT id, email, amount, at FROM skool_sales').all().catch(() => ({ results: [] }))).results || [];
  for (const s of ss) {
    const at = Date.parse(s.at);
    if (!Number.isFinite(at) || (s.email && joinDays.has(`${lower(s.email)}|${s.at.slice(0, 10)}`))) continue;
    const g = cents(s.amount || 0);
    rows.push(paymentRow({ ws, source: 'skool', external_id: `zap:${s.id}`, kind: 'purchase', at, product: 'Skool membership',
      product_id: 'skool', gross_cents: g, cash_cents: g, net_cents: g, currency: 'USD', email: lower(s.email), method: 'skool' }));
  }
  // Refunds and disputes exist only per month (tr_skool_cashflow, cents, stored negative): month-level rows, no contact,
  // "Unassigned refunds (Skool)" (7.6). Posted on the 1st of the month, Vancouver day.
  const cf = (await db.prepare('SELECT ym, refunds, disputes FROM tr_skool_cashflow').all().catch(() => ({ results: [] }))).results || [];
  const month = [];
  for (const m of cf) {
    const [y, mo] = String(m.ym).split('-').map(Number);
    const at = Date.UTC(y, mo - 1, 1, 20);
    for (const [field, kind] of [['refunds', 'refund'], ['disputes', 'chargeback']]) {
      const a = Math.abs(Number(m[field]) || 0);
      if (!a) continue;
      month.push(paymentRow({ ws, source: 'skool', external_id: `cashflow:${m.ym}:${field}`, kind, at, day_local: `${m.ym}-01`,
        product: SKOOL_REFUND_PRODUCT, gross_cents: -a, cash_cents: -a, refund_cents: a, net_cents: -a, currency: 'USD', method: 'skool' }));
    }
  }
  return { rows, month };
}
export async function ingestSkool(env, { dryRun = false, ws = 'jonmac' } = {}) {
  const db = env.DB;
  const known = await knownRows(db, ws, 'skool');
  const { rows, month } = await skoolRows(db, ws);
  orderRows(rows.map((r) => Object.assign(r, { explicitKind: r.kind !== 'purchase' })), known).forEach((r) => delete r.explicitKind);
  const fresh = await writeRows(db, rows, known, { dryRun });
  const freshMonth = await writeRows(db, month, known, { dryRun, upsert: true });
  if (!dryRun) await runHooks(env, fresh);
  return { items: fresh.length + freshMonth.length, counts: { seen: rows.length, new: fresh.length, month_rows: month.length } };
}

registerJob('ING-PAY-COMMAS', { slot: '* * * * *', note: 'Commas transactions -> tt_payments (new pages only), business tag from commas_business_map',
  run: ({ env, dryRun }) => ingestCommas(env, { dryRun }) });
registerJob('ING-PAY-COMMAS-RECONCILE', { slot: '30 14 * * *', note: 'Commas daily reconcile: every page (late refunds)',
  run: ({ env, dryRun }) => ingestCommas(env, { dryRun, full: true }) });
registerJob('ING-PAY-SKOOL', { slot: '* * * * *', note: 'Skool Zapier rows (tr_sales, skool_sales) + monthly refunds -> tt_payments',
  run: ({ env, dryRun }) => ingestSkool(env, { dryRun }) });

// ---- totals (TST-17: one total per currency, never summed across currencies) ----
export function totalsByCurrency(rows) {
  const t = {};
  for (const r of rows) {
    const c = r.currency || 'USD';
    const x = (t[c] ||= { currency: c, sales: 0, gross_cents: 0, cash_cents: 0, refund_cents: 0, net_cents: 0 });
    if (!REVERSALS.includes(r.kind)) { x.sales += r.kind === 'purchase' ? 1 : 0; x.gross_cents += r.gross_cents; }
    x.cash_cents += r.cash_cents; x.refund_cents += r.refund_cents; x.net_cents += r.net_cents;
  }
  return Object.values(t).sort((a, b) => a.currency.localeCompare(b.currency));
}

// ---- API (ING-PAY-MANUAL and the Payments page) ----
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function amountCents(b) {
  if (b.amount_cents != null) { if (!Number.isInteger(b.amount_cents)) throw new HttpError(400, 'amount_cents must be a whole number'); return b.amount_cents; }
  const s = String(b.amount ?? '').replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new HttpError(400, 'Amount must look like 500 or 500.00');
  return Math.round(Number(s) * 100);
}

async function listPayments(request, env, ctx) {
  const u = new URL(request.url);
  const from = u.searchParams.get('from'), to = u.searchParams.get('to');
  if ((from && !DAY.test(from)) || (to && !DAY.test(to))) throw new HttpError(400, 'from and to are YYYY-MM-DD');
  const where = ['ws = ?', 'is_test = 0'], args = [ctx.ws];
  if (from) { where.push('day_local >= ?'); args.push(from); }
  if (to) { where.push('day_local <= ?'); args.push(to); }
  for (const k of ['business', 'source']) { const v = u.searchParams.get(k); if (v) { where.push(`${k} = ?`); args.push(v); } }
  const all = (await env.DB.prepare(`SELECT ${COLS.filter((c) => c !== 'ws').join(', ')} FROM tt_payments WHERE ${where.join(' AND ')} ORDER BY at DESC`).bind(...args).all()).results || [];
  const limit = Math.min(500, Math.max(1, Number(u.searchParams.get('limit')) || 100));
  return { totals: totalsByCurrency(all), count: all.length, payments: all.slice(0, limit) };
}

async function postPayment(request, env, ctx) {
  const b = await body(request);
  const clientId = String(b.client_id || '');
  if (!UUID.test(clientId)) throw new HttpError(400, 'client_id must be a uuid');
  const kind = b.kind || 'purchase';
  if (!KINDS.includes(kind)) throw new HttpError(400, `kind must be one of ${KINDS.join(', ')}`);
  const a = amountCents(b);
  if (a <= 0) throw new HttpError(400, 'Amount must be more than 0');
  const day = b.date || dayLocal(Date.now());
  if (!DAY.test(day)) throw new HttpError(400, 'date is YYYY-MM-DD');
  if (b.business != null && b.business !== '' && !BUSINESSES.includes(b.business)) throw new HttpError(400, `business must be one of ${BUSINESSES.join(', ')}`);
  const db = env.DB;
  const existing = await db.prepare("SELECT * FROM tt_payments WHERE ws = ? AND source = 'manual' AND external_id = ?").bind(ctx.ws, clientId).first();
  if (existing) return json({ ok: true, duplicate: true, payment: existing });
  const [y, m, d] = day.split('-').map(Number);
  const at = Date.UTC(y, m - 1, d, 20); // noon in Vancouver, so day_local is the day given
  const common = { ws: ctx.ws, source: 'manual', external_id: clientId, at, day_local: day, is_manual: 1, method: b.method ? String(b.method).slice(0, 60) : 'manual',
    currency: b.currency ? cur(b.currency) : null, product: b.product ? String(b.product).slice(0, 200) : null, email: lower(b.email), business: b.business || null };
  let row;
  if (REVERSALS.includes(kind)) {
    const of = b.refund_of && (await db.prepare('SELECT * FROM tt_payments WHERE ws = ? AND id = ?').bind(ctx.ws, String(b.refund_of)).first());
    if (!of) throw new HttpError(400, 'A refund needs refund_of = the id of the payment it reverses');
    if (common.currency && of.currency !== common.currency) throw new HttpError(400, 'A refund is in the currency of its payment');
    const back = await db.prepare('SELECT COALESCE(SUM(net_cents), 0) AS n FROM tt_payments WHERE ws = ? AND refund_of = ?').bind(ctx.ws, of.id).first();
    if (a > of.net_cents + (back?.n || 0)) throw new HttpError(400, 'A refund cannot be more than what is left of its payment');
    common.currency = of.currency;
    row = { ...reversalRow(of, { external_id: clientId, kind, amountCents: a, at }), ...common, id: `manual:${clientId}`, event_id: `manual:${clientId}`, product: of.product, business: of.business, email: of.email };
  } else {
    let first = null;
    if (b.first_purchase_id) {
      first = await db.prepare('SELECT id FROM tt_payments WHERE ws = ? AND id = ?').bind(ctx.ws, String(b.first_purchase_id)).first();
      if (!first) throw new HttpError(400, 'first_purchase_id not found');
    }
    row = paymentRow({ ...common, currency: common.currency || 'USD', kind, gross_cents: a, cash_cents: a, net_cents: a, first_purchase_id: first?.id || null });
  }
  await writeRows(db, [row], []);
  await runHooks(env, [row]);
  return json({ ok: true, payment: row }, 201);
}

// Commas products with no business tag, for the team to map (14.3, TST-18).
async function listUntagged(request, env, ctx) {
  const { results } = await env.DB.prepare(`SELECT product_id, product, currency, COUNT(*) AS payments, SUM(gross_cents) AS gross_cents, MAX(day_local) AS last_day
    FROM tt_payments WHERE ws = ? AND source = 'commas' AND business = 'untagged' AND refund_of IS NULL GROUP BY product_id, product, currency ORDER BY payments DESC`).bind(ctx.ws).all();
  return { untagged: results || [] };
}
async function getMap(request, env, ctx) { return { map: await readMap(env.DB, ctx.ws), businesses: BUSINESSES }; }
// Owner/admin: replace the map, then re-tag this workspace's Commas rows from it.
async function putMap(request, env, ctx) {
  const b = await body(request);
  const map = b?.map;
  if (!map || typeof map !== 'object' || Array.isArray(map)) throw new HttpError(400, 'Send { map: { product: business } }');
  for (const [k, v] of Object.entries(map)) if (!k || !BUSINESSES.includes(v)) throw new HttpError(400, `"${k}": business must be one of ${BUSINESSES.join(', ')}`);
  const db = env.DB;
  await db.prepare("INSERT INTO tt_settings (ws, key, value, updated_at) VALUES (?, 'commas_business_map', ?, ?) ON CONFLICT (ws, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at")
    .bind(ctx.ws, JSON.stringify(map), Date.now()).run();
  const rows = (await db.prepare("SELECT id, product_id, product, business FROM tt_payments WHERE ws = ? AND source = 'commas'").bind(ctx.ws).all()).results || [];
  const changes = rows.map((r) => [r, businessFor(map, r.product_id, r.product)]).filter(([r, nb]) => nb !== r.business);
  await writeBatches(db, changes.map(([r, nb]) => db.prepare('UPDATE tt_payments SET business = ? WHERE id = ?').bind(nb, r.id)));
  return { ok: true, map, retagged: changes.length };
}

export const PAY_ROUTES = [
  { method: 'GET', path: '/payments', auth: 'R', handler: listPayments },
  { method: 'POST', path: '/payments', auth: 'W', handler: postPayment },
  { method: 'GET', path: '/payments/untagged', auth: 'R', handler: listUntagged },
  { method: 'GET', path: '/payments/business-map', auth: 'R', handler: getMap },
  { method: 'PUT', path: '/payments/business-map', auth: 'OA', handler: putMap },
];

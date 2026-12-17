// Callix / traffic, part attr: attribution (TDD v3 section 7). Pure model functions + recalcPerson() for ATTR-RECALC.
// P1a thin slice: Last click and First click credits, Linear rows (used only for traced %, 6.9 / PQ-6).
// Order credits are frozen (7.2, fault 2): an order = COALESCE(first_purchase_id, id); its weights per model are written ONCE
// to tt_order_credits at the order's first payment and never rewritten. Later payments copy them; recalc only refreshes labels.
import { writeBatches } from './jobs.js';
import { hasTable } from './time.js';
import { REVERSALS } from './payments.js';

export const MODELS = ['last_click', 'first_click', 'linear', 'time_decay', 'u_shaped'];
export const P1A_MODELS = ['last_click', 'first_click', 'linear'];
export const PENDING_MODELS = { scientific: 'Definition pending', depreciation: 'Definition pending' }; // Q16: no rows
export const NO_TOUCH = 'none';
export const NO_TOUCH_LABEL = 'No tracked clicks';
export const CLICK_JOIN_MS = 30 * 60e3; // a click and the session it lands in within 30 min are one touch (7.1)
const DAY_MS = 86400e3;

// ---- pure: models (7.3) ----
// touches: [{ id, at }] any order; convAt: conversion time (ms). Only touches at or before convAt count.
// Returns [{ id, weight }] summing to 1; n = 0 -> [{ id: 'none', weight: 1 }].
export function modelWeights(model, touches, convAt, { halfLifeDays = 7 } = {}) {
  const t = touches.filter((x) => x.at != null && x.at <= convAt).sort((a, b) => a.at - b.at || String(a.id).localeCompare(String(b.id)));
  const n = t.length;
  if (!n) return [{ id: NO_TOUCH, weight: 1 }];
  let w;
  switch (model) {
    case 'last_click': w = t.map((_, i) => (i === n - 1 ? 1 : 0)); break;
    case 'first_click': w = t.map((_, i) => (i === 0 ? 1 : 0)); break;
    case 'linear': w = t.map(() => 1 / n); break;
    case 'time_decay': {
      const raw = t.map((x) => 2 ** (-(convAt - x.at) / (halfLifeDays * DAY_MS)));
      const s = raw.reduce((a, b) => a + b, 0);
      w = raw.map((r) => r / s);
      break;
    }
    case 'u_shaped':
      if (n === 1) w = [1];
      else if (n === 2) w = [0.5, 0.5];
      else w = t.map((_, i) => (i === 0 || i === n - 1 ? 0.4 : 0.2 / (n - 2)));
      break;
    default: throw new Error(`unknown model ${model}`);
  }
  // one row per touch id (a touch appears once); drop zero weights for last/first click
  return t.map((x, i) => ({ id: x.id, weight: w[i] })).filter((r) => r.weight > 0);
}

// Split integer cents by weights so the parts sum exactly to total (largest remainder).
export function allocateCents(total, weights) {
  const tot = Math.round(Number(total) || 0);
  const sign = tot < 0 ? -1 : 1;
  const abs = Math.abs(tot);
  const raw = weights.map((w) => w * abs);
  const base = raw.map(Math.floor);
  let left = abs - base.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - base[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0 && k < order.length; k++, left--) base[order[k][1]] += 1;
  return base.map((c) => c * sign);
}

export const orderIdOf = (p) => p.first_purchase_id || p.id;

// ---- pure: touches (7.1) ----
export const OUR_HOSTS = ['jonmac.ai', 'macframes.io', 'viralview.io', 'homeguidepress.com'];
export const EXCLUDED_HOSTS = ['commas.io', 'stripe.com', 'whop.com', 'accounts.google.com', 'paypal.com']; // checkout / login (Our default)
const hostIn = (h, list) => !!h && list.some((d) => h === d || h.endsWith(`.${d}`));

export function isTouchSession(s, { ourHosts = OUR_HOSTS, excluded = EXCLUDED_HOSTS } = {}) {
  if (!s || s.is_bot || s.team || s.is_test) return false;
  if (s.is_touch) return true;
  if (s.click_id || s.cx || s.link_id) return true;
  if (['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'].some((k) => s[k])) return true;
  const rh = (s.referrer_host || '').toLowerCase().replace(/^www\./, '');
  return !!rh && !hostIn(rh, ourHosts) && !hostIn(rh, excluded);
}

const CLICK_PLATFORM = { fbclid: 'meta', gclid: 'google', gbraid: 'google', wbraid: 'google', ttclid: 'tiktok', msclkid: 'microsoft', li_fat_id: 'linkedin', twclid: 'x' };
const SOURCE_PLATFORM = [[/^(facebook|fb|ig|instagram|meta|an|msg)$/, 'meta'], [/^(google|adwords)$/, 'google'], [/^(youtube|yt)$/, 'youtube'], [/^tiktok$/, 'tiktok']];
function params(url) {
  try { return new URL(url, 'https://x.invalid').searchParams; } catch { return new URLSearchParams(); }
}

// Label cache for a touch (7.1, 7.5): tt_session_class row when the rules part has run, else the touch's own UTMs /
// Meta template ids (utm_id, tt_adset_id, tt_ad_id). An organic video link (tt_links.piece_id) resolves at Ad level
// as ad_id 'piece:<piece_id>' so traced % (6.9) counts it.
export function touchLabels({ session = null, click = null, link = null, cls = null }) {
  const src = session || {};
  const url = session ? session.landing_url : click?.dest_url;
  const q = params(url || '');
  const utm = (k) => src[k] ?? link?.[k] ?? q.get(k) ?? null;
  const source = cls?.source ?? utm('utm_source') ?? (src.referrer_host || null);
  let platform = cls?.platform ?? (src.click_id_kind ? CLICK_PLATFORM[src.click_id_kind] || src.click_id_kind : null);
  if (!platform && source) platform = SOURCE_PLATFORM.find(([re]) => re.test(String(source).toLowerCase()))?.[1] ?? null;
  if (!platform && link?.piece_id) platform = 'youtube';
  const channel = cls?.channel ?? utm('utm_medium') ?? (src.click_id ? 'paid' : src.referrer_host ? 'referral' : null);
  const pieceAd = link?.piece_id ? `piece:${link.piece_id}` : null;
  return {
    platform, channel, source,
    campaign_id: q.get('utm_id') ?? null,
    adset_id: q.get('tt_adset_id') ?? null,
    ad_id: q.get('tt_ad_id') ?? pieceAd,
    creative_key: null,
  };
}

// Join clicks to their landing session (7.1): click.session_id, same cx, or same visitor + link within 30 min.
// Returns touches [{ id, at, day_local, kind, labels, confidence }]; unjoined clicks get id 'clk:<tt_clicks.id>'.
export function buildTouches({ sessions = [], clicks = [], links = new Map(), classes = new Map(), opts = {} }) {
  const touchSessions = sessions.filter((s) => isTouchSession(s, opts));
  const byId = new Map(touchSessions.map((s) => [s.id, s]));
  const touches = [];
  const linkOfSession = new Map();
  for (const c of clicks) {
    if (c.is_bot || c.team || c.is_test) continue;
    let s = c.session_id ? byId.get(c.session_id) : null;
    if (!s && c.cx) s = touchSessions.find((x) => x.cx && x.cx === c.cx);
    if (!s && c.visitor_id) s = sessions.find((x) => x.visitor_id === c.visitor_id && x.started_at >= c.at && x.started_at - c.at <= CLICK_JOIN_MS && (!c.link_id || !x.link_id || x.link_id === c.link_id));
    if (s) {
      if (!byId.has(s.id) && !s.is_bot && !s.team && !s.is_test) { byId.set(s.id, s); touchSessions.push(s); }
      if (c.link_id && !linkOfSession.has(s.id)) linkOfSession.set(s.id, c.link_id);
      continue;
    }
    const link = c.link_id ? links.get(c.link_id) : null;
    touches.push({ id: `clk:${c.id}`, at: c.at, day_local: c.day_local, kind: 'click', labels: touchLabels({ click: c, link }), confidence: c.confidence || 'high' });
  }
  for (const s of touchSessions) {
    const link = links.get(s.link_id || linkOfSession.get(s.id)) || null;
    touches.push({ id: s.id, at: s.started_at, day_local: s.day_local, kind: 'session', labels: touchLabels({ session: s, link, cls: classes.get(s.id) }), confidence: s.confidence || 'high' });
  }
  return touches.sort((a, b) => a.at - b.at || String(a.id).localeCompare(String(b.id)));
}

// Rows for one conversion from frozen weights (pure). weights: [{ model, touch_session_id, weight }].
export function creditRows({ ws, personId, conv, weights, touchMap, nowMs }) {
  const rows = [];
  const byModel = new Map();
  for (const w of weights) { if (!byModel.has(w.model)) byModel.set(w.model, []); byModel.get(w.model).push(w); }
  for (const [model, list] of byModel) {
    const cents = allocateCents(conv.value_cents, list.map((x) => x.weight));
    list.forEach((w, i) => {
      const t = touchMap.get(w.touch_session_id);
      const none = w.touch_session_id === NO_TOUCH;
      const lab = none ? { source: NO_TOUCH_LABEL } : (t?.labels || {});
      rows.push({
        ws, conversion_id: conv.id, conversion_kind: conv.kind, model, touch_session_id: w.touch_session_id, person_id: personId,
        touch_at: t?.at ?? null, touch_day_local: t?.day_local ?? null, conv_at: conv.at, conv_day_local: conv.day_local, weight: w.weight,
        platform: lab.platform ?? null, channel: lab.channel ?? null, source: lab.source ?? null,
        campaign_id: lab.campaign_id ?? null, adset_id: lab.adset_id ?? null, ad_id: lab.ad_id ?? null, creative_key: lab.creative_key ?? null,
        value_cents: cents[i], confidence: none ? null : (t?.confidence || 'high'), computed_at: nowMs,
      });
    });
  }
  return rows;
}

// Traced (6.9): a sale is traced when its linear rows hold at least one ad_id.
export const isTraced = (linearRows) => linearRows.some((r) => r.model === 'linear' && r.ad_id != null);

// ---- D1 ----
const SALE_KINDS = ['purchase', 'renewal', 'upsell', 'rebill', 'refund', 'chargeback'];
const inList = (n) => Array(n).fill('?').join(', ');

export async function loadTouches(db, personId) {
  const vis = (await db.prepare('SELECT id FROM tt_visitors WHERE person_id = ?').bind(personId).all()).results.map((r) => r.id);
  const sessions = (await db.prepare('SELECT * FROM tt_sessions WHERE person_id = ?').bind(personId).all()).results;
  const seen = new Set(sessions.map((s) => s.id));
  const clicks = [];
  for (let i = 0; i < vis.length; i += 90) { // D1: at most 100 bound parameters per statement
    const part = vis.slice(i, i + 90);
    for (const s of (await db.prepare(`SELECT * FROM tt_sessions WHERE visitor_id IN (${inList(part.length)})`).bind(...part).all()).results) if (!seen.has(s.id)) { seen.add(s.id); sessions.push(s); }
    clicks.push(...(await db.prepare(`SELECT * FROM tt_clicks WHERE visitor_id IN (${inList(part.length)})`).bind(...part).all()).results);
  }
  const linkIds = [...new Set([...sessions.map((s) => s.link_id), ...clicks.map((c) => c.link_id)].filter(Boolean))];
  const links = new Map();
  for (let i = 0; i < linkIds.length; i += 90) {
    const part = linkIds.slice(i, i + 90);
    for (const l of (await db.prepare(`SELECT * FROM tt_links WHERE id IN (${inList(part.length)})`).bind(...part).all()).results) links.set(l.id, l);
  }
  const classes = new Map();
  if (sessions.length && (await hasTable(db, 'tt_session_class'))) {
    const ids = sessions.map((s) => s.id);
    for (let i = 0; i < ids.length; i += 90) {
      const part = ids.slice(i, i + 90);
      for (const c of (await db.prepare(`SELECT * FROM tt_session_class WHERE session_id IN (${inList(part.length)})`).bind(...part).all()).results) classes.set(c.session_id, c);
    }
  }
  return buildTouches({ sessions, clicks, links, classes });
}

// ATTR-RECALC for one person: every sale row gets tt_credits rows on its order's frozen weights.
// Returns { conversions, rows, frozen } (frozen = new tt_order_credits rows). dryRun: computes, writes nothing.
export async function recalcPerson(db, personId, { nowMs = Date.now(), models = P1A_MODELS, dryRun = false } = {}) {
  const pays = (await db.prepare(`SELECT * FROM tt_payments WHERE person_id = ? AND is_test = 0 AND kind IN (${inList(SALE_KINDS.length)}) ORDER BY at, id`)
    .bind(personId, ...SALE_KINDS).all()).results;
  if (!pays.length) return { conversions: 0, rows: 0, frozen: 0 };
  const touches = await loadTouches(db, personId);
  const touchMap = new Map(touches.map((t) => [t.id, t]));
  const byId = new Map(pays.map((p) => [p.id, p]));
  const orderCache = new Map();
  const stmts = [];
  let rowsN = 0;
  let frozenN = 0;
  for (const p of pays) {
    if (REVERSALS.includes(p.kind) && !p.refund_of) continue; // names no original: an unassigned refund in the views, never its own order
    let orderId = orderIdOf(p);
    if (p.refund_of) {
      const orig = byId.get(p.refund_of) || (await db.prepare('SELECT id, first_purchase_id FROM tt_payments WHERE id = ?').bind(p.refund_of).first());
      if (orig) orderId = orderIdOf(orig);
      else if (REVERSALS.includes(p.kind)) continue; // its original was never imported: an unassigned refund too
    }
    const ws = p.ws || 'jonmac';
    let weights = orderCache.get(orderId);
    if (!weights) {
      weights = (await db.prepare('SELECT model, touch_session_id, weight FROM tt_order_credits WHERE ws = ? AND order_id = ?').bind(ws, orderId).all()).results;
      const have = new Set(weights.map((w) => w.model));
      const missing = models.filter((m) => !have.has(m));
      if (missing.length) {
        // freeze at the order's first payment: touches at or before that payment only
        const first = byId.get(orderId) || (await db.prepare('SELECT id, at FROM tt_payments WHERE id = ?').bind(orderId).first()) || p;
        for (const m of missing) {
          for (const w of modelWeights(m, touches, first.at)) {
            weights.push({ model: m, touch_session_id: w.id, weight: w.weight });
            frozenN++;
            stmts.push(db.prepare('INSERT OR IGNORE INTO tt_order_credits (ws, order_id, model, touch_session_id, weight, frozen_at) VALUES (?, ?, ?, ?, ?, ?)')
              .bind(ws, orderId, m, w.id, w.weight, nowMs));
          }
        }
      }
      orderCache.set(orderId, weights);
    }
    const conv = { id: p.event_id || p.id, kind: 'purchase', at: p.at, day_local: p.day_local, value_cents: p.net_cents };
    const rows = creditRows({ ws, personId, conv, weights: weights.filter((w) => models.includes(w.model)), touchMap, nowMs });
    rowsN += rows.length;
    for (const r of rows) {
      const cols = Object.keys(r);
      const upd = cols.filter((c) => !['ws', 'conversion_id', 'model', 'touch_session_id'].includes(c));
      stmts.push(db.prepare(`INSERT INTO tt_credits (${cols.join(', ')}) VALUES (${inList(cols.length)})
        ON CONFLICT (ws, conversion_id, model, touch_session_id) DO UPDATE SET ${upd.map((c) => `${c} = excluded.${c}`).join(', ')}`).bind(...cols.map((c) => r[c])));
    }
  }
  if (!dryRun) await writeBatches(db, stmts);
  return { conversions: pays.length, rows: rowsN, frozen: frozenN };
}

// Hooks for other parts: a new payment (pay part) and a finished RULES-APPLY (rules part).
export async function onNewPayment(db, paymentId, opts = {}) {
  const p = await db.prepare('SELECT person_id FROM tt_payments WHERE id = ?').bind(paymentId).first();
  return p?.person_id ? recalcPerson(db, p.person_id, opts) : { conversions: 0, rows: 0, frozen: 0 };
}
export async function afterRulesApply(db) { // next ATTR-RECALC run starts a full pass: labels refresh, weights stay frozen
  await db.prepare("UPDATE tr_collectors SET cursor = NULL WHERE name = 'ATTR-RECALC'").run();
}

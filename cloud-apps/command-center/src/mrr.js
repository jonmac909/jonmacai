// Track Overview MRR cards (t_268f8deb22f14300): Skool MRR (AI Income Lab) and Viral View MRR (Commas).
// MRR = what paying, renewing subscriptions bring in a month. Yearly plans count as price / 12.
// "30 days ago" is rebuilt from the same rows (join, cancel and end dates), so no snapshot table is needed.
const DAY = 864e5;
const cents = (v) => Math.round((Number(v) || 0) * 100);
const ms = (v) => { const t = Date.parse(v || ''); return Number.isFinite(t) ? t : NaN; };

// ---- Commas (Viral View org) ----
// One Commas subscriber row ({ product: { price }, subscription: { status, payment_frequency, created_at, cancelled_at,
// completion_date } }) as monthly cents, or 0 when it is not paying and renewing at atMs.
// Renewing at atMs: started by then, not cancelled by then, and (status active, or its paid period ran past atMs).
export function commasMonthlyCents(row, atMs) {
  const s = row?.subscription || {};
  if (s.service_type !== 'subscription') return 0; // one-time sales (Elevate) are not recurring
  const start = ms(s.created_at);
  if (!Number.isFinite(start) || start > atMs) return 0;
  const cancel = ms(s.cancelled_at);
  if (Number.isFinite(cancel) && cancel <= atMs) return 0;
  if (s.status !== 'active' && !(ms(s.completion_date) > atMs) && !(cancel > atMs)) return 0; // cancelled after atMs = was live then
  const price = cents(row?.product?.price);
  const days = Number(s.payment_frequency) || 0;
  if (price <= 0 || days <= 0) return 0;
  return days >= 360 ? Math.round(price / 12) : Math.round(price * 30 / days); // 30 days = 1 month, 365 = 12
}

export function commasMrr(rows, nowMs) {
  const list = Array.isArray(rows) ? rows : [];
  const sum = (at) => list.reduce((n, r) => n + commasMonthlyCents(r, at), 0);
  const active = list.filter((r) => commasMonthlyCents(r, nowMs) > 0).length;
  return { mrr_cents: sum(nowMs), prev_cents: sum(nowMs - 30 * DAY), active };
}

const COMMAS = 'https://www.fanbasis.com/public-api/subscribers';
const COMMAS_PAGES = 20;
// Read only: GET subscribers, every page, 8 seconds per page at most.
export async function commasSubscribers(key, fetchFn = globalThis.fetch) {
  const rows = [];
  for (let page = 1; page <= COMMAS_PAGES; page++) {
    const res = await fetchFn(`${COMMAS}?page=${page}&per_page=100`, { headers: { 'x-api-key': key, accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Commas subscribers HTTP ${res.status}`);
    const d = (await res.json())?.data || {};
    rows.push(...(Array.isArray(d.subscribers) ? d.subscribers : []));
    if (!d.pagination?.has_more) return rows;
  }
  throw new Error(`Commas subscribers over ${COMMAS_PAGES} pages`);
}

// ---- Skool (AI Income Lab) ----
// Skool does not share each member's plan, so the plan is read from what they paid: the first payment (the join
// amount, or lifetime value when no join was recorded). A whole number of $9 payments = the $9 monthly plan (a join
// first seen late holds several months); any other amount is a tier price, and $60 or more is a yearly plan (/ 12).
export const SKOOL_BASE_CENTS = 900;
export const SKOOL_YEARLY_FROM_CENTS = 6000;
export function skoolPlanCents(m) {
  const ltv = Math.round(Number(m?.ltv_cents) || 0);
  if (ltv <= 0) return 0; // free member
  const first = m.first_cents > 0 ? Math.round(m.first_cents) : ltv;
  if (first % SKOOL_BASE_CENTS === 0) return SKOOL_BASE_CENTS;
  return first >= SKOOL_YEARLY_FROM_CENTS ? Math.round(first / 12) : first;
}
// Paying and renewing at atMs: joined by then, and still on the roster without a cancel at that time.
// Now: status active (cancelling members are leaving, so they are out). Earlier: cancelling counts until its cancel
// date, churned until it was removed (no date = left out, the roster did not record when).
export function skoolPayingAt(m, atMs) {
  if (!(Number(m?.ltv_cents) > 0)) return false;
  const joined = ms(m.approved_at);
  if (!Number.isFinite(joined) || joined > atMs) return false;
  if (m.status === 'active') return true;
  if (m.status === 'cancelling') return ms(m.cancelled_at) > atMs;
  if (m.status === 'churned') return ms(m.removed_at) > atMs;
  return false;
}
export function skoolMrr(members, nowMs) {
  const list = Array.isArray(members) ? members : [];
  const sum = (at) => list.reduce((n, m) => n + (skoolPayingAt(m, at) ? skoolPlanCents(m) : 0), 0);
  return {
    mrr_cents: sum(nowMs), prev_cents: sum(nowMs - 30 * DAY),
    active: list.filter((m) => skoolPayingAt(m, nowMs)).length,
    cancelling: list.filter((m) => m.status === 'cancelling' && Number(m.ltv_cents) > 0).length,
  };
}
export async function skoolMembers(db) {
  // Paying members (lifetime value above 0) plus each one's latest recorded first payment, from the roster collector.
  const r = await db.prepare(`SELECT m.member_id, m.status, m.approved_at, m.cancelled_at, m.removed_at, m.ltv_cents, m.joined_from,
      (SELECT CAST(ROUND(s.amount * 100) AS INTEGER) FROM tr_sales s WHERE s.source = 'skool' AND s.kind = 'join' AND s.amount > 0
        AND substr(s.id, 1, length('skool:' || m.member_id || ':join:')) = 'skool:' || m.member_id || ':join:' ORDER BY s.at DESC, s.id DESC LIMIT 1) AS first_cents,
      (SELECT s.id FROM tr_sales s WHERE s.source = 'skool' AND s.kind = 'join' AND s.amount > 0
        AND substr(s.id, 1, length('skool:' || m.member_id || ':join:')) = 'skool:' || m.member_id || ':join:' ORDER BY s.at DESC, s.id DESC LIMIT 1) AS first_id
    FROM tr_skool_members m WHERE m.ltv_cents > 0`).all();
  return r.results || [];
}

// ---- the endpoint: GET /dashboard/api/track2/mrr ----
const card = (r, note) => ({ ok: true, mrr: r.mrr_cents / 100, prev: r.prev_cents / 100, change: (r.mrr_cents - r.prev_cents) / 100, active: r.active, ...(r.cancelling != null ? { cancelling: r.cancelling } : {}), note });
const fail = (error) => ({ ok: false, error });

// The Viral View card is kept 10 minutes per Worker instance, so Overview does not wait on Commas every load.
const VIRAL_TTL = 10 * 60e3;
let viralMemo = null; // { at, value }
export const clearMrrMemo = () => { viralMemo = null; };
async function viralCard(env, nowMs, fetchFn) {
  if (!env.COMMAS_API_KEY) return fail('No Commas key');
  if (viralMemo && nowMs - viralMemo.at >= 0 && nowMs - viralMemo.at < VIRAL_TTL) return viralMemo.value;
  try {
    const value = card(commasMrr(await commasSubscribers(env.COMMAS_API_KEY, fetchFn), nowMs), 'Active Commas subscriptions at list price');
    viralMemo = { at: nowMs, value };
    return value;
  } catch (err) {
    console.error('mrr commas', err.message);
    return fail('Commas unavailable');
  }
}

export async function mrrView(env, nowMs = Date.now(), fetchFn = globalThis.fetch) {
  const [skool, viral] = await Promise.all([
    skoolMembers(env.DB).then((m) => card(skoolMrr(m, nowMs), 'Plan read from what each member paid'))
      .catch((err) => { console.error('mrr skool', err.message); return fail('Skool data unavailable'); }),
    viralCard(env, nowMs, fetchFn),
  ]);
  return { ok: true, at: new Date(nowMs).toISOString(), skool, viral };
}

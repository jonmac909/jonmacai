// Skool cash for a Track date range (t_4e68c68a24c444f7), the same way Skool's Cashflow page adds it up:
// every subscription payment in the range (new joins and renewals) minus Skool's fees. Track's sales list holds only
// new members' first payments, so it missed renewals of members who joined in earlier months.
// Skool shares each member's lifetime value, not each payment, so the payments are rebuilt from it: the first payment
// is the plan price, lifetime value / price = how many were made, one per month (yearly for $60 or more) from the
// join date. A count that could not fit by today (or by the date they left) is a single payment on the join date.
// Affiliate payouts are not on Skool's members list, so they are not taken off here.
import { SKOOL_BASE_CENTS, SKOOL_YEARLY_FROM_CENTS } from './mrr.js';

export const SKOOL_FEE_RATE = 0.029; // Skool's card fee: 2.9% + 30 cents per payment
export const SKOOL_FEE_FIXED_CENTS = 30;
export const skoolFeeCents = (cents) => Math.round(cents * SKOOL_FEE_RATE) + SKOOL_FEE_FIXED_CENTS;

const ms = (s) => (s ? Date.parse(s) : NaN);
// Same day next month(s); a day past the month's end lands on its last day (Jan 31 -> Feb 28), like card billing.
export function addMonths(atMs, n) {
  const d = new Date(atMs);
  const y = d.getUTCFullYear(), m = d.getUTCMonth() + n;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(d.getUTCDate(), last), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds());
}

const leftAt = (m, nowMs) => (m.status === 'churned' && Number.isFinite(ms(m.removed_at)) ? Math.min(ms(m.removed_at), nowMs) : nowMs);

// The member's first payment in cents. Old first-sight code (before 2026-12) stored a member's whole lifetime value as the
// join amount, so a $9 member first seen after 3 months has a $27 join row. Read-side only (stored rows never change):
// a stored join of several $9 (above $9, under the yearly $60), no more than the lifetime value, which is itself whole $9s,
// with every monthly $9 payment fitting by today (or by the date they left), is read as one $9 payment.
export function skoolFirstCents(m, nowMs) {
  const ltv = Math.round(Number(m?.ltv_cents) || 0);
  const stored = Number(m?.first_cents) > 0 ? Math.round(m.first_cents) : 0;
  if (!stored) return 0;
  const joined = ms(m?.approved_at);
  const lumped = stored > SKOOL_BASE_CENTS && stored % SKOOL_BASE_CENTS === 0 && stored < SKOOL_YEARLY_FROM_CENTS
    && ltv > 0 && ltv % SKOOL_BASE_CENTS === 0 && stored <= ltv
    && Number.isFinite(joined) && addMonths(joined, ltv / SKOOL_BASE_CENTS - 1) <= leftAt(m, nowMs);
  return lumped ? SKOOL_BASE_CENTS : stored;
}

// tr_sales ids of join rows that hold a lumped total (skoolFirstCents reads them as $9). m.first_id = that join row's id
// (skoolMembers). Track's sales queries read these rows as $9, so the renewals rebuilt from the lifetime value are not
// counted twice.
export function lumpedJoinIds(members, nowMs) {
  const out = [];
  for (const m of Array.isArray(members) ? members : []) {
    if (!m?.first_id || !(Number(m.first_cents) > 0)) continue;
    if (skoolFirstCents(m, nowMs) !== Math.round(m.first_cents)) out.push(String(m.first_id));
  }
  return out;
}

// One member's payments: [{ at (ms), cents, renewal }]. m: { ltv_cents, approved_at, status, removed_at, first_cents }.
export function skoolPayments(m, nowMs) {
  const ltv = Math.round(Number(m?.ltv_cents) || 0);
  const joined = ms(m?.approved_at);
  if (ltv <= 0 || !Number.isFinite(joined)) return [];
  const firstCents = skoolFirstCents(m, nowMs);
  const first = firstCents > 0 ? firstCents : ltv % SKOOL_BASE_CENTS === 0 ? SKOOL_BASE_CENTS : ltv;
  const n = ltv % first === 0 ? ltv / first : 0;
  const step = first >= SKOOL_YEARLY_FROM_CENTS ? 12 : 1;
  const left = leftAt(m, nowMs);
  if (n < 1 || addMonths(joined, (n - 1) * step) > left) return [{ at: joined, cents: ltv, renewal: false }];
  return Array.from({ length: n }, (_, k) => ({ at: addMonths(joined, k * step), cents: first, renewal: k > 0 }));
}

// Totals for payments in [fromMs, toMs). fromMs null = all time. Cents in, dollars out.
export function skoolCash(members, fromMs, toMs, nowMs) {
  const t = { payments: 0, joins: 0, renewals: 0, subs: 0, fees: 0 };
  for (const m of Array.isArray(members) ? members : []) {
    for (const p of skoolPayments(m, nowMs)) {
      if ((fromMs != null && p.at < fromMs) || p.at >= toMs) continue;
      t.payments++; t[p.renewal ? 'renewals' : 'joins']++;
      t.subs += p.cents; t.fees += skoolFeeCents(p.cents);
    }
  }
  return { ok: true, payments: t.payments, joins: t.joins, renewals: t.renewals, subs: t.subs / 100, fees: t.fees / 100, net: (t.subs - t.fees) / 100 };
}

const RENEWAL_ID_RE = /^skool:([^:]+):renewal:(\d+)$/;
const RENEWAL_MATCH_MS = 10 * 864e5; // same billing cycle even when recorded late (e.g. Dec 1 vs Nov 30)

// Renewals implied by tr_skool_members LTV (skoolPayments) in [fromMs, toMs) that have no matching renewal row in
// tr_sales (e.g. renewals before the collector's first run on 2026-11-30). Read-time & backfill share this exact rule,
// so Track totals, Recent sales and Skool cash always agree and never double-count a recorded renewal.
export function missingSkoolRenewals(members, recordedRenewals, fromMs, toMs, nowMs) {
  const byMember = new Map();
  for (const r of Array.isArray(recordedRenewals) ? recordedRenewals : []) {
    const m = RENEWAL_ID_RE.exec(String(r?.id || ''));
    if (!m) continue;
    const mid = m[1], endCents = Number(m[2]);
    const amtCents = Math.round((Number(r.amount) || 0) * 100);
    const startCents = amtCents > 0 ? endCents - amtCents : endCents - 1;
    const atMs = ms(r.at);
    let list = byMember.get(mid);
    if (!list) byMember.set(mid, list = []);
    list.push({ startCents, endCents, atMs });
  }
  const out = [];
  for (const m of Array.isArray(members) ? members : []) {
    const mid = String(m?.member_id || '');
    if (!mid) continue;
    const seen = byMember.get(mid) || [];
    let cum = 0;
    for (const p of skoolPayments(m, nowMs)) {
      cum += p.cents;
      if (!p.renewal) continue;
      if ((fromMs != null && p.at < fromMs) || (toMs != null && p.at >= toMs)) continue;
      const covered = seen.some((s) =>
        (cum > s.startCents && cum <= s.endCents) ||
        (Number.isFinite(s.atMs) && Math.abs(s.atMs - p.at) <= RENEWAL_MATCH_MS));
      if (covered) continue;
      out.push({
        id: `skool:${mid}:renewal:${cum}`,
        member_id: mid,
        source: 'skool',
        kind: 'renewal',
        amount: p.cents / 100,
        currency: 'USD',
        at: new Date(p.at).toISOString(),
        joined_from: m.joined_from || null,
        matched_piece: null,
        location: null,
      });
    }
  }
  out.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}

// ---- Skool's own Cashflow numbers ------------------------------------------------------------------------------
// Skool's admin Cashflow chart (Analytics > MRR > Cashflow) is read by the skool_cashflow collector from Skool's API,
// with the same sign-in token as the members list, and kept one row a month in tr_skool_cashflow (migration 0053).
// It has what the members list lacks: affiliate payouts, real fees, refunds and disputes. Cents in D1, dollars out.
export const SKOOL_GROUP_ID = '7bc04a645e4a48668e07795eba88f089'; // AI Income Lab (skool.com/jonmac)
export const CASHFLOW_FIELDS = ['one_time', 'year', 'month', 'affiliates', 'fees', 'refunds', 'disputes', 'net'];
export const cashflowUrl = (groupId = SKOOL_GROUP_ID, token = '') =>
  `https://api2.skool.com/groups/${groupId}/analytics-v2?${new URLSearchParams({ chart: 'mrr_cashflow', ...(token ? { token } : {}) })}`;

// Skool's answer -> [{ ym: 'YYYY-MM', one_time, year, ..., net (cents) }]. null = not the chart we asked for.
export function parseCashflow(body) {
  const items = body?.data?.chart_data?.items;
  if (!Array.isArray(items)) return null;
  const cents = (v) => Math.round((Number(v) || 0) * 100);
  return items.filter((r) => /^\d{4}-\d{2}-01$/.test(String(r?.date || '')))
    .map((r) => ({ ym: r.date.slice(0, 7), ...Object.fromEntries(CASHFLOW_FIELDS.map((k) => [k, cents(r[k])])) }));
}

// Skool's figures for a Track range, when the range is whole calendar months (the last one may run to today) and Skool has
// a row for each. Otherwise null, and the card falls back to the estimate above. rg: { from, to } as YYYY-MM-DD; today too.
export function skoolCashflowFor(rows, rg, today) {
  if (!rg?.from || !rg?.to || !rg.from.endsWith('-01')) return null;
  const last = (ym) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).toISOString().slice(0, 10);
  const endYm = rg.to.slice(0, 7);
  if (rg.to !== last(endYm) && !(today && rg.to >= today)) return null;
  const byMonth = new Map((rows || []).map((r) => [r.ym, r]));
  const t = Object.fromEntries(CASHFLOW_FIELDS.map((k) => [k, 0]));
  let months = 0, updated = null;
  const next = (ym) => new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 1)).toISOString().slice(0, 7);
  for (let ym = rg.from.slice(0, 7); ym <= endYm; ym = next(ym)) {
    const r = byMonth.get(ym);
    if (!r) return null;
    for (const k of CASHFLOW_FIELDS) t[k] += Number(r[k]) || 0;
    months++;
    if (r.updated_at && (!updated || r.updated_at > updated)) updated = r.updated_at;
  }
  const d = (c) => c / 100;
  return { ok: true, source: 'skool', months, one_time: d(t.one_time), annual: d(t.year), monthly: d(t.month), subs: d(t.year + t.month),
    affiliates: d(t.affiliates), fees: d(t.fees), refunds: d(t.refunds), disputes: d(t.disputes), net: d(t.net), updated_at: updated };
}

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

// One member's payments: [{ at (ms), cents, renewal }]. m: { ltv_cents, approved_at, status, removed_at, first_cents }.
export function skoolPayments(m, nowMs) {
  const ltv = Math.round(Number(m?.ltv_cents) || 0);
  const joined = ms(m?.approved_at);
  if (ltv <= 0 || !Number.isFinite(joined)) return [];
  const first = m.first_cents > 0 ? Math.round(m.first_cents) : ltv % SKOOL_BASE_CENTS === 0 ? SKOOL_BASE_CENTS : ltv;
  const n = ltv % first === 0 ? ltv / first : 0;
  const step = first >= SKOOL_YEARLY_FROM_CENTS ? 12 : 1;
  const left = m.status === 'churned' && Number.isFinite(ms(m.removed_at)) ? Math.min(ms(m.removed_at), nowMs) : nowMs;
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

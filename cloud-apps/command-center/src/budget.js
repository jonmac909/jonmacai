// Budget page and 09:00 brief (card t_13a6d327341447f0): Business and Personal spend for This week, Last 7 days and This
// month against fixed budgets, with each period's transactions biggest first. One calculation for both readers, served at
// GET /dashboard/api/v1/budget. Rows come from MoneyClaw's dashboard summary (snapshot 'moneyclaw', key budgetTransactions:
// { date YYYY-MM-DD Vancouver, merchant, amount positive spend, category, group 'business'|'personal', pending }).
// Travel is left out. Days are America/Vancouver (card t_d9e3779c39794c8f): This week = Monday to today, Last 7 days =
// the 7 days ending today, This month = the 1st of this month to today. Weekly budget = monthly x 12 / 52.
import { vanYmd } from './periods.js';

export const weeklyOf = (monthly) => Math.round((monthly * 12) / 52);
export const BUDGETS = {
  business: { thisweek: weeklyOf(3000), week: weeklyOf(3000), month: 3000 },
  personal: { thisweek: weeklyOf(7500), week: weeklyOf(7500), month: 7500 },
};
export const TRAVEL = ['Business Travel', 'Hotel/Accommodation', 'Flights', 'Car Rental', 'Travel Activities', 'Travel Misc'];
const TRAVEL_SET = new Set(TRAVEL.map((c) => c.toLowerCase()));
export const isTravel = (category) => TRAVEL_SET.has(String(category || '').trim().toLowerCase());

const addDays = (ymd, n) => new Date(Date.parse(`${ymd}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const daysInMonth = (ymd) => new Date(Date.UTC(Number(ymd.slice(0, 4)), Number(ymd.slice(5, 7)), 0)).getUTCDate();
const cents = (n) => Math.round(n * 100) / 100;

const mondayOf = (ymd) => addDays(ymd, -((new Date(`${ymd}T12:00:00Z`).getUTCDay() + 6) % 7));
export function windows(today) {
  return {
    thisweek: { label: 'This week', from: mondayOf(today), to: today },
    week: { label: 'Last 7 days', from: addDays(today, -6), to: today },
    month: { label: 'This month', from: `${today.slice(0, 8)}01`, to: today },
  };
}

function clean(r) {
  if (!r || typeof r !== 'object') return null;
  const group = String(r.group || '').toLowerCase();
  const amount = Number(r.amount);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(r.date)) || !BUDGETS[group] || !Number.isFinite(amount)) return null;
  return { date: r.date, merchant: String(r.merchant || ''), amount, category: String(r.category || ''), group, pending: !!r.pending };
}

// Fallback when the summary has no budgetTransactions: MoneyClaw's own period totals (Travel included, its own windows).
function feedTotal(expenses, group, key) {
  const p = expenses?.[group]?.[key];
  if (!p) return null;
  const n = typeof p.total === 'number' ? p.total : Number.isFinite(Number(p.totalCents)) ? Number(p.totalCents) / 100 : null;
  return n == null ? null : cents(n);
}

// MoneyClaw's own Budget page view (summary.budgetSimple = its /api/budget-simple, card t_9a6930f719354c07): the same
// numbers, Travel switch block (withTravel) and per-category rows its /budget page shows, so #budget needs no MoneyClaw
// sign-in. Its windows: Yesterday, the 7 days ending yesterday, the 1st to yesterday. Card colour = over budget or not.
const LABELS = { yesterday: 'Yesterday', thisweek: 'This week', week: 'Last 7 days', month: 'This month' };
const txns = (list) => (Array.isArray(list) ? list : []).map(({ date, merchant, amount, category, line, pending, currency, account }) => ({ date, merchant, amount, category, line, pending: !!pending, currency, ...(account ? { account } : {}) }));
// Past months (budgetMonths) store one list, withTravel.txns; the no-Travel list is that list without the Travel line.
const noTravel = (list) => (Array.isArray(list) ? list : []).filter((t) => t?.line !== 'Travel');
function fromSimple(simple, summary) {
  const groups = {};
  for (const g of simple.groups || []) {
    if (!BUDGETS[g?.key]) continue;
    const periods = {};
    for (const key of ['yesterday', 'week', 'month']) {
      const s = g.periods?.[key] || {};
      const w = s.withTravel || {};
      const p = {
        label: LABELS[key], from: s.startDate, to: s.endDate, budget: s.budget, spent: s.spent, over: !!s.over, green: !s.over,
        count: s.count, transactions: txns(Array.isArray(s.txns) ? s.txns : noTravel(w.txns)), categories: Array.isArray(s.categories) ? s.categories : [], excludedTravel: s.excludedTravel ?? 0,
        withTravel: { spent: w.spent, over: !!w.over, green: !w.over, count: w.count, transactions: txns(w.txns), categories: Array.isArray(w.categories) ? w.categories : [] },
      };
      if (key === 'month') {
        Object.assign(p, { onTrack: !!s.onTrack, paceBudget: s.paceBudget, daysGone: s.daysGone, daysInMonth: s.daysInMonth });
        p.withTravel.onTrack = !!w.onTrack;
      }
      periods[key] = p;
    }
    groups[g.key] = { label: g.label || (g.key === 'business' ? 'Business' : 'Personal'), periods };
  }
  if (!groups.business || !groups.personal) return null;
  const m = groups.business.periods.month;
  return {
    source: 'moneyclaw', today: simple.today, month: simple.month, tz: 'America/Vancouver', daysElapsed: m.daysGone, daysInMonth: m.daysInMonth,
    transactionsLoaded: true, note: '', asOf: summary?.asOf || null, latestPostedDate: simple.latestPostedDate || null, excluded: TRAVEL, groups,
  };
}

// Months the summary holds, newest first: this month (budgetSimple) and the past ones (budgetMonths, card t_9f5156f3507742d6).
const YM = /^\d{4}-\d{2}$/;
export function budgetMonths(summary, nowMs = Date.now()) {
  const cur = summary?.budgetSimple ? vanYmd(nowMs).slice(0, 7) : null;
  const all = [cur, summary?.budgetSimple?.month, ...Object.keys(summary?.budgetMonths || {})].filter((m) => YM.test(m || ''));
  return [...new Set(all)].sort().reverse();
}
const monthName = (ym) => new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 15)).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

// summary: the stored MoneyClaw dashboard summary (parsed JSON). nowMs: the instant to count from.
// month: 'YYYY-MM' of a past month (jonmac.ai/jacq's month picker): MoneyClaw's own view of that whole month from
// summary.budgetMonths, null when the summary does not hold it. No month (or this month): the view below.
// Every view lists the months it can show (months).
export function budgetView(summary, nowMs = Date.now(), month = null) {
  const cur = vanYmd(nowMs).slice(0, 7);
  if (month && month !== cur) {
    const past = month === summary?.budgetSimple?.month ? summary.budgetSimple : summary?.budgetMonths?.[month];
    const v = past && typeof past === 'object' && past.month === month ? fromSimple(past, summary) : null;
    if (!v) return null;
    for (const g of Object.values(v.groups)) g.periods.month.label = monthName(month);
    return { ...v, months: budgetMonths(summary, nowMs) };
  }
  return { ...currentView(summary, nowMs), yesterday: yesterdayView(summary, nowMs), months: budgetMonths(summary, nowMs) };
}

// Yesterday card (card t_717b58cc8aed49db): the daily RBC import's "Yesterday" line, per group: the charges dated
// yesterday in Kelowna, posted and pending, Travel left out, from the same rows as the cards. Numbers only once today's
// import is in (summary.rbcImportDate, set by the refresh after it); before that imported is false ("No import yet").
// Each group also carries its rows (transactions), the list the card's panel shows.
export function yesterdayView(summary, nowMs = Date.now()) {
  const today = vanYmd(nowMs);
  const date = addDays(today, -1);
  const out = { label: 'Yesterday', date, imported: summary?.rbcImportDate === today, groups: null };
  if (!out.imported) return out;
  const simple = ['business', 'personal'].every((k) => summary?.budgetSimple?.groups?.some?.((g) => g?.key === k));
  const groups = {};
  for (const g of ['personal', 'business']) {
    const rows = simple
      ? pool(summary, g).txns.filter((t) => t.date === date && t.line !== TRAVEL_LINE)
      : (Array.isArray(summary?.budgetTransactions) ? summary.budgetTransactions : []).map(clean).filter((r) => r && r.group === g && r.date === date && !isTravel(r.category));
    groups[g] = { label: g === 'business' ? 'Business' : 'Personal', spent: cents(rows.reduce((s, t) => s + Number(t.amount || 0), 0)), count: rows.length, transactions: txns(rows) };
  }
  return { ...out, groups };
}

// Today's view from MoneyClaw's summary, counted here so every window ends today in Kelowna (MoneyClaw's own windows end
// yesterday, so on the 1st its "This month" was last month). Charges: the month lists (budgetSimple, budgetMonths) for
// the days they cover, then budgetSimple's week/yesterday lists, then budgetTransactions for the days nothing else covers.
// Line budgets come from the month lists (full monthly, fixed or yearly amounts).
const TRAVEL_LINE = 'Travel';
function pool(summary, key) {
  const simple = summary.budgetSimple;
  const out = [];
  const covered = [];
  const isCovered = (d) => covered.some(([a, z]) => d >= a && d <= z);
  const take = (s, all) => {
    if (!s?.startDate || !s?.endDate) return;
    const list = Array.isArray(s.withTravel?.txns) ? s.withTravel.txns : Array.isArray(s.txns) ? s.txns : [];
    for (const t of list) if (t && (all || !isCovered(t.date)) && t.date >= s.startDate && t.date <= s.endDate) out.push(t);
    covered.push([s.startDate, s.endDate]);
  };
  const grp = (src) => (Array.isArray(src?.groups) ? src.groups.find((g) => g?.key === key) : null);
  const months = [simple, ...Object.values(summary.budgetMonths || {})].map((m) => grp(m)?.periods?.month).filter(Boolean);
  const seen = new Set();
  for (const m of months) { if (seen.has(m.startDate)) continue; seen.add(m.startDate); take(m, false); }
  for (const k of ['week', 'yesterday']) take(grp(simple)?.periods?.[k], false);
  const lineBy = new Map();
  for (const t of out) if (t.line) { lineBy.set(`m:${t.merchant}`, t.line); if (!lineBy.has(`c:${t.category}`)) lineBy.set(`c:${t.category}`, t.line); }
  const raw = Array.isArray(summary.budgetTransactions) ? summary.budgetTransactions.map(clean).filter((r) => r && r.group === key) : [];
  for (const r of raw) {
    if (isCovered(r.date)) continue;
    const line = (key === 'business' && isTravel(r.category)) ? TRAVEL_LINE : lineBy.get(`m:${r.merchant}`) || lineBy.get(`c:${r.category}`) || r.category;
    out.push({ date: r.date, merchant: r.merchant, amount: r.amount, category: r.category, line, pending: r.pending });
  }
  const defs = new Map();
  const m0 = months[0];
  for (const c of [...(m0?.categories || []), ...(m0?.withTravel?.categories || [])]) if (c?.name && !defs.has(c.name)) defs.set(c.name, c);
  return { txns: out, defs, monthBudget: Number(m0?.budget) };
}

const RANK = (c) => (c.over ? 0 : c.budget == null ? 1 : 2);
function lines(list, defs, weekly, withTravel) {
  const spent = new Map();
  const count = new Map();
  for (const [name] of defs) if (withTravel || name !== TRAVEL_LINE) { spent.set(name, 0); count.set(name, 0); }
  for (const t of list) { spent.set(t.line, (spent.get(t.line) || 0) + t.amount); count.set(t.line, (count.get(t.line) || 0) + 1); }
  return [...spent].map(([name, s]) => {
    const d = defs.get(name);
    const full = d?.budget == null ? null : Number(d.budget);
    const basis = d?.basis ?? null;
    const budget = full == null ? null : weekly && basis !== 'yearly' ? cents((full * 12) / 52) : full;
    const over = full == null ? false : basis === 'prorated' ? s > budget + 0.004 : s > full + 0.004;
    return { name, spent: cents(s), budget, basis, ...(d?.type ? { type: d.type } : {}), ...(d?.due ? { due: d.due } : {}), ...(weekly && budget != null && basis !== 'yearly' ? { per: 'week' } : {}), over, count: count.get(name) || 0 };
  }).sort((a, z) => RANK(a) - RANK(z) || (RANK(a) === 0 ? (z.spent - z.budget) - (a.spent - a.budget) : z.spent - a.spent) || a.name.localeCompare(z.name));
}

function liveView(summary, today) {
  const simple = summary.budgetSimple;
  const win = windows(today);
  const daysGone = Number(today.slice(8, 10));
  const dim = daysInMonth(today);
  const groups = {};
  for (const g of ['business', 'personal']) {
    const { txns: all, defs, monthBudget } = pool(summary, g);
    const month = Number.isFinite(monthBudget) && monthBudget > 0 ? monthBudget : BUDGETS[g].month;
    const periods = {};
    for (const [key, w] of Object.entries(win)) {
      const weekly = key !== 'month';
      const budget = weekly ? weeklyOf(month) : month;
      const inWin = all.filter((t) => t.date >= w.from && t.date <= w.to);
      const noTr = inWin.filter((t) => t.line !== TRAVEL_LINE);
      const sum = (l) => cents(l.reduce((s, t) => s + Number(t.amount || 0), 0));
      const spent = sum(noTr);
      const spentT = sum(inWin);
      const p = {
        label: w.label, from: w.from, to: w.to, budget, spent, over: spent > budget, green: spent <= budget, count: noTr.length,
        transactions: txns(noTr), categories: lines(noTr, defs, weekly, false), excludedTravel: cents(spentT - spent),
        withTravel: { spent: spentT, over: spentT > budget, green: spentT <= budget, count: inWin.length, transactions: txns(inWin), categories: lines(inWin, defs, weekly, true) },
      };
      if (key === 'month') {
        const paceBudget = Math.round((budget * daysGone) / dim);
        Object.assign(p, { onTrack: spent <= paceBudget, paceBudget, daysGone, daysInMonth: dim });
        p.withTravel.onTrack = spentT <= paceBudget;
      }
      periods[key] = p;
    }
    const sg = (simple.groups || []).find((x) => x?.key === g);
    groups[g] = { label: sg?.label || (g === 'business' ? 'Business' : 'Personal'), periods };
  }
  return {
    source: 'moneyclaw', today, month: today.slice(0, 7), tz: 'America/Vancouver', daysElapsed: daysGone, daysInMonth: dim,
    transactionsLoaded: true, note: '', asOf: summary?.asOf || null, latestPostedDate: simple.latestPostedDate || null, excluded: TRAVEL, groups,
  };
}

function currentView(summary, nowMs) {
  const today = vanYmd(nowMs);
  if (['business', 'personal'].every((k) => summary?.budgetSimple?.groups?.some?.((g) => g?.key === k))) {
    return liveView(summary, today);
  }
  const win = windows(today);
  const raw = Array.isArray(summary?.budgetTransactions) ? summary.budgetTransactions : null;
  const rows = raw ? raw.map(clean).filter((r) => r && !isTravel(r.category)) : null;
  const elapsed = Number(today.slice(8, 10));
  const dim = daysInMonth(today);
  const groups = {};
  for (const g of ['business', 'personal']) {
    const periods = {};
    for (const [key, w] of Object.entries(win)) {
      const budget = BUDGETS[g][key];
      let spent;
      let transactions = null;
      if (rows) {
        transactions = rows.filter((r) => r.group === g && r.date >= w.from && r.date <= w.to)
          .sort((a, b) => b.amount - a.amount || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
          .map(({ date, merchant, amount, category, pending }) => ({ date, merchant, amount, category, pending }));
        spent = cents(transactions.reduce((s, r) => s + r.amount, 0));
      } else {
        spent = feedTotal(summary?.expenses, g, key);
      }
      const p = { label: w.label, from: w.from, to: w.to, budget, spent, over: spent == null ? null : spent > budget, transactions };
      if (key === 'month') {
        p.projected = spent == null ? null : cents((spent / elapsed) * dim);
        p.onTrack = spent == null ? null : p.projected <= budget;
        p.green = p.onTrack;
      } else {
        p.green = spent == null ? null : !p.over;
      }
      periods[key] = p;
    }
    groups[g] = { label: g === 'business' ? 'Business' : 'Personal', periods };
  }
  return {
    today, tz: 'America/Vancouver', daysElapsed: elapsed, daysInMonth: dim,
    transactionsLoaded: !!rows,
    note: rows ? '' : 'transactions not loaded yet',
    asOf: summary?.asOf || null,
    excluded: TRAVEL,
    groups,
  };
}

// Budget page (cards t_13a6d327341447f0, t_9a6930f719354c07): src/budget.js calculation, its API, and the page (public/d3/js/budget.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { budgetView, BUDGETS, isTravel, windows, weeklyOf } from '../src/budget.js';
import { renderBudget, budgetClick } from '../public/d3/js/budget.js';
import { isMcPage } from '../public/d3/js/moneyclaw.js';

const NOW = Date.parse('2026-11-21T19:00:00Z'); // Vancouver 2026-11-21, midday
const T = (date, merchant, amount, category, group, pending = false) => ({ date, merchant, amount, category, group, pending });
const ROWS = [
  T('2026-11-20', 'SAMPLE Adobe', 60, 'Software', 'business'),
  T('2026-11-20', 'SAMPLE Hotel Vancouver', 900, 'Business Travel', 'business'), // Travel: never counted
  T('2026-11-20', 'SAMPLE Costco', 300, 'Groceries', 'personal'), // personal yesterday over 247
  T('2026-11-20', 'SAMPLE Air Canada', 700, 'Flights', 'personal'), // Travel
  T('2026-11-16', 'SAMPLE AWS', 400, 'Software', 'business'),
  T('2026-11-14', 'SAMPLE Mic', 120, 'Equipment', 'business'),
  T('2026-11-13', 'SAMPLE Old', 999, 'Equipment', 'business'), // before the 7 days, still this month
  T('2026-11-21', 'SAMPLE Today Lunch', 25, 'Meals', 'business', true), // today: month only
  T('2026-10-31', 'SAMPLE October', 5000, 'Software', 'business'), // last month: nowhere
  T('2026-11-05', 'SAMPLE Rent', 3200, 'Housing', 'personal'),
];

test('windows: this week Monday to today, the 7 days ending today, the 1st to today (t_d9e3779c39794c8f)', () => {
  assert.deepEqual(windows('2026-11-21'), {
    thisweek: { label: 'This week', from: '2026-11-16', to: '2026-11-21' },
    week: { label: 'Last 7 days', from: '2026-11-15', to: '2026-11-21' },
    month: { label: 'This month', from: '2026-11-01', to: '2026-11-21' },
  });
  assert.deepEqual(windows('2026-11-30').thisweek, { label: 'This week', from: '2026-11-30', to: '2026-11-30' }); // Monday
  assert.deepEqual(windows('2026-12-06').thisweek, { label: 'This week', from: '2026-11-30', to: '2026-12-06' }); // Sunday
  assert.deepEqual(windows('2026-03-01').week, { label: 'Last 7 days', from: '2026-02-23', to: '2026-03-01' });
});

test('weekly budget = monthly x 12 / 52, no daily budget left', () => {
  assert.equal(weeklyOf(3000), 692);
  assert.equal(weeklyOf(7500), 1731);
  assert.deepEqual(BUDGETS, { business: { thisweek: 692, week: 692, month: 3000 }, personal: { thisweek: 1731, week: 1731, month: 7500 } });
});

// Planted fault (Jon 12-01 "its Dec now why is it showing Nov?"): on Dec 1 Kelowna, This month must be December.
test('Dec 1 Kelowna: This month is Dec 1 - Dec 1, This week Nov 30 - Dec 1, even with MoneyClaw still on November', () => {
  const now = Date.parse('2026-12-01T18:00:00Z'); // 10:00 Dec 1 in Kelowna
  const s = { budgetSimple: { ...SIMPLE, today: '2026-12-01', month: '2026-11' }, budgetTransactions: [T('2026-12-01', 'SAMPLE Dropbox', 278.45, 'Software', 'business'), T('2026-11-30', 'SAMPLE Fuel', 50, 'Fuel', 'business')] };
  const b = budgetView(s, now);
  const m = b.groups.business.periods.month;
  assert.deepEqual([b.month, m.from, m.to, m.spent, m.daysGone, m.daysInMonth], ['2026-12', '2026-12-01', '2026-12-01', 278.45, 1, 31]);
  const w = b.groups.business.periods.thisweek;
  assert.deepEqual([w.label, w.from, w.to, w.spent, w.budget], ['This week', '2026-11-30', '2026-12-01', 328.45, 692]);
  assert.equal(b.groups.personal.periods.thisweek.budget, 1731);
  assert.equal(b.groups.business.periods.week.to, '2026-12-01');
  assert.equal(budgetView(s, now, '2026-11').groups.business.periods.month.label, 'November 2026'); // November is a past month now
});

test('six numbers, Travel excluded, biggest first, over budget is red', () => {
  const b = budgetView({ budgetTransactions: ROWS }, NOW);
  assert.equal(b.today, '2026-11-21');
  assert.equal(b.transactionsLoaded, true);
  const bz = b.groups.business.periods;
  const pz = b.groups.personal.periods;
  assert.equal(bz.thisweek.spent, 485);
  assert.equal(bz.thisweek.green, true);
  assert.equal(bz.week.spent, 485);
  assert.deepEqual(bz.week.transactions.map((t) => t.merchant), ['SAMPLE AWS', 'SAMPLE Adobe', 'SAMPLE Today Lunch']); // biggest first
  assert.equal(bz.week.green, true);
  assert.equal(bz.month.spent, 1604);
  assert.equal(pz.thisweek.spent, 300);
  assert.equal(pz.thisweek.over, false);
  assert.equal(pz.thisweek.green, true);
  assert.equal(pz.month.spent, 3500);
  for (const g of Object.values(b.groups)) for (const p of Object.values(g.periods)) assert.ok(!p.transactions.some((t) => isTravel(t.category)), 'Travel row leaked');
  assert.equal(isTravel('hotel/accommodation'), true);
  assert.equal(isTravel('Software'), false);
});

test('on track for month: month-to-date / days elapsed * days in month <= budget', () => {
  // 21 of 30 days: 2100 projects to 3000 exactly (on track), 2101 does not, even though both are under 3000 so far.
  const at = (amt) => budgetView({ budgetTransactions: [T('2026-11-02', 'SAMPLE x', amt, 'Software', 'business')] }, NOW).groups.business.periods.month;
  assert.equal(at(2100).onTrack, true);
  assert.equal(at(2100).projected, 3000);
  assert.equal(at(2100).green, true);
  assert.equal(at(2101).onTrack, false);
  assert.equal(at(2101).over, false);
  assert.equal(at(2101).green, false);
});

test('Vancouver day edges: an evening there is still that day, though UTC has moved on', () => {
  const rows = { budgetTransactions: [T('2026-11-20', 'SAMPLE late', 50, 'Software', 'business'), T('2026-11-19', 'SAMPLE before', 10, 'Software', 'business')] };
  const late = budgetView(rows, Date.parse('2026-11-21T06:30:00Z')); // 22:30 or 23:30 on Nov 20 in Vancouver
  assert.equal(late.today, '2026-11-20');
  assert.equal(late.groups.business.periods.thisweek.spent, 60);
  const early = budgetView(rows, Date.parse('2026-11-21T08:30:00Z')); // 00:30 or 01:30 on Nov 21 in Vancouver
  assert.equal(early.today, '2026-11-21');
  assert.equal(early.groups.business.periods.thisweek.spent, 60);
  const firstOfMonth = budgetView({ budgetTransactions: [T('2026-11-30', 'SAMPLE', 40, 'Software', 'business')] }, Date.parse('2026-12-01T19:00:00Z'));
  assert.equal(firstOfMonth.groups.business.periods.month.spent, 0); // Nov 30 is not December
  assert.equal(firstOfMonth.groups.business.periods.thisweek.spent, 40);
});

test('no budgetTransactions: MoneyClaw totals where it has them, lists say not loaded', () => {
  const b = budgetView({ expenses: { business: { yesterday: { total: 12 }, week: { totalCents: 80000 } }, personal: {} } }, NOW);
  assert.equal(b.transactionsLoaded, false);
  assert.equal(b.note, 'transactions not loaded yet');
  assert.equal(b.groups.business.periods.thisweek.spent, null);
  assert.equal(b.groups.business.periods.week.spent, 800);
  assert.equal(b.groups.business.periods.week.green, false);
  assert.equal(b.groups.business.periods.month.spent, null);
  assert.equal(b.groups.business.periods.month.green, null);
  assert.equal(b.groups.personal.periods.week.transactions, null);
  assert.equal(budgetView(null, NOW).groups.personal.periods.month.spent, null);
  const html = renderBudget(null, { ok: true, budget: b }, { bgOpen: { g: 'business', k: 'week', view: 'cats', line: null } });
  assert.match(html, /Transactions not loaded yet\./);
});

// MoneyClaw's /api/budget-simple shape (summary.budgetSimple): what its /budget page draws.
const cat = (name, spent, budget, over, count, basis = 'prorated') => ({ name, spent, budget, basis: budget == null ? null : basis, over, count });
const tx = (merchant, amount, category, line, date = '2026-11-20') => ({ date, merchant, amount, category, line, pending: false, currency: 'CAD' });
const SP = (period, startDate, endDate, budget, spent, txns, categories, wt, month) => ({
  period, startDate, endDate, spent, budget, over: spent > budget, count: txns.length, excludedTravel: wt.spent - spent, txns, categories,
  withTravel: { spent: wt.spent, over: wt.spent > budget, count: wt.txns.length, txns: wt.txns, categories: wt.categories, ...(month ? { onTrack: wt.onTrack } : {}) },
  ...(month || {}),
});
const AWS = tx('SAMPLE AWS', 400, 'Software', 'Software', '2026-11-16');
const HOTEL = tx('SAMPLE Hotel Lisbon', 900, 'Business Travel', 'Travel');
const SIMPLE = {
  today: '2026-11-21', month: '2026-11', latestPostedDate: '2026-11-20',
  groups: [
    { key: 'business', label: 'Business', periods: {
      yesterday: SP('yesterday', '2026-11-20', '2026-11-20', 99, 0, [], [cat('Software', 0, 100, false, 0)], { spent: 900, txns: [HOTEL], categories: [cat('Travel', 900, 69.43, true, 1)] }),
      week: SP('week', '2026-11-14', '2026-11-20', 692, 400, [AWS], [cat('Software', 400, 700, false, 1)], { spent: 1300, txns: [HOTEL, AWS], categories: [cat('Travel', 900, 486, true, 1), cat('Software', 400, 700, false, 1)] }),
      month: SP('month', '2026-11-01', '2026-11-20', 3000, 2100, [tx('SAMPLE Old', 1700, 'Equipment', 'Equipment', '2026-11-03'), AWS], [cat('Equipment', 1700, null, false, 1), cat('Software', 400, 2000, false, 1)],
        { spent: 3000, txns: [tx('SAMPLE Old', 1700, 'Equipment', 'Equipment', '2026-11-03'), HOTEL, AWS], categories: [cat('Travel', 900, 1388.67, false, 1)], onTrack: false },
        { paceBudget: 2000, daysGone: 20, daysInMonth: 30, onTrack: false }),
    } },
    { key: 'personal', label: 'Personal', periods: {
      yesterday: SP('yesterday', '2026-11-20', '2026-11-20', 247, 300, [tx('SAMPLE Costco', 300, 'Groceries', 'Groceries')], [cat('Groceries', 300, 40, true, 1)], { spent: 300, txns: [tx('SAMPLE Costco', 300, 'Groceries', 'Groceries')], categories: [cat('Groceries', 300, 40, true, 1)] }),
      week: SP('week', '2026-11-14', '2026-11-20', 1731, 300, [tx('SAMPLE Costco', 300, 'Groceries', 'Groceries')], [], { spent: 300, txns: [tx('SAMPLE Costco', 300, 'Groceries', 'Groceries')], categories: [] }),
      month: SP('month', '2026-11-01', '2026-11-20', 7500, 3500, [tx('SAMPLE Rent', 3200, 'Housing', 'Rent', '2026-11-05'), tx('SAMPLE Costco', 300, 'Groceries', 'Groceries')], [cat('Rent', 3200, 3200, false, 1, 'fixed')],
        { spent: 3500, txns: [tx('SAMPLE Rent', 3200, 'Housing', 'Rent', '2026-11-05'), tx('SAMPLE Costco', 300, 'Groceries', 'Groceries')], categories: [] }, { paceBudget: 5000, daysGone: 20, daysInMonth: 30, onTrack: true }),
    } },
  ],
};

test('budgetSimple from MoneyClaw: its charges and line budgets, windows counted to today, Travel block and categories kept', () => {
  const b = budgetView({ budgetSimple: SIMPLE, budgetTransactions: ROWS, asOf: '2026-11-21' }, NOW);
  assert.equal(b.source, 'moneyclaw');
  assert.equal(b.transactionsLoaded, true);
  const bm = b.groups.business.periods.month;
  assert.deepEqual([bm.label, bm.from, bm.to, bm.spent, bm.budget, bm.over, bm.green, bm.onTrack, bm.paceBudget], ['This month', '2026-11-01', '2026-11-21', 2125, 3000, false, true, false, 2100]); // + today's 25 lunch
  assert.deepEqual([bm.withTravel.spent, bm.withTravel.onTrack], [3025, false]);
  assert.equal(b.groups.business.periods.week.spent, 425);
  assert.equal(b.groups.business.periods.week.withTravel.spent, 1325);
  assert.equal(b.groups.personal.periods.thisweek.spent, 300);
  const sw = b.groups.business.periods.thisweek.categories.find((c) => c.name === 'Software');
  assert.deepEqual([sw.spent, sw.budget, sw.per, sw.over], [400, 461.54, 'week', false]); // 2000 a month -> 461.54 a week
  const rent = b.groups.personal.periods.thisweek.categories.find((c) => c.name === 'Rent');
  assert.deepEqual([rent.budget, rent.basis, rent.per], [738.46, 'fixed', 'week']);
  assert.equal(b.groups.business.periods.week.transactions[0].line, 'Software');
  // Brief fields still there (brief_page.py budget_card reads label, spent, budget, green, onTrack).
  for (const g of ['business', 'personal']) for (const k of ['thisweek', 'week', 'month']) {
    const p = b.groups[g].periods[k];
    for (const f of ['label', 'spent', 'budget', 'green']) assert.ok(p[f] !== undefined, `${g}.${k}.${f}`);
  }
  assert.equal(budgetView({ budgetSimple: { groups: [] }, budgetTransactions: ROWS }, NOW).groups.business.periods.week.spent, 485); // broken block: rows only
});

test('page: 2 rows x 3 cards, Travel switch both ways, categories then transactions, no MoneyClaw frame or sign-in', () => {
  const data = { ok: true, budget: budgetView({ budgetSimple: SIMPLE }, NOW) };
  const off = renderBudget(null, data, { bgTravel: false });
  assert.equal((off.match(/data-bgopen=/g) || []).length, 8); // 2 rows x 3 + the 2 Yesterday cards (t_717b58cc8aed49db)
  assert.match(off, /<h2>Business<\/h2>[\s\S]*<h2>Personal<\/h2>/);
  assert.match(off, /class="bgc ok" data-bgopen="business\/week">[\s\S]*?\$400</);
  assert.match(off, /class="bgc ok" data-bgopen="personal\/thisweek">\s*<small>This week/);
  // The Business and Personal rows stay This week / Last 7 days / This month (t_d9e3779c39794c8f); only the separate
  // Yesterday card (t_717b58cc8aed49db) says Yesterday.
  assert.doesNotMatch(off.replace(/<section class="bgrow bgy">[\s\S]*?<\/section>/, ''), /Yesterday|yesterday/);
  assert.match(off, /this week, last 7 days, this month/);
  assert.match(off, /On track<i>on pace: \$2,100 of \$3,000 by today/);
  assert.doesNotMatch(off, /budget for \d+ of \d+ days|a day|\/day/); // no daily figure (Jon 12-01)
  assert.match(off, /role="switch" aria-checked="false" data-bgtravel="1"[\s\S]*Travel not counted/);
  assert.match(off, /href="https:\/\/moneyclaw\.jonmac\.ai\/budget\/"[^>]*>Open in MoneyClaw/);
  assert.doesNotMatch(off, /<iframe|Signed out of MoneyClaw|Sign in to MoneyClaw|Hotel Lisbon/);
  // Travel on: travel counted, business week turns red at 1,300.
  const ui = { bgTravel: false, bgOpen: null };
  const ev = (attrs) => ({ target: { closest: (sel) => { const k = sel.slice(1, -1).replace(/^data-/, ''); return attrs[k] !== undefined ? { dataset: Object.fromEntries(Object.entries(attrs).map(([a, v]) => [a.replace(/^bg/, 'bg'), v])), tagName: 'BUTTON' } : null; } } });
  assert.equal(budgetClick(ev({ bgtravel: '1' }), ui), true);
  assert.equal(ui.bgTravel, true);
  const on = renderBudget(null, data, ui);
  assert.match(on, /aria-checked="true"[\s\S]*Travel counted/);
  assert.match(on, /class="bgc bad" data-bgopen="business\/week">[\s\S]*?\$1,300/);
  assert.equal(budgetClick(ev({ bgtravel: '1' }), ui), true);
  assert.equal(ui.bgTravel, false);
  // Tap a card: categories first, then one category's transactions, then all of them.
  budgetClick({ target: { closest: (sel) => (sel === '[data-bgopen]' ? { dataset: { bgopen: 'business/week' } } : null) } }, ui);
  assert.deepEqual(ui.bgOpen, { g: 'business', k: 'week', view: 'cats', line: null });
  const cats = renderBudget(null, data, ui);
  assert.match(cats, /class="bgd"[\s\S]*Business · Last 7 days[\s\S]*All 1 transaction[\s\S]*data-bgcat="Software"[\s\S]*\$400\.00[\s\S]*\$461\.54 a week/);
  ui.bgTravel = true;
  assert.match(renderBudget(null, data, ui), /All 2 transactions[\s\S]*data-bgcat="Travel"[\s\S]*bgcat ok" data-bgcat="Software"/);
  budgetClick({ target: { closest: (sel) => (sel === '[data-bgcat]' ? { dataset: { bgcat: 'Travel' } } : null) } }, ui);
  const line = renderBudget(null, data, ui);
  assert.match(line, /Business · Last 7 days · Travel[\s\S]*SAMPLE Hotel Lisbon[\s\S]*\$900\.00/);
  assert.doesNotMatch(line, /SAMPLE AWS/);
  assert.match(line, /data-bgback="1"/);
  budgetClick({ target: { closest: (sel) => (sel === '[data-bgclose]' ? { tagName: 'BUTTON' } : null) } }, ui);
  assert.equal(ui.bgOpen, null);
  // The app draws it natively and reads the dashboard API (dash sign-in only).
  const app = readFileSync(new URL('../public/d3/js/app.js', import.meta.url), 'utf8');
  assert.match(app, /getJson\('\/dashboard\/api\/v1\/budget'\)/);
  assert.match(app, /renderBudget\(S\.d2, S\.budget, S\.ui\)/);
  assert.equal(isMcPage('budget'), false); // not a MoneyClaw frame
  assert.equal(isMcPage('expenses'), true);
  const css = readFileSync(new URL('../public/d3/css/d3.css', import.meta.url), 'utf8');
  assert.match(css, /\.d3 \.bgdl\{overflow-y:auto/); // category list scrolls on a phone
  // Escape closes the panel (before the Home-only keys), and the 60 s reload does not redraw an open panel.
  const esc0 = app.indexOf("if (e.key === 'Escape' && S.ui.bgOpen && page() === 'budget')");
  assert.ok(esc0 > 0 && esc0 < app.indexOf("if (page() !== 'home') return;", app.indexOf("document.addEventListener('keydown'")), 'Escape for Budget runs before the Home-only return');
  assert.match(app, /if \(page\(\) === 'budget' && S\.ui\.bgOpen\) return;[^\n]*\n  render\(\);\n\}/);
  // A tap inside the panel (not a button) does not close it; the backdrop itself does.
  ui.bgOpen = { g: 'business', k: 'week', view: 'cats', line: null };
  const backdrop = { tagName: 'DIV' };
  assert.equal(budgetClick({ target: { closest: (sel) => (sel === '[data-bgclose]' ? backdrop : null) } }, ui), false);
  assert.ok(ui.bgOpen);
  assert.equal(budgetClick({ target: Object.assign(backdrop, { closest: (sel) => (sel === '[data-bgclose]' ? backdrop : null) }) }, ui), true);
  assert.equal(ui.bgOpen, null);
});

test('API: GET /dashboard/api/v1/budget reads the stored MoneyClaw summary', async () => {
  const bots = readFileSync(new URL('../src/bots.js', import.meta.url), 'utf8');
  assert.match(bots, /kind === 'budget' && !rawId && method === 'GET'/);
  assert.match(bots, /budgetView\(data, Date\.now\(\), month \|\| null\)/); // month: jonmac.ai/jacq's picker (t_9f5156f3507742d6)
});

test('category panel: centered modal on desktop, bottom sheet on phones (t_f6d63d7298324b9c)', () => {
  const css = readFileSync(process.env.D3_CSS || new URL('../public/d3/css/d3.css', import.meta.url), 'utf8');
  assert.match(css, /\.d3 \.bgd\{[^}]*align-items:flex-end/); // phone keeps the bottom sheet
  const desk = css.split(String.fromCharCode(10)).filter((l) => l.startsWith('@media (min-width:900px){')).join(' ');
  assert.match(desk, /\.d3 \.bgd\{[^}]*align-items:center/); // desktop centers it
  assert.match(desk, /\.d3 \.bgdp\{[^}]*max-height:80vh[^}]*border-radius:16px[;}]/); // capped height, rounded all corners
});

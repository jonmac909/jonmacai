// Budget page Yesterday (card t_717b58cc8aed49db, Jon 12-12; two clickable cards since the second ask): the the daily RBC import's Yesterday
// line, Personal and Business total (count), Kelowna date, Travel left out. "No import yet" before today's import.
// Everything else on the page stays as it was (sections, the This week rows from t_d9e3779c39794c8f).
import test from 'node:test';
import assert from 'node:assert/strict';
import { budgetView } from '../src/budget.js';
import { renderBudget } from '../public/d3/js/budget.js';

const at = (iso) => Date.parse(iso);
const NOW = at('2026-12-12T18:00:00Z'); // 10:00 Dec 12 in Kelowna, after the 08:22 import
const T = (date, merchant, amount, category, group, pending = false) => ({ date, merchant, amount, category, group, pending });
const tx = (date, merchant, amount, category, line, pending = true) => ({ date, merchant, amount, category, line, pending, currency: 'CAD' });

// Dec 12 import, Yesterday (Dec 11): personal $93.31 (2) Groceries 78.31 + Coffee 15; business $153.55 (3) Meals 75.79 +
// Misc 74.26 + Parking 3.50. Noise: a Travel charge on Dec 11 and charges on Dec 10 and Dec 12 (not yesterday).
const P11 = [tx('2026-12-11', 'SAMPLE Grocer', 78.31, 'Groceries', 'Groceries'), tx('2026-12-11', 'SAMPLE Coffee', 15, 'Coffee Shops', 'Coffee Shops')];
const B11 = [tx('2026-12-11', 'SAMPLE Lunch', 75.79, 'Meals & Ent', 'Meals & Ent'), tx('2026-12-11', 'SAMPLE Shop', 74.26, 'Misc', 'Misc'), tx('2026-12-11', 'SAMPLE Park', 3.5, 'Parking', 'Parking')];
const TRIP = tx('2026-12-11', 'SAMPLE Hotel', 410, 'Business Travel', 'Travel');
const P10 = tx('2026-12-10', 'SAMPLE Dentist', 242, 'Dentist', 'Dentist', false);
const B10 = tx('2026-12-10', 'SAMPLE Staff', 281.98, 'Business Staff', 'Business Staff', false);
const SP = (startDate, endDate, budget, txns, wtxns) => {
  const sum = (l) => Math.round(l.reduce((s, t) => s + t.amount, 0) * 100) / 100;
  return { startDate, endDate, budget, spent: sum(txns), over: false, count: txns.length, txns, categories: [], withTravel: { spent: sum(wtxns), over: false, count: wtxns.length, txns: wtxns, categories: [] } };
};
const SIMPLE = {
  today: '2026-12-12', month: '2026-12', latestPostedDate: '2026-12-10',
  groups: [
    { key: 'business', label: 'Business', periods: {
      yesterday: SP('2026-12-11', '2026-12-11', 99, B11, [...B11, TRIP]),
      week: SP('2026-12-05', '2026-12-11', 692, [...B11, B10], [...B11, TRIP, B10]),
      month: { ...SP('2026-12-01', '2026-12-11', 3000, [...B11, B10], [...B11, TRIP, B10]), paceBudget: 1065, daysGone: 11, daysInMonth: 31, onTrack: true },
    } },
    { key: 'personal', label: 'Personal', periods: {
      yesterday: SP('2026-12-11', '2026-12-11', 247, P11, P11),
      week: SP('2026-12-05', '2026-12-11', 1731, [...P11, P10], [...P11, P10]),
      month: { ...SP('2026-12-01', '2026-12-11', 7500, [...P11, P10], [...P11, P10]), paceBudget: 2661, daysGone: 11, daysInMonth: 31, onTrack: true },
    } },
  ],
};
const TODAY_ROW = T('2026-12-12', 'SAMPLE Today', 12.5, 'Coffee Shops', 'personal', true); // today: not yesterday
const SUMMARY = { budgetSimple: SIMPLE, budgetTransactions: [TODAY_ROW], asOf: '2026-12-12', rbcImportDate: '2026-12-12' };

// The page's sections in order: page title, Travel switch, then each row's heading and its cards' labels.
function sections(html) {
  const out = [];
  const title = /<h1[^>]*>([^<]*)<\/h1>/.exec(html);
  if (title) out.push(`title:${title[1].trim()}`);
  if (/data-bgtravel="1"/.test(html)) out.push('switch:Travel');
  for (const m of html.matchAll(/<section class="bgrow[^"]*"><h2>([^<]*)<\/h2>([\s\S]*?)<\/section>/g)) {
    out.push(`row:${m[1]}`, ...[...m[2].matchAll(/<small>([^<]*)<\/small>/g)].map((c) => `  card:${c[1]}`));
  }
  return out;
}
// Before this card (origin/main 201dca3, live 12-12): the list written in the progress file under "## Sections before".
const BEFORE = ['title:Budget', 'switch:Travel',
  'row:Business', '  card:This week', '  card:Last 7 days', '  card:This month',
  'row:Personal', '  card:This week', '  card:Last 7 days', '  card:This month'];

test('Kelowna yesterday: 23:30 local is still today, 00:30 local is the next day (BC: permanent UTC-7)', () => {
  const late = budgetView(SUMMARY, at('2026-12-13T06:30:00Z')); // 23:30 Dec 12 Kelowna (UTC already Dec 13)
  assert.equal(late.today, '2026-12-12');
  assert.equal(late.yesterday?.date, '2026-12-11');
  const early = budgetView(SUMMARY, at('2026-12-13T07:30:00Z')); // 00:30 Dec 13 Kelowna
  assert.equal(early.today, '2026-12-13');
  assert.equal(early.yesterday?.date, '2026-12-12');
  assert.equal(budgetView(SUMMARY, at('2026-12-12T06:30:00Z')).yesterday?.date, '2026-12-10'); // 23:30 Dec 11 Kelowna
  assert.equal(budgetView({ ...SUMMARY, rbcImportDate: '2026-12-01' }, at('2026-12-01T18:00:00Z')).yesterday?.date, '2026-11-30'); // the 1st: last month
});

test('Dec 11 fixture: Personal 93.31 (2), Business 153.55 (3), Travel and other days left out', () => {
  const y = budgetView(SUMMARY, NOW).yesterday;
  assert.equal(y.imported, true);
  assert.deepEqual([y.date, y.groups.personal.spent, y.groups.personal.count, y.groups.business.spent, y.groups.business.count], ['2026-12-11', 93.31, 2, 153.55, 3]);
  // No budgetSimple: the same numbers from MoneyClaw's budgetTransactions rows.
  const rows = [...P11.map((t) => T(t.date, t.merchant, t.amount, t.category, 'personal', true)), ...B11.map((t) => T(t.date, t.merchant, t.amount, t.category, 'business', true)),
    T('2026-12-11', 'SAMPLE Hotel', 410, 'Business Travel', 'business'), T('2026-12-10', 'SAMPLE Dentist', 242, 'Dentist', 'personal'), TODAY_ROW];
  const y2 = budgetView({ budgetTransactions: rows, rbcImportDate: '2026-12-12' }, NOW).yesterday;
  assert.deepEqual([y2.groups.personal.spent, y2.groups.personal.count, y2.groups.business.spent, y2.groups.business.count], [93.31, 2, 153.55, 3]);
});

test('page: the Yesterday card shows Dec 11, Personal $93.31 (2), Business $153.55 (3), no NaN or undefined', () => {
  const html = renderBudget(null, { ok: true, budget: budgetView(SUMMARY, NOW) }, { bgTravel: false });
  const card = /<section class="bgrow bgy">([\s\S]*?)<\/section>/.exec(html)?.[1] || '';
  assert.match(card, /<h2>Yesterday<\/h2>/);
  assert.match(card, /<small>Yesterday: Personal<\/small><em>Dec 11<\/em><b>\$93\.31<\/b><span>2 transactions<\/span>[\s\S]*<small>Yesterday: Business<\/small><em>Dec 11<\/em><b>\$153\.55<\/b><span>3 transactions<\/span>/);
  assert.doesNotMatch(html, /NaN|undefined|No import yet/);
  // Travel switch on: the card stays the import's line (Travel left out), like the import.
  assert.match(renderBudget(null, { ok: true, budget: budgetView(SUMMARY, NOW) }, { bgTravel: true }), /<b>\$153\.55<\/b><span>3 transactions<\/span>/);
});

test('no import yet today: the card says "No import yet", never a fake 0', () => {
  for (const s of [{ ...SUMMARY, rbcImportDate: '2026-12-11' }, { ...SUMMARY, rbcImportDate: undefined }]) {
    const b = budgetView(s, NOW);
    assert.equal(b.yesterday.imported, false);
    const card = /<section class="bgrow bgy">([\s\S]*?)<\/section>/.exec(renderBudget(null, { ok: true, budget: b }, {}))?.[1] || '';
    assert.equal((card.match(/<em>Dec 11<\/em><span class="mut">No import yet<\/span>/g) || []).length, 2);
    assert.doesNotMatch(card, /\$0|\(0\)|NaN|undefined/);
  }
  // 00:30 Dec 13, the import of Dec 12 is still to come: yesterday is Dec 12 with no numbers yet.
  assert.match(renderBudget(null, { ok: true, budget: budgetView(SUMMARY, at('2026-12-13T07:30:00Z')) }, {}), /<em>Dec 12<\/em><span class="mut">No import yet/);
});

test('sections: the before-list plus Yesterday only, in the same order', () => {
  const after = sections(renderBudget(null, { ok: true, budget: budgetView(SUMMARY, NOW) }, {}));
  const Y = ['row:Yesterday', '  card:Yesterday: Personal', '  card:Yesterday: Business'];
  assert.deepEqual(after.filter((s) => !Y.includes(s)), BEFORE);
  assert.deepEqual(after.slice(0, 5), ['title:Budget', 'switch:Travel', ...Y]);
  assert.equal(after.length, BEFORE.length + 3);
  assert.equal((renderBudget(null, { ok: true, budget: budgetView(SUMMARY, NOW) }, {}).match(/data-bgopen=/g) || []).length, 8); // the 8 tappable cards (2 Yesterday)
});

test('This week rows unchanged: Business and Personal periods are the same with or without the import mark', () => {
  const withMark = budgetView(SUMMARY, NOW);
  const without = budgetView({ ...SUMMARY, rbcImportDate: undefined }, NOW);
  assert.deepEqual(withMark.groups, without.groups);
  for (const g of ['business', 'personal']) {
    assert.deepEqual(Object.keys(withMark.groups[g].periods), ['thisweek', 'week', 'month']);
    assert.deepEqual(['thisweek', 'week', 'month'].map((k) => withMark.groups[g].periods[k].label), ['This week', 'Last 7 days', 'This month']);
  }
  assert.deepEqual([withMark.groups.business.periods.thisweek.from, withMark.groups.business.periods.thisweek.to], ['2026-12-07', '2026-12-12']);
  const html = renderBudget(null, { ok: true, budget: withMark }, {});
  const rows = html.replace(/<section class="bgrow bgy">[\s\S]*?<\/section>/, '');
  assert.equal(rows, renderBudget(null, { ok: true, budget: { ...withMark, yesterday: undefined } }, {}).replace(/<section class="bgrow bgy">[\s\S]*?<\/section>/, ''));
  assert.doesNotMatch(rows, /Yesterday/);
  // A past month (jonmac.ai/jacq's picker) is untouched: no yesterday block.
  assert.equal(budgetView({ ...SUMMARY, budgetMonths: { '2026-11': { ...SIMPLE, month: '2026-11', today: '2026-11-30' } } }, NOW, '2026-11')?.yesterday, undefined);
});

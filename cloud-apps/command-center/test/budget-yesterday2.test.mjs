// Budget page Yesterday as two cards (card t_717b58cc8aed49db, Jon 12-12: "why yesterday card not updated yet to 2 cards
// and clickable like the others?"): "Yesterday: Personal" and "Yesterday: Business", each a card like the others (same
// <button class="bgc" data-bgopen> as This week etc., so Enter/Space and the pointer work the same) that opens the same
// panel (drawer) with yesterday's transactions for that account; the list adds up to the card. "No import yet" before
// today's import, and then the panel is an empty list, no error.
import test from 'node:test';
import assert from 'node:assert/strict';
import { budgetView } from '../src/budget.js';
import { renderBudget, budgetClick } from '../public/d3/js/budget.js';

const at = (iso) => Date.parse(iso);
const NOW = at('2026-12-12T18:00:00Z'); // 10:00 Dec 12 in Kelowna
const tx = (date, merchant, amount, category, line, pending = true) => ({ date, merchant, amount, category, line, pending, currency: 'CAD' });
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
const SUMMARY = { budgetSimple: SIMPLE, budgetTransactions: [], asOf: '2026-12-12', rbcImportDate: '2026-12-12' };
const NOIMPORT = { ...SUMMARY, rbcImportDate: '2026-12-11' };

const ySection = (html) => /<section class="bgrow bgy">([\s\S]*?)<\/section>/.exec(html)?.[1] || '';
const buttons = (html) => [...html.matchAll(/<button type="button" class="(bgc[^"]*)" data-bgopen="([^"]+)">([\s\S]*?)<\/button>/g)].map((m) => ({ cls: m[1], open: m[2], body: m[3] }));
// A click on the element carrying data-bgopen=key, as the page's click handler sees it.
function click(key, ui) {
  const el = { dataset: { bgopen: key }, tagName: 'BUTTON' };
  return budgetClick({ target: { closest: (sel) => (sel === '[data-bgopen]' ? el : null) } }, ui);
}
const money = (s) => Number(s.replace(/[$,]/g, ''));
function panelRows(html) {
  const panel = /<div class="bgd"[\s\S]*$/.exec(html)?.[0] || '';
  return { panel, rows: [...panel.matchAll(/<div class="bgt">[\s\S]*?<strong>([^<]+)<\/strong><\/div>/g)].map((m) => money(m[1])) };
}

test('two Yesterday cards, Personal then Business, with total, count and Kelowna date', () => {
  const html = renderBudget(null, { ok: true, budget: budgetView(SUMMARY, NOW) }, {});
  const cards = buttons(ySection(html));
  assert.equal(cards.length, 2);
  assert.deepEqual(cards.map((c) => /<small>([^<]*)<\/small>/.exec(c.body)?.[1]), ['Yesterday: Personal', 'Yesterday: Business']);
  assert.deepEqual(cards.map((c) => c.open), ['personal/yesterday', 'business/yesterday']);
  assert.match(cards[0].body, /<em>Dec 11<\/em><b>\$93\.31<\/b><span>2 transactions<\/span>/);
  assert.match(cards[1].body, /<em>Dec 11<\/em><b>\$153\.55<\/b><span>3 transactions<\/span>/);
  assert.doesNotMatch(html, /NaN|undefined|No import yet/);
  // Travel switch on: still the import's line, Travel left out.
  assert.match(renderBudget(null, { ok: true, budget: budgetView(SUMMARY, NOW) }, { bgTravel: true }), /<b>\$153\.55<\/b><span>3 transactions<\/span>/);
});

test('the Yesterday cards are the same element as the other cards (button.bgc + data-bgopen), in the same grid', () => {
  const html = renderBudget(null, { ok: true, budget: budgetView(SUMMARY, NOW) }, {});
  const all = buttons(html);
  assert.equal(all.length, 8); // 2 Yesterday + 3 Business + 3 Personal
  const sec = ySection(html);
  assert.match(sec, /^<h2>Yesterday<\/h2><div class="bgcards">/);
  assert.doesNotMatch(sec, /<div class="bgc[ "]/); // no plain, non-clickable box left
});

for (const [g, total, n] of [['personal', 93.31, 2], ['business', 153.55, 3]]) {
  test(`clicking Yesterday: ${g} opens the same panel with yesterday's ${n} transactions adding up to ${total}`, () => {
    const b = budgetView(SUMMARY, NOW);
    const ui = { bgOpen: null, bgTravel: false };
    assert.equal(click(`${g}/yesterday`, ui), true);
    assert.deepEqual(ui.bgOpen, { g, k: 'yesterday', view: 'cats', line: null });
    for (const travel of [false, true]) {
      const { panel, rows } = panelRows(renderBudget(null, { ok: true, budget: b }, { ...ui, bgTravel: travel }));
      assert.match(panel, /role="dialog"/);
      assert.match(panel, new RegExp(`<h2>${g === 'business' ? 'Business' : 'Personal'} · Yesterday</h2>`));
      assert.equal(rows.length, n);
      assert.equal(Math.round(rows.reduce((s, x) => s + x, 0) * 100) / 100, total);
      assert.match(panel, /2026-12-11/);
      assert.doesNotMatch(panel, /NaN|undefined|SAMPLE Hotel|SAMPLE Dentist|SAMPLE Staff|travel counted/);
    }
    // The API itself carries the rows behind the card.
    const y = b.yesterday.groups[g];
    assert.equal(y.transactions.length, y.count);
    assert.equal(Math.round(y.transactions.reduce((s, t) => s + t.amount, 0) * 100) / 100, y.spent);
  });
}

test('no import yet: both cards say "No import yet" (no fake 0) and clicking opens an empty list, no error', () => {
  const b = budgetView(NOIMPORT, NOW);
  const html = renderBudget(null, { ok: true, budget: b }, {});
  const cards = buttons(ySection(html));
  assert.equal(cards.length, 2);
  for (const c of cards) {
    assert.match(c.body, /<em>Dec 11<\/em><span class="mut">No import yet<\/span>/);
    assert.doesNotMatch(c.body, /\$0|NaN|undefined/);
  }
  for (const g of ['personal', 'business']) {
    const ui = { bgOpen: null };
    click(`${g}/yesterday`, ui);
    const { panel, rows } = panelRows(renderBudget(null, { ok: true, budget: b }, ui));
    assert.match(panel, /role="dialog"/);
    assert.equal(rows.length, 0);
    assert.match(panel, /No transactions in this period\./);
    assert.doesNotMatch(panel, /NaN|undefined|\$0/);
  }
  // An old API body without a yesterday block: no cards crash, the panel is empty too.
  const ui = { bgOpen: { g: 'personal', k: 'yesterday', view: 'cats', line: null } };
  assert.doesNotThrow(() => renderBudget(null, { ok: true, budget: { ...b, yesterday: undefined } }, ui));
});

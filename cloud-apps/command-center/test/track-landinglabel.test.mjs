// Landing tab rows must visibly add up (card t_2fc16a7e94424c35, Jon 2026-12-13): the "No tracked link" row was easy to miss,
// so the type rows did not seem to add up to the header. Now the row is labelled "Renewals and sales with no tracked link",
// pinned last with a line above it, and the header splits the total into "On links X / $Y + No tracked link Z / $W".
// Planted numbers = live 30d All and ?plat=yt (track-dateurl-1213 Part B). Old code: old label, API order, no split.
import test from 'node:test';
import assert from 'node:assert/strict';
import { landingView } from '../public/d3/js/track.js';
import { landingTable } from '../src/tracklanding.js';

const LABEL = 'Renewals and sales with no tracked link';
const ty = (type, label, sales, revenue, clicks = 0) => ({ type, label, note: '', no_data: {}, clicks, leads: 0, sales, revenue, links: [{ label: `${type}-link`, clicks, leads: 0, sales, revenue }] });
const typeRows = (html) => [...html.matchAll(/<tr class="lptype([^"]*)"[^>]*>.*?aria-expanded="[^"]*">\S+ ([^<]+)<\/button>.*?<\/tr>/g)].map((m) => ({ cls: m[1], label: m[2].trim(), cells: [...m[0].matchAll(/<td class="r">(.*?)<\/td>/g)].map((c) => c[1]) }));
const num = (s) => Number(String(s).replace(/[^0-9.]/g, ''));
const split = (html) => { const m = html.match(/On links (\d+) sales \/ \$([\d,.]+) \+ No tracked link (\d+) \/ \$([\d,.]+) \(renewals, no source\)/); return m && [num(m[1]), num(m[2]), num(m[3]), num(m[4])]; };

for (const [name, types, total, want] of [
  ['30d All', [ty('none', 'No tracked link', 16, 262.74), ty('skool', 'Skool', 13, 815.01, 40), ty('lead_form', 'Lead form', 1, 299)], { sales: 30, revenue: 1376.75 }, [14, 1114.01, 16, 262.74]],
  ['30d yt', [ty('skool', 'Skool', 12, 1066.01, 30), ty('none', 'No tracked link', 1, 76)], { sales: 13, revenue: 1142.01 }, [12, 1066.01, 1, 76]],
]) {
  test(`Landing ${name}: the no-link row is labelled, pinned last, and the header split adds up to the rows`, () => {
    const html = landingView({ types, totals: { ...total, clicks: 40, track_clicks: 40, leads: 0 } }, {});
    const rows = typeRows(html);
    assert.equal(rows.length, types.length, 'every type row renders');
    assert.equal(rows.at(-1).label, LABEL, 'the no-link row is last with its own label');
    assert.match(rows.at(-1).cls, /lpnone/, 'and visibly separated');
    assert.ok(rows.slice(0, -1).every((r) => !/lpnone/.test(r.cls) && r.label !== LABEL));
    const s = split(html);
    assert.deepEqual(s, want, 'header split: on links + no tracked link');
    // Sales column (3rd) and Sales $ (4th) of the rows add up to the split and to the header total.
    const sales = rows.map((r) => num(r.cells[2])), rev = rows.map((r) => num(r.cells[3]));
    assert.equal(sales.slice(0, -1).reduce((a, b) => a + b, 0), s[0]);
    assert.equal(Math.round(rev.slice(0, -1).reduce((a, b) => a + b, 0) * 100) / 100, s[1]);
    assert.deepEqual([sales.at(-1), rev.at(-1)], [s[2], s[3]]);
    assert.equal(s[0] + s[2], total.sales); assert.equal(Math.round((s[1] + s[3]) * 100) / 100, total.revenue);
    assert.ok(html.includes(`${total.sales} sales &middot; $${total.revenue.toLocaleString('en-US', { minimumFractionDigits: 2 })}`), 'the total stays');
  });
}

test('Landing: no split when nothing is off links', () => {
  const html = landingView({ types: [ty('skool', 'Skool', 2, 78, 5)], totals: { sales: 2, revenue: 78, clicks: 5, track_clicks: 5, leads: 0 } }, {});
  assert.equal(split(html), null); assert.doesNotMatch(html, /On links/);
});

test('API: the no-link type carries the new label', () => {
  const t = landingTable({ words: [], pieces: [], sales: [{ kind: 'renewal', amount: 9, via: null }] });
  assert.equal(t.types.find((x) => x.type === 'none').label, LABEL);
  assert.equal(t.types.at(-1).type, 'none', 'and comes last');
});

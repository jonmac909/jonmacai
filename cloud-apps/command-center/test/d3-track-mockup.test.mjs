// Track mock-up (#track-mockup, public/d3/js/track-mockup.js, card t_b35664e7bb4f4dd5): every RevTrack part shows,
// made-up numbers carry "Example", reads are Track's own GETs only, and the live Track page is left alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { renderMockup, mockLoad, mockClick, mockSubmit, rankByRevenue, funnel, nextCards, answer, QUESTIONS } from '../public/d3/js/track-mockup.js';

const HOME = { ok: true, wired: { upsells: false }, totals: { views: 50000, clicks: 200, leads: 30, joins: 8, revenue: 720 }, platforms: [
  { code: 'yt', name: 'YouTube', pieces: 5, views: 40000, clicks: 180, joins: 7, revenue: 630, trend: [1, 2, 3] },
  { code: 'ig', name: 'Instagram', pieces: 3, views: 10000, clicks: 20, joins: 0, revenue: 0 },
  { code: 'other', name: 'Other / no source', pieces: 0, clicks: 0, joins: 1, revenue: 90 },
] };
const PIECES = { yt: [{ id: 7, title: 'Agents <b>that</b> pay', views: 9000, clicks: 90, joins: 5, revenue: 450 }, { id: 8, title: 'No sale', views: 100, clicks: 1, joins: 0, revenue: 0 }], ig: [{ id: 9, title: 'Reel', views: 10000, clicks: 20, joins: 0, revenue: 0 }] };

const stub = (home = HOME, pieces = PIECES) => {
  const seen = [];
  const getJson = async (path) => {
    seen.push(path);
    if (path.includes('/track2/home')) return { body: home };
    const code = path.match(/\/track2\/platforms\/(\w+)/)?.[1];
    return { body: { ok: true, pieces: pieces[code] || [] } };
  };
  return { seen, getJson };
};

test('mock-up reads only Track GET paths: home, then each platform, never the Other tile', async () => {
  const { seen, getJson } = stub();
  const d = await mockLoad({ range: '30d' }, getJson);
  assert.deepEqual(seen.sort(), ['/dashboard/api/track2/home?range=30d', '/dashboard/api/track2/platforms/ig?range=30d&sort=revenue', '/dashboard/api/track2/platforms/yt?range=30d&sort=revenue']);
  assert.equal(d.pieces.length, 3);
  assert.deepEqual(await mockLoad({ range: '7d' }, async () => ({ signedOut: true })), { signedOut: true });
});

test('every RevTrack part shows, real numbers from Track, made-up parts say Example, no em dashes', async () => {
  const d = await mockLoad({ range: '30d' }, stub().getJson);
  const html = renderMockup(d, {});
  for (const h of ['What Track shows today', 'Content ranked by money made', 'Sales by source', 'Funnel and leaks', 'Lead heat', 'What to make next', 'Ask Claude about your numbers']) assert.ok(html.includes(`<h2>${h}</h2>`), h);
  assert.match(html, /Agents &lt;b&gt;that&lt;\/b&gt; pay/); // escaped, real piece ranked
  assert.ok(!html.includes('No sale</a>'), 'pieces with no revenue are not ranked');
  assert.match(html, /\$720/);
  const part = (h) => html.slice(html.indexOf(`<h2>${h}</h2>`), html.indexOf('</section>', html.indexOf(`<h2>${h}</h2>`)));
  assert.match(part('Lead heat'), /Example/);
  assert.match(part('Ask Claude about your numbers'), /Example/);
  assert.match(part('Funnel and leaks'), /Example/); // targets are examples
  assert.doesNotMatch(part('Content ranked by money made'), /Example/);
  assert.equal(html.split(String.fromCharCode(0x2014)).length, 1);
});

test('with no tied sales the revenue ranking shows example rows, labeled Example', () => {
  const html = renderMockup({ home: HOME, pieces: [] }, {});
  const i = html.indexOf('<h2>Content ranked by money made</h2>');
  assert.match(html.slice(i, html.indexOf('</section>', i)), /Example/);
});

test('funnel flags the step furthest under its target; upsells not connected are skipped', () => {
  const f = funnel(HOME.totals, HOME.wired);
  assert.equal(f.find((s) => s.leak)?.key, 'click'); // 0.4% vs 1%, sales 4% vs 3%
  assert.equal(f[2].rate, null);
  assert.equal(rankByRevenue([...PIECES.yt, ...PIECES.ig])[0].id, 7);
  const cards = nextCards(HOME, [...PIECES.yt]);
  assert.ok(cards.some((c) => c.real && /Agents/.test(c.text)));
  assert.ok(cards.some((c) => !c.real));
  assert.equal(answer(QUESTIONS[3], HOME, []).real, false);
});

test('range, suggested question and ask box: range re-reads, questions answer locally', () => {
  const ui = {}; let reloads = 0, renders = 0;
  const io = { render: () => { renders += 1; }, reload: () => { reloads += 1; } };
  const ev = (attrs) => ({ target: { closest: (sel) => { const k = sel.slice(1, -1); return k in attrs ? { dataset: attrs[k] } : null; } } });
  assert.ok(mockClick(ev({ 'data-tmrange': { tmrange: '7d' } }), ui, null, io));
  assert.equal(ui.tm.range, '7d'); assert.equal(reloads, 1);
  assert.ok(mockClick(ev({ 'data-tmask': { tmask: QUESTIONS[0] } }), ui, { home: HOME, pieces: PIECES.yt }, io));
  assert.match(ui.tm.answer.text, /Agents/); assert.equal(ui.tm.answer.real, true);
  const form = { closest: (s) => (s === '[data-tmform]' ? form : null), querySelector: () => ({ value: 'why?' }) };
  let stopped = false;
  assert.ok(mockSubmit({ target: form, preventDefault: () => { stopped = true; } }, ui, { home: HOME, pieces: [] }, io));
  assert.ok(stopped); assert.equal(ui.tm.answer.real, false); assert.equal(renders, 2);
});

test('the shell wires #track-mockup as a page off the menu, and the live Track files do not use it', () => {
  const app = readFileSync(new URL('../public/d3/js/app.js', import.meta.url), 'utf8');
  assert.match(app, /PAGES\['track-mockup'\] = 'Track mock-up';/);
  assert.match(app, /if \(p === 'track-mockup'\) \{ main\.innerHTML = `\$\{note\}\$\{renderMockup\(S\.mockup, S\.ui\)\}`; return; \}/);
  const index = readFileSync(new URL('../public/d3/index.html', import.meta.url), 'utf8');
  assert.ok(!index.includes('track-mockup'), 'not in the menu');
  const track = readFileSync(new URL('../public/d3/js/track.js', import.meta.url), 'utf8');
  assert.ok(!track.includes('mockup'));
  const mock = readFileSync(new URL('../public/d3/js/track-mockup.js', import.meta.url), 'utf8');
  assert.doesNotMatch(mock, /method:\s*'(POST|PATCH|PUT|DELETE)'|fetch\(/, 'reads only, through the shell\'s getJson');
});

test('funnel targets and the per-source Leak column say Example target; no-source sales found by name too', () => {
  const html = renderMockup({ home: HOME, pieces: [] }, {});
  const i = html.indexOf('<h2>Funnel and leaks</h2>');
  const part = html.slice(i, html.indexOf('</section>', i));
  assert.equal((part.match(/tmarrow[^]*?Example target/g) || []).length, 3);
  assert.match(part, /<th>Leak <span[^>]*>Example target<\/span><\/th>/);
  const named = { ...HOME, platforms: HOME.platforms.map((p) => (p.code === 'other' ? { platform: 'other', joins: 2 } : p)) };
  assert.ok(nextCards(named, []).some((c) => /2 sales had no source/.test(c.text)));
});

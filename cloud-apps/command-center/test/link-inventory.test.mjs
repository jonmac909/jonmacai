// TST-14 LINK-INVENTORY (card t_a2a30b7660d24d8f): the compare that gates a cutover deploy, the preview-origin mapping,
// X-Preview-Host honoured only by a preview Worker (prod hosts ignore it), and the preview D1 copy SQL.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { routeHost, withHost } from '../src/previewhost.js';
import { compare, compareWithRetry, stabilize, normLocation, target, requestAll } from '../scripts/link-inventory.mjs';
import { sqlValue, upserts, writePreview, TABLES } from '../scripts/preview-link-copy.mjs';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const PV = 'https://jonmac-command-center-preview.x.workers.dev';
const item = (url, status, location) => ({ url, families: ['code:fixed redirects'], request: true, status, location });
const snap = { items: [item('https://jonmac.ai/go/yt-1', 302, 'https://youtu.be/a'), item('https://macframes.io/old', 301, 'https://macframes.io/'),
  { url: 'https://homeguidepress.com/k', families: ['hgp:keys'], request: false }] };

test('TST-14 compare: a clean run passes', () => {
  const got = new Map([['https://jonmac.ai/go/yt-1', { status: 302, location: 'https://youtu.be/a' }], ['https://macframes.io/old', { status: 301, location: 'https://macframes.io/' }]]);
  const r = compare(snap, got);
  assert.equal(r.ok, true); assert.equal(r.total, 2); assert.equal(r.mismatches.length, 0);
});

test('TST-14 compare: a planted mismatch (wrong Location, wrong status, missing URL) fails', () => {
  const wrongLoc = new Map([['https://jonmac.ai/go/yt-1', { status: 302, location: 'https://youtu.be/b' }], ['https://macframes.io/old', { status: 301, location: 'https://macframes.io/' }]]);
  assert.equal(compare(snap, wrongLoc).ok, false);
  const wrongStatus = new Map([['https://jonmac.ai/go/yt-1', { status: 404, location: null }], ['https://macframes.io/old', { status: 301, location: 'https://macframes.io/' }]]);
  assert.deepEqual(compare(snap, wrongStatus).mismatches.map((m) => m.url), ['https://jonmac.ai/go/yt-1']);
  const missing = new Map([['https://jonmac.ai/go/yt-1', { status: 302, location: 'https://youtu.be/a' }]]);
  assert.equal(compare(snap, missing).ok, false);
  assert.equal(compare({ items: [] }, new Map()).ok, false, 'an empty compare never passes');
});

test('TST-14 target + normLocation: preview origin reads as the real origin, macframes.io gets X-Preview-Host', () => {
  const mf = item('https://macframes.io/old?a=1', 301, null);
  assert.deepEqual(target(mf, PV), { url: `${PV}/old?a=1`, headers: { 'X-Preview-Host': 'macframes.io' } });
  assert.deepEqual(target(item('https://jonmac.ai/r/x', 302), PV).headers, {});
  assert.equal(normLocation(`${PV}/`, mf, PV), 'https://macframes.io/');
  assert.equal(normLocation('/apply?x=1', item('https://jonmac.ai/free', 302), PV), 'https://jonmac.ai/apply?x=1');
  assert.equal(normLocation('https://youtu.be/a?vid=9', mf, 'prod', ['vid']), 'https://youtu.be/a');
});

test('TST-14 requestAll: at most 4 requests at a time, redirect manual, team/bot marked', async () => {
  let live = 0, peak = 0; const seen = [];
  const fetchImpl = async (url, init) => { live++; peak = Math.max(peak, live); seen.push(init); await new Promise((r) => setTimeout(r, 5)); live--; return new Response(null, { status: 302, headers: { Location: 'https://x.test/' } }); };
  const items = Array.from({ length: 10 }, (_, i) => item(`https://jonmac.ai/w${i}`));
  const res = await requestAll(items, 'prod', { concurrency: 9, delayMs: 0, fetchImpl });
  assert.equal(res.size, 10); assert.ok(peak <= 4);
  assert.ok(seen.every((i) => i.redirect === 'manual' && /qc-check/.test(i.headers['User-Agent']) && !/bot/i.test(i.headers['User-Agent']) && /jm_team=1/.test(i.headers.Cookie)));
});

const req = (href, h) => new Request(href, { headers: h ? { 'X-Preview-Host': h } : {} });
test('TST-14 routeHost: prod hosts and non-preview workers.dev ignore X-Preview-Host', () => {
  for (const href of ['https://jonmac.ai/x', 'https://macframes.io/x', 'https://www.macframes.io/x', 'https://homeguidepress.com/x']) {
    const u = new URL(href);
    assert.equal(routeHost(req(href, 'macframes.io'), u, { PREVIEW: '1' }), u.hostname, href);
  }
  assert.equal(routeHost(req(`${PV}/x`, 'macframes.io'), new URL(`${PV}/x`), {}), new URL(PV).hostname);
  assert.equal(routeHost(req(`${PV}/x`, 'evil.com'), new URL(`${PV}/x`), { PREVIEW: '1' }), new URL(PV).hostname);
  assert.equal(routeHost(req(`${PV}/x`, 'macframes.io'), new URL(`${PV}/x`), { PREVIEW: '1' }), 'macframes.io');
  assert.equal(withHost(new URL(`${PV}/a?b=1`), 'macframes.io').href, 'https://macframes.io/a?b=1');
});

test('TST-14 worker: jonmac.ai ignores X-Preview-Host; a preview Worker with it answers as www.macframes.io', async () => {
  const env = (extra) => ({ DB: sqliteD1(), ASSETS: { fetch: async () => new Response('missing', { status: 404 }) }, APEX: { fetch: async () => new Response('apex', { status: 404 }) }, ...extra });
  const call = async (href, h, extra) => worker.fetch(new Request(href, { redirect: 'manual', headers: h ? { 'X-Preview-Host': h } : {} }), env(extra), { waitUntil() {} });
  const plain = await call('https://jonmac.ai/some-old-page', null, { PREVIEW: '1' });
  const hdr = await call('https://jonmac.ai/some-old-page', 'www.macframes.io', { PREVIEW: '1' });
  assert.equal(hdr.status, plain.status); assert.equal(hdr.headers.get('Location'), plain.headers.get('Location'));
  assert.notEqual(hdr.headers.get('Location'), 'https://macframes.io/some-old-page');
  const pv = await call(`${PV}/some-old-page?q=1`, 'www.macframes.io', { PREVIEW: '1' });
  assert.equal(pv.status, 301); assert.equal(pv.headers.get('Location'), 'https://macframes.io/some-old-page?q=1');
});

test('TST-14 preview copy: SQL quoting, chunked upserts, writes refused for any D1 but the preview', () => {
  assert.equal(sqlValue("it's"), "'it''s'"); assert.equal(sqlValue(null), 'NULL'); assert.equal(sqlValue(3), '3');
  const s = upserts('skool_words', ['word', 'title'], Array.from({ length: 120 }, (_, i) => ({ word: `w${i}`, title: null })));
  assert.equal(s.length, 3); assert.ok(s.every((x) => x.startsWith('INSERT OR REPLACE INTO skool_words (word, title) VALUES')));
  assert.throws(() => writePreview('x.sql', 'command_center'), /preview D1 only/);
  assert.ok(TABLES.includes('tr_pieces') && TABLES.includes('skool_words'));
});

test('TST-14 flaky URLs: stabilize keeps the majority answer, compare passes a URL that matches on a retry, a real change still fails', async () => {
  const it = item('https://macframes.io/blenderfb');
  const good = 'https://macframes.io/?v=blenderfb&utm_source=facebook';
  const seq = (locs) => { let n = 0; return async () => new Response(null, { status: 302, headers: { Location: locs[Math.min(n++, locs.length - 1)] } }); };
  const first = new Map([[it.url, { status: 302, location: 'https://macframes.io/?v=blenderfb&utm_source=youtube' }]]);
  const st = await stabilize([it], first, 'prod', { delayMs: 0, fetchImpl: seq([good, good, good, good]) });
  assert.deepEqual(st.unstable, [it.url]); assert.equal(st.results.get(it.url).location, good);
  const snapOne = { items: [{ ...it, status: 302, location: good }] };
  const flaky = await compareWithRetry(snapOne, 'prod', { delayMs: 0, fetchImpl: seq(['https://macframes.io/?v=blenderfb&utm_source=youtube', good]) });
  assert.equal(flaky.ok, true); assert.deepEqual(flaky.flaky, [it.url]);
  const broken = await compareWithRetry(snapOne, 'prod', { delayMs: 0, fetchImpl: seq(['https://macframes.io/broken']) });
  assert.equal(broken.ok, false); assert.equal(broken.mismatches.length, 1);
});

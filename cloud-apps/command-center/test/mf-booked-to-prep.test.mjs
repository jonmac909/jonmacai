// Planted (Jon 2026-12-16): one page after booking. macframes.io/booked 302s to /prep?booked=1 with every other query param;
// /prep?booked=1 opens with a "Your demo is booked" strip (the /booked confirm step + calendar-invite lines) above the video,
// plain /prep is unchanged; the booked_view event moves with the page; the headings stay centered.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';
import * as pages from '../src/b2b_pages.js';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const LEAD = 'l_0123456789abcdef';
async function call(href, db = sqliteD1(), method = 'GET') {
  const req = new Request(href, { method, redirect: 'manual', headers: { 'User-Agent': UA, 'CF-Connecting-IP': '203.0.113.77' } });
  Object.defineProperty(req, 'cf', { value: { country: 'CA', timezone: 'America/Vancouver' } });
  const waits = [];
  const r = await worker.fetch(req, { DB: db }, { waitUntil: (p) => waits.push(p) });
  await Promise.allSettled(waits);
  return r;
}
const rows = (db, sql) => db.sqlite.prepare(sql).all().map((x) => ({ ...x }));
const views = (db) => rows(db, "SELECT COUNT(*) AS n FROM mf_events WHERE name = 'booked_view'")[0].n;
const inOrder = (h, order) => { const at = order.map((k) => h.indexOf(k)); return order.filter((k, i) => at[i] < 0 || (i && at[i] < at[i - 1])); };

test('planted: /booked 302s to /prep?booked=1 keeping every other query param; no-store, noindex, not logged', async () => {
  const db = sqliteD1();
  const meet = 'meet=https%3A%2F%2Fmeet.google.com%2Fabc-defg-hij';
  for (const [p, to] of [
    ['/booked?name=Test&uid=x', '/prep?booked=1&name=Test&uid=x'],
    ['/booked', '/prep?booked=1'],
    ['/booked/', '/prep?booked=1'],
    [`/booked/?lead=${LEAD}&start=2026-12-17T22%3A00%3A00.000Z&${meet}&utm_source=x`, `/prep?booked=1&lead=${LEAD}&start=2026-12-17T22%3A00%3A00.000Z&${meet}&utm_source=x`],
    ['/booked?booked=0&x=1&booked', '/prep?booked=1&x=1'],
  ]) {
    const r = await call(`https://macframes.io${p}`, db);
    assert.equal(r.status, 302, p); assert.equal(r.headers.get('Location'), `https://macframes.io${to}`, p);
    assert.equal(r.headers.get('Cache-Control'), 'no-store', p); assert.match(r.headers.get('X-Robots-Tag') || '', /noindex/, p);
  }
  assert.equal((await call('https://macframes.io/booked?name=Test&uid=x', db, 'HEAD')).status, 302);
  assert.equal((await call('https://macframes.io/booked', db, 'POST')).status, 405);
  assert.equal(rows(db, 'SELECT COUNT(*) AS n FROM mf_visits')[0].n, 0, 'the hop is not a visit');
  assert.equal(views(db), 0, 'the hop is not a booked_view');
  assert.equal(pages.BOOKED_URL, 'https://macframes.io/prep?booked=1', 'the Cal.com finish goes straight to /prep?booked=1');
});

test('planted: /prep?booked=1 has the "Your demo is booked" strip + the /booked calendar-invite lines above the video; plain /prep unchanged', async () => {
  const c = pages.BOOKED_COPY;
  const e = (s) => s.replace(/'/g, '&#39;');
  for (const q of ['?booked=1', `?booked=1&lead=${LEAD}&name=Test&uid=x`]) for (const p of ['/prep', '/prep/']) {
    const r = await call(`https://macframes.io${p}${q}`);
    assert.equal(r.status, 200, p + q);
    const h = await r.text();
    assert.deepEqual(inOrder(h, ['class="bk-top"', '<section class="pbk" id="booked"', '<h1 id="pbkh">Your demo is booked</h1>', `<p class="pconf" id="nConfirm"><b>${c.nextEmail[0]}</b> ${e(c.nextEmail[1])}</p>`, `<p class="pinv">${c.s2none}</p>`, e(c.s2a),
      `<h2 class="pl">${pages.PREP_LINE}</h2>`, 'class="vsl"', 'id="optional"', 'class="foot bkf"']), [], p + q);
    assert.equal((h.match(/<h1[\s>]/g) || []).length, 1, `${p}${q}: one h1`);
  }
  for (const q of ['', '?booked=0', '?booked=yes', `?lead=${LEAD}`]) {
    const h = await (await call(`https://macframes.io/prep${q}`)).text();
    assert.deepEqual(inOrder(h, ['class="bk-top"', `<h1>${pages.PREP_LINE}</h1>`, 'class="vsl"', 'id="optional"']), [], `/prep${q}`);
    assert.ok(!h.includes('class="pbk"') && !h.includes('>Your demo is booked<') && !h.includes('class="pl"') && !h.includes('class="pinv"') && !h.includes('nConfirm'), `/prep${q}: no booked strip`);
  }
});

test('planted: booked_view fires on /prep?booked=1 (value = the lead, path /prep), not on plain /prep', async () => {
  const db = sqliteD1();
  for (const u of ['/prep', '/prep/', '/prep?booked=0', `/prep?lead=${LEAD}`]) assert.equal((await call(`https://macframes.io${u}`, db)).status, 200, u);
  assert.equal(views(db), 0, 'plain /prep is not a booked_view');
  assert.equal((await call(`https://macframes.io/prep?booked=1&lead=${LEAD}`, db)).status, 200);
  assert.deepEqual(rows(db, "SELECT name, value, path FROM mf_events WHERE name = 'booked_view'"), [{ name: 'booked_view', value: LEAD, path: '/prep' }]);
  const hop = await call(`https://macframes.io/booked?lead=${LEAD}`, db); // an old /booked link: one hop, then the same event
  assert.equal((await call(hop.headers.get('Location'), db)).status, 200);
  assert.equal(views(db), 2);
});

test('planted: the /prep headings (strip h1 + lines, prep line h2, section headings) are centered', async () => {
  for (const q of ['?booked=1', '']) {
    const h = await (await call(`https://macframes.io/prep${q}`)).text();
    for (const sel of ['.prep .pbk{', '.prep .pbk h1{', '.prep .pbk p{', '.prep h2.pl{', '.prep .sh{']) {
      const i = h.indexOf(sel); assert.ok(i > 0, `${q}: ${sel} rule`);
      assert.match(h.slice(i, h.indexOf('}', i)), /text-align:center/, `${q}: ${sel} centered`);
    }
    assert.doesNotMatch(h, /\.prep[^{}]*\{[^}]*text-align:(left|start)/, `${q}: nothing on /prep left-aligned`);
  }
});

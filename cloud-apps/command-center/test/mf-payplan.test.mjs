// macframes.io/pay and macframes.io/plan (card t_692944e3b6474469, Jon 12-12): 302 to the two Commas checkouts, any case,
// trailing slash OK, the visitor's query string passed on, the click logged as an mf_visits redirect row. Both names are
// reserved, so the macframes.io/<word> catch-all (src/mfwords.js) never takes them; every other path is unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import { mfWordOf } from '../src/mfwords.js';
import './dnsstub.mjs';

const PAY = 'https://commas.com/checkout/ggr8DkS3HNcqS';
const PLAN = 'https://commas.com/checkout/ZjZwRHjhlZEWEhsY';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

async function call(href, { db, headers = {}, method = 'GET' } = {}) {
  const req = new Request(href, { method, redirect: 'manual', headers: { 'User-Agent': IPHONE, 'CF-Connecting-IP': '198.51.100.23', ...headers } });
  Object.defineProperty(req, 'cf', { value: { country: 'US', city: 'Austin' } });
  const waits = [];
  const r = await worker.fetch(req, { DB: db }, { waitUntil: (p) => waits.push(p) });
  await Promise.allSettled(waits);
  return r;
}
const rows = (db, sql, ...a) => db.sqlite.prepare(sql).all(...a).map((x) => ({ ...x }));

test('macframes.io/pay and /plan 302 to their Commas checkouts in any case, with or without a trailing slash', async () => {
  const db = sqliteD1();
  for (const [path, to] of [['/pay', PAY], ['/PAY', PAY], ['/Pay/', PAY], ['/pay/', PAY], ['/plan', PLAN], ['/Plan', PLAN], ['/plan/', PLAN], ['/PLAN/', PLAN]]) {
    const r = await call(`https://macframes.io${path}`, { db });
    assert.equal(r.status, 302, path);
    assert.equal(r.headers.get('Location'), to, path);
    assert.match(r.headers.get('Cache-Control') || '', /no-store/, `${path} is not cached`);
  }
  const h = await call('https://macframes.io/pay', { db, method: 'HEAD' });
  assert.equal(h.status, 302); assert.equal(h.headers.get('Location'), PAY);
});

test('the visitor query string (utm_*, fbclid, v, ...) rides along to Commas byte for byte', async () => {
  const db = sqliteD1();
  let r = await call('https://macframes.io/pay?utm_source=test', { db });
  assert.equal(r.status, 302); assert.equal(r.headers.get('Location'), `${PAY}?utm_source=test`);
  r = await call('https://macframes.io/PLAN/?utm_source=youtube&utm_medium=video&utm_campaign=robot&fbclid=Ab_12-x&v=robot#top', { db });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), `${PLAN}?utm_source=youtube&utm_medium=video&utm_campaign=robot&fbclid=Ab_12-x&v=robot`);
  r = await call('https://macframes.io/plan?', { db });
  assert.equal(r.headers.get('Location'), PLAN, 'an empty query adds nothing');
});

test('a click is logged as an mf_visits redirect row (path, utm, country), never as a word click', async () => {
  const db = sqliteD1();
  await call('https://macframes.io/pay?utm_source=test&utm_campaign=dec', { db });
  await call('https://macframes.io/Plan/', { db });
  const v = rows(db, "SELECT kind, host, path, utm_source, utm_campaign, country FROM mf_visits ORDER BY id");
  assert.equal(v.length, 2);
  assert.deepEqual(v[0], { kind: 'redirect', host: 'macframes.io', path: '/pay', utm_source: 'test', utm_campaign: 'dec', country: 'US' });
  assert.equal(v[1].kind, 'redirect'); assert.equal(v[1].path, '/plan', 'path logged lower case, no slash');
  assert.equal(rows(db, 'SELECT COUNT(*) AS n FROM skool_clicks')[0].n, 0, 'no word click row');
});

test('pay and plan are reserved: never a macframes.io word, even when the word exists in skool_words', async () => {
  for (const p of ['/pay', '/PAY/', '/plan', '/Plan/']) assert.equal(mfWordOf(p), null, p);
  assert.equal(mfWordOf('/robotx2'), 'robotx2', 'other words still are words');
  const db = sqliteD1();
  db.sqlite.prepare("INSERT INTO skool_words (word, title, youtube_url, created_at) VALUES ('pay', 'Pay', 'https://youtu.be/abcdefghijk', '2026-12-01T00:00:00.000Z')").run();
  const r = await call('https://macframes.io/pay', { db });
  assert.equal(r.headers.get('Location'), PAY);
});

test('everything else is unchanged: the root page, a word link, deeper paths, www, and jonmac.ai/pay', async () => {
  const db = sqliteD1();
  db.sqlite.prepare("INSERT INTO skool_words (word, title, youtube_url, created_at) VALUES ('robotx2', 'Robot Video Two', 'https://youtu.be/abcdefghijk', '2026-12-01T00:00:00.000Z')").run();
  let r = await call('https://macframes.io/', { db });
  assert.equal(r.status, 200);
  r = await call('https://macframes.io/robotx2', { db });
  assert.equal(r.status, 302);
  const u = new URL(r.headers.get('Location'));
  assert.equal(u.origin + u.pathname, 'https://macframes.io/'); assert.equal(u.searchParams.get('v'), 'robotx2');
  r = await call('https://macframes.io/apply', { db });
  assert.equal(r.status, 200); assert.equal(r.headers.get('Location'), null, 'macframes.io/apply is its own page (2026-12-14)');
  for (const p of ['/pay/x', '/payx', '/plans', '/pay/plan']) {
    r = await call(`https://macframes.io${p}`, { db });
    assert.ok(!String(r.headers.get('Location') || '').startsWith('https://commas.com/'), `${p} is not a checkout link`);
  }
  r = await call('https://www.macframes.io/pay?utm_source=x', { db });
  assert.equal(r.status, 301); assert.equal(r.headers.get('Location'), 'https://macframes.io/pay?utm_source=x');
  for (const p of ['/pay', '/plan']) {
    r = await call(`https://jonmac.ai${p}`, { db });
    assert.ok(!String(r.headers.get('Location') || '').startsWith('https://commas.com/'), `jonmac.ai${p} is unchanged`);
  }
});

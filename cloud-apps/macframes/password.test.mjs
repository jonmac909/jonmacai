// The password page and its limits: node --test password.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import worker, * as gate from './worker.js';

const HOST = 'https://macframes.jonmac.ai';
const PASSWORD = 'm4de&up+é';
const MIN = 60_000;

// TRIES is the real class on a real SQLite database; evict() starts it again on the same storage.
function setup() {
  const db = new DatabaseSync(':memory:');
  const sql = { exec: (q, ...args) => { const rows = db.prepare(q).all(...args); return { toArray: () => rows }; } };
  const seen = { app: 0, names: new Set() };
  let object;
  const evict = () => { object = gate.Tries && new gate.Tries({ storage: { sql } }); };
  evict();
  const env = {
    GATE_SECRET: 'gate-secret-for-tests-32-bytes-ok', MACFRAMES_GATE_KEY: 'k', MACFRAMES_ACCESS_PASSWORD: PASSWORD,
    DASH: { fetch: async () => Response.json({ ok: true }) },
    MACFRAMES: { fetch: async () => { seen.app++; return new Response('app'); } },
    TRIES: { idFromName: (n) => { seen.names.add(n); return n; }, get: () => ({ fetch: (u, i) => object.fetch(new Request(u, i)) }) },
  };
  const go = (path, init) => worker.fetch(new Request(`${HOST}${path}`, init), env);
  const post = (password, ip = '203.0.113.1', headers = {}, body = new URLSearchParams({ password }).toString()) =>
    go('/__login', { method: 'POST', body, duplex: 'half', headers: { Origin: HOST, 'Content-Type': 'application/x-www-form-urlencoded', 'CF-Connecting-IP': ip, ...headers } });
  const count = () => db.prepare('SELECT count(*) n FROM tries').get().n;
  return { env, seen, go, post, count, evict };
}

test('signed-out page: the password form at its own address, locked down, no script', async () => {
  const { go, seen } = setup();
  const res = await go('/media/a?x=1', { headers: { Accept: 'text/html' } });
  assert.equal(res.status, 200);
  const html = await res.text();
  for (const want of ['<form method="post" action="/__login">', '<label for="password">', 'autocomplete="current-password"', 'autofocus', '>Unlock<', 'font:16px', 'prefers-color-scheme:dark', 'href="https://jonmac.ai/dash/#macframes">Open from the dashboard instead'])
    assert.ok(html.includes(want), want);
  assert.doesNotMatch(html, /<script|role="alert"|\u2014/);
  const nonce = /<style nonce="([\w-]+)">/.exec(html)[1];
  assert.equal(res.headers.get('Content-Security-Policy'), `default-src 'none'; style-src 'nonce-${nonce}'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  assert.equal(res.headers.get('Referrer-Policy'), 'same-origin');
  assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(res.headers.get('X-Robots-Tag'), 'noindex, nofollow');
  assert.deepEqual(res.headers.getSetCookie(), ['__Host-macframes-back=%2Fmedia%2Fa%3Fx%3D1; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax']);
  assert.equal(seen.app, 0);
});

test('signed out: /api/* and anything that is not a page gets 401 JSON, never HTML', async () => {
  const { go } = setup();
  for (const [path, init] of [
    ['/api/projects', { headers: { Accept: 'text/html' } }],
    ...['/api', '/API', '/API/x', '//api/x', '/%61pi/x', '/api%2fx', '/api;x', '/\\api/x', '/%5Capi%5Cx'].map((p) => [p, { headers: { Accept: 'text/html' } }]),
    ['/api/projects', {}], ['/', {}], ['/', { method: 'POST', headers: { Accept: 'text/html' } }],
  ]) {
    const res = await go(path, init);
    assert.equal(res.status, 401, path);
    assert.deepEqual(await res.json(), { code: 'signin_expired', signin: 'https://jonmac.ai/dash/#macframes' });
    assert.equal(res.headers.get('Set-Cookie'), null);
  }
  for (const path of ['/apiary', '/media/api/x', '/%E0%A4%A', '/%']) assert.equal((await go(path, { headers: { Accept: 'text/html' } })).status, 200, path);
});

test('/__login: the right password opens the app; the route itself never reaches the app', async () => {
  const { go, post, seen, count } = setup();
  const form = await go('/__login');
  assert.equal(form.status, 200);
  assert.equal(form.headers.get('Set-Cookie'), null);
  for (const method of ['PUT', 'DELETE', 'HEAD', 'OPTIONS']) assert.equal((await go('/__login', { method, headers: { Origin: HOST } })).status, 405);
  const res = await post(PASSWORD);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('Location'), `${HOST}/`);
  const [cookie, back] = res.headers.getSetCookie();
  assert.match(cookie, /^__Host-macframes=\d+\.[0-9a-f]{64}; Path=\/; Max-Age=43200; HttpOnly; Secure; SameSite=Strict$/);
  assert.match(back, /^__Host-macframes-back=; Path=\/; Max-Age=0;/);
  assert.equal(count(), 0); // the try was given back
  const Cookie = cookie.split(';')[0];
  const again = await go('/__login', { headers: { Cookie } });
  assert.deepEqual([again.status, again.headers.get('Location')], [303, `${HOST}/`]);
  assert.equal(seen.app, 0);
  assert.equal(await (await go('/', { headers: { Cookie } })).text(), 'app');
  assert.equal((await go('/__loginx')).status, 401); // not the gate's own route
  assert.equal(await (await go('/__loginx', { headers: { Cookie } })).text(), 'app');
});

test('a wrong password: 401, the form again, no cookie, nothing echoed or logged', async (t) => {
  const logs = ['log', 'error', 'warn', 'info', 'debug'].map((m) => t.mock.method(console, m, () => {}));
  const { post } = setup();
  for (const [i, bad] of ['', 'zzwrongzz', PASSWORD.slice(0, -1), `${PASSWORD}x`, `${PASSWORD}\0`].entries()) {
    const res = await post(bad, `203.0.113.${i}`);
    assert.equal(res.status, 401);
    assert.equal(res.headers.get('Set-Cookie'), null);
    const html = await res.text();
    assert.match(html, /role="alert">Wrong password<[^]*<form/);
    assert.doesNotMatch(html, /zzwrongzz|m4de/);
  }
  for (const l of logs) assert.equal(l.mock.callCount(), 0);
});

test('a bad request never takes a try: other Origin 403, other type 415, over 1 KB 413, cut off 400', async () => {
  const { post, count } = setup();
  for (const Origin of ['', 'null', 'https://jonmac.ai', 'https://evil.example', 'http://macframes.jonmac.ai', `${HOST}.evil.example`])
    assert.equal((await post(PASSWORD, undefined, { Origin })).status, 403, Origin);
  for (const type of ['', 'application/json', 'text/plain', 'multipart/form-data; boundary=x'])
    assert.equal((await post(PASSWORD, undefined, { 'Content-Type': type })).status, 415, type);
  let sent = 0;
  const endless = () => new ReadableStream({ pull: (c) => { sent += 300; c.enqueue(new Uint8Array(300).fill(97)); } });
  assert.equal((await post('', undefined, {}, endless())).status, 413); // no Content-Length
  assert.equal((await post('', undefined, { 'Content-Length': '5' }, endless())).status, 413); // a false one
  assert.ok(sent < 5000, `read ${sent}`);
  assert.equal((await post('a'.repeat(1100))).status, 413);
  const cut = new ReadableStream({ pull: (c) => c.error(new Error('gone')) });
  assert.equal((await post('', undefined, {}, cut)).status, 400);
  assert.equal(count(), 0);
  assert.equal((await post(PASSWORD, undefined, { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' })).status, 303);
});

test('limit per address: 5 in 15 minutes, also in parallel, also after eviction; blocked tries are not counted', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const { post, count, evict, seen } = setup();
  const all = await Promise.all(Array.from({ length: 10 }, () => post('wrong')));
  assert.deepEqual(all.map((r) => r.status).sort(), [...Array(5).fill(401), ...Array(5).fill(429)]);
  assert.equal(count(), 5);
  assert.deepEqual([...seen.names], ['all']); // one instance for everyone
  t.mock.timers.tick(5 * MIN);
  evict();
  const no = await post(PASSWORD); // even the right one
  assert.equal(no.status, 429);
  assert.equal(no.headers.get('Set-Cookie'), null);
  assert.equal(no.headers.get('Retry-After'), '600');
  assert.match(await no.text(), /Too many tries\. Try again in 10 minutes\. The dashboard link below still works\.[^]*<form/);
  assert.equal((await post(PASSWORD, '203.0.113.2')).status, 303); // another address is fine
  t.mock.timers.tick(10 * MIN);
  assert.equal((await post('wrong')).status, 401);
});

test('limit per address: 15 in 24 hours, so one address cannot lock everyone out', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const { post, count } = setup();
  for (let round = 0; round < 12; round++) {
    for (let i = 0; i < 5; i++) assert.equal((await post('wrong')).status, round < 3 ? 401 : 429);
    t.mock.timers.tick(15 * MIN);
  }
  assert.equal(count(), 15);
  const no = await post(PASSWORD);
  assert.equal(no.status, 429);
  assert.equal(no.headers.get('Retry-After'), String(21 * 3600));
  assert.equal((await post(PASSWORD, '203.0.113.2')).status, 303);
  t.mock.timers.tick(21 * 60 * MIN);
  assert.equal((await post(PASSWORD)).status, 303);
  for (let i = 0; i < 5; i++) assert.equal((await post('wrong')).status, 401); // the right password cleared the address
});

test('a correct password clears its address, but its wrong tries still count overall', async () => {
  const { post, count } = setup();
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 4; i++) assert.equal((await post('wrong')).status, 401);
    assert.equal((await post(PASSWORD)).status, 303);
  }
  assert.equal(count(), 12);
});

test('IPv6 counts by /64, however it is written', async () => {
  const { post } = setup();
  for (const ip of ['2001:db8:0:1::1', '2001:0db8:0000:0001:ffff::2', '2001:DB8:0:1:1:2:3:4', '2001:db8::1:0:0:0:9', '2001:db8:0:1:a::']) assert.equal((await post('wrong', ip)).status, 401, ip);
  assert.equal((await post('wrong', '2001:db8:0:1:9::')).status, 429);
  assert.equal((await post('wrong', '2001:db8:0:2::1')).status, 401);
  assert.equal((await post('wrong', '::1')).status, 401);
});

test('limit overall: 60 in 24 hours from any addresses; old tries are removed', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_800_000_000_000 });
  const { post, count } = setup();
  for (let i = 0; i < 20; i++) await post('wrong', '198.51.100.1'); // one address alone uses up 5 only
  assert.equal(count(), 5);
  for (let i = 0; i < 55; i++) assert.equal((await post('wrong', `203.0.113.${i}`)).status, 401);
  const no = await post(PASSWORD, '192.0.2.1');
  assert.equal(no.status, 429);
  assert.equal(no.headers.get('Retry-After'), '86400');
  assert.match(await no.text(), /Try again in 24 hours\./);
  assert.equal(count(), 60);
  for (const [ms, want] of [[21 * 60 * MIN, '3 hours'], [60 * MIN, '120 minutes'], [119 * MIN, '1 minute']]) {
    t.mock.timers.tick(ms);
    const still = await post(PASSWORD, '192.0.2.1');
    assert.equal(still.status, 429);
    assert.ok((await still.text()).includes(`Try again in ${want}.`), want);
  }
  t.mock.timers.tick(MIN);
  assert.equal((await post('wrong', '192.0.2.1')).status, 401);
  assert.equal(count(), 1);
});

test('the count cannot be reached: 503, the password is not checked', async () => {
  const { env, post } = setup();
  const down = { get: () => ({ fetch: async () => { throw new Error('down'); } }) };
  for (const stub of [down, { get: () => ({ fetch: async () => Response.json({}) }) }, { get: () => { throw new Error('down'); } }]) {
    env.TRIES = { idFromName: () => 1, ...stub };
    const res = await post(PASSWORD);
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('Set-Cookie'), null);
  }
});

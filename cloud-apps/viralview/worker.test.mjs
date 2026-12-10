// The gate at viralview.jonmac.ai: who gets in, what the app is sent, and what comes back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from './worker.js';
import { viralviewTicket } from '../command-center/src/viralview.js';
import { hyperTicket } from '../command-center/src/hyper.js';
import { macframesTicket } from '../command-center/src/macframes.js';
import { handleApi } from '../command-center/src/api.js';

const HOST = 'https://viralview.jonmac.ai';
const KEY = 'real-gate-key';
const DASH_ENV = { SESSION_SECRET: 'test-session-secret-32-bytes-ok!' };
const GOOD = await viralviewTicket(DASH_ENV);

// DASH is the real dashboard API, so the two Workers are tested against each other.
function setup(app) {
  const seen = { checks: [], app: [] };
  const env = {
    GATE_SECRET: 'gate-secret-for-tests-32-bytes-ok',
    MACFRAMES_GATE_KEY: KEY,
    DASH: { fetch: async (u) => { seen.checks.push(String(u)); return handleApi(new Request(u), DASH_ENV, {}); } },
    VIRALVIEW: { fetch: async (r) => { seen.app.push(r); return app ? app(r) : new Response('app', { headers: { 'Content-Type': 'text/html' } }); } },
  };
  const go = (path, init = {}, e = env) => worker.fetch(new Request(`${HOST}${path}`, init), e);
  const signIn = async () => (await go(`/__enter?t=${GOOD}`)).headers.get('Set-Cookie').split(';')[0];
  return { env, seen, go, signIn };
}

test('/__enter: only a live ViralView ticket sets the cookie; a MacFrames or Hyper ticket is refused, without a redirect loop', async () => {
  const { go, seen, env } = setup();
  const res = await go(`/__enter?t=${GOOD}`);
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('Location'), `${HOST}/`);
  assert.equal(res.headers.get('Referrer-Policy'), 'no-referrer');
  assert.match(res.headers.get('Set-Cookie'), /^__Host-viralview=\d+\.[0-9a-f]{64}; Path=\/; Max-Age=43200; HttpOnly; Secure; SameSite=Lax$/);
  assert.deepEqual(seen.checks, [`https://jonmac.ai/dashboard/api/viralview/check?t=${GOOD}`]);
  const hyper = await hyperTicket(DASH_ENV);
  const mf = await macframesTicket(DASH_ENV);
  const old = await viralviewTicket(DASH_ENV, Date.now() - 61_000);
  for (const t of [hyper, mf, old, '', 'x', `${GOOD}%26x=1`, `${GOOD}/../../v1/me`]) {
    const no = await go(`/__enter?t=${t}`, { headers: { Accept: 'text/html' } });
    assert.equal(no.status, 401, t);
    assert.equal(no.headers.get('Set-Cookie'), null, t);
    assert.match(await no.text(), /href="https:\/\/jonmac\.ai\/dash\/#viralview"/);
  }
  assert.equal(seen.checks.length, 4); // malformed tickets never left
  assert.equal((await go(`/__enter?t=${GOOD}`, { method: 'POST' })).status, 405);
  env.DASH = { fetch: async () => { throw new Error('down'); } };
  assert.equal((await go(`/__enter?t=${GOOD}`)).status, 401);
  assert.equal(seen.app.length, 0);
});

test('fail closed: any missing secret or binding is a 503 for everyone, and nothing is forwarded', async () => {
  const { env, seen, go, signIn } = setup();
  const Cookie = await signIn();
  assert.equal((await go('/', { headers: { Cookie } })).status, 200);
  seen.app.length = 0;
  for (const k of ['GATE_SECRET', 'DASH', 'MACFRAMES_GATE_KEY', 'VIRALVIEW']) {
    for (const path of ['/', '/api/projects', '/__login', `/__enter?t=${GOOD}`]) {
      const res = await go(path, { headers: { Cookie } }, { ...env, [k]: undefined });
      assert.equal(res.status, 503, `${k} ${path}`);
      assert.equal(res.headers.get('Set-Cookie'), null);
    }
  }
  assert.equal(seen.app.length, 0);
});

test('what the app is sent: the real gate key, mf_ cookies only, no visitor, proxy or origin headers', async () => {
  const { go, seen, signIn } = setup();
  const cookie = await signIn();
  const res = await go('/api/projects?x=1', {
    headers: {
      Cookie: `jm_vid=track; mf_theme=dark; __Host-viralview-back=%2F; xmf_a=1; ${cookie}; mf_tab=2; _ga=1`,
      'X-MacFrames-Gate': 'spoofed', Origin: HOST, Referer: `${HOST}/p?t=1`, 'CF-Connecting-IP': '203.0.113.9', 'CF-Ray': 'r', 'CDN-Loop': 'cloudflare',
      'X-Forwarded-Host': 'evil.example', 'X-Real-IP': '203.0.113.9', Forwarded: 'for=1', 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Mode': 'cors',
      Accept: 'application/json', Range: 'bytes=0-9', 'X-MacFrames': '1',
    },
  });
  assert.equal(res.status, 200);
  const sent = seen.app[0];
  assert.equal(sent.url, 'http://macframes.internal/api/projects?x=1');
  assert.equal(sent.redirect, 'manual');
  assert.deepEqual(Object.fromEntries(sent.headers), {
    accept: 'application/json', cookie: 'mf_theme=dark; mf_tab=2', range: 'bytes=0-9', 'x-macframes': '1', 'x-macframes-gate': KEY,
  });
  await go('/', { headers: { Cookie: `jm_vid=track; ${cookie}` } });
  assert.equal(seen.app[1].headers.get('Cookie'), null);
});

test('a write or a socket must carry this host as Origin; the body goes through', async () => {
  const { go, seen, signIn } = setup();
  const Cookie = await signIn();
  for (const origin of [undefined, 'https://jonmac.ai', 'https://hyper.jonmac.ai', 'https://evil.example', 'http://viralview.jonmac.ai', 'null']) {
    const headers = { Cookie, ...(origin ? { Origin: origin } : {}) };
    for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) assert.equal((await go('/api/projects', { method, headers })).status, 403, `${method} ${origin}`);
    assert.equal((await go('/', { headers: { ...headers, Upgrade: 'WebSocket' } })).status, 403, `socket ${origin}`);
  }
  assert.equal(seen.app.length, 0);
  const ok = await go('/api/projects', { method: 'POST', body: '{"a":1}', headers: { Cookie, Origin: HOST, 'Content-Type': 'application/json' } });
  assert.equal(ok.status, 200);
  assert.equal(seen.app[0].method, 'POST');
  assert.equal(await seen.app[0].text(), '{"a":1}');
});

test('what comes back: no gate cookie from the app, only its own mf_ cookies; only the app may frame itself', async () => {
  const h = new Headers({ 'X-MacFrames-Gate': KEY });
  for (const c of ['__Host-viralview=9.x; Path=/; Secure', '__Host-viralview-back=%2F; Path=/; Secure', '=__Host-viralview=9.x', 'mf_wide=1; Domain=jonmac.ai', 'other=1', 'mf_ok=1; Path=/; HttpOnly']) h.append('Set-Cookie', c);
  const { go, signIn } = setup(() => new Response('app', { headers: h }));
  const res = await go('/', { headers: { Cookie: await signIn() } });
  assert.deepEqual(res.headers.getSetCookie(), ['mf_ok=1; Path=/; HttpOnly']);
  assert.equal(res.headers.get('X-MacFrames-Gate'), null);
  assert.equal(res.headers.get('Content-Security-Policy'), "frame-ancestors 'self'");
  // Node cannot make a 101, so a stand-in: a socket answer that sets a cookie is refused.
  for (const [headers, want] of [[{}, 101], [{ 'Set-Cookie': '__Host-viralview=9.x' }, 502]]) {
    const s = setup(() => ({ status: 101, headers: new Headers(headers) }));
    assert.equal((await s.go('/ws', { headers: { Cookie: await s.signIn(), Origin: HOST, Upgrade: 'websocket' } })).status, want);
  }
});

test('redirects stay on this host; one to anywhere else is a 502', async () => {
  const at = async (to) => {
    const s = setup(() => new Response(null, { status: 302, headers: { Location: to } }));
    return s.go('/a/b', { headers: { Cookie: await s.signIn() } });
  };
  for (const [to, want] of [['http://macframes.internal/p', '/p'], ['/#/outliers', '/#/outliers'], ['c?x=1', '/a/c?x=1'], [`${HOST}/q`, '/q']]) {
    const res = await at(to);
    assert.equal(res.status, 302, to);
    assert.equal(res.headers.get('Location'), `${HOST}${want}`);
  }
  for (const to of ['https://evil.example/', '//evil.example', '/\\evil.example', 'http://macframes.internal.evil.example/', 'http://127.0.0.1:5200/', 'https://jonmac.ai/', 'javascript:alert(1)']) {
    const res = await at(to);
    assert.equal(res.status, 502, to);
    assert.equal(res.headers.get('Location'), null);
  }
});

test('live updates are not held back, and a video range keeps its status and headers', async () => {
  let push;
  const sse = setup(() => new Response(new ReadableStream({ start(c) { push = c; } }), { headers: { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' } }));
  const live = await sse.go('/api/events', { headers: { Cookie: await sse.signIn() } }); // answers while the stream is still open
  assert.equal(live.headers.get('Content-Type'), 'text/event-stream');
  const reader = live.body.getReader();
  push.enqueue(new TextEncoder().encode('data: 1\n\n'));
  assert.equal(new TextDecoder().decode((await reader.read()).value), 'data: 1\n\n');
  await reader.cancel();
  const range = { 'Content-Range': 'bytes 0-3/10', 'Accept-Ranges': 'bytes', 'Content-Length': '4' };
  const vid = setup(() => new Response('abcd', { status: 206, headers: range }));
  const part = await vid.go('/media/p/a.mp4', { headers: { Cookie: await vid.signIn(), Range: 'bytes=0-3' } });
  assert.equal(part.status, 206);
  for (const [k, v] of Object.entries(range)) assert.equal(part.headers.get(k), v);
  const none = setup(() => new Response(null, { status: 416, headers: { 'Content-Range': 'bytes */10' } }));
  assert.equal((await none.go('/media/p/a.mp4', { headers: { Cookie: await none.signIn() } })).status, 416);
});

test('a PC that cannot be reached reads as offline', async () => {
  const { go, signIn } = setup(() => { throw new Error('tunnel down'); });
  const Cookie = await signIn();
  const nav = await go('/', { headers: { Cookie, Accept: 'text/html' } });
  assert.equal(nav.status, 502);
  assert.match(await nav.text(), /The ViralView preview is not reachable/);
  assert.equal((await go('/api/projects', { headers: { Cookie } })).status, 502);
});

test('wrangler.jsonc: own name and host, no other address, no request logs', () => {
  const cfg = JSON.parse(readFileSync(new URL('./wrangler.jsonc', import.meta.url), 'utf8').replace(/(^|\s)\/\/ .*$/gm, '$1'));
  assert.equal(cfg.name, 'jonmac-viralview');
  assert.deepEqual(cfg.routes, [{ pattern: 'viralview.jonmac.ai', custom_domain: true }]);
  assert.deepEqual([cfg.workers_dev, cfg.preview_urls, cfg.observability.logs.invocation_logs], [false, false, false]);
  assert.deepEqual(cfg.services, [{ binding: 'DASH', service: 'jonmac-command-center' }]);
  assert.deepEqual(cfg.vpc_services, [{ binding: 'VIRALVIEW', service_id: '01a2608c-a212-7b93-8029-aefecb5c9110' }]);
  assert.notEqual(cfg.vpc_services[0].service_id, '01a238de-9955-7b71-86c1-d40e235c87b5'); // not macframes-v3
  assert.equal(cfg.durable_objects, undefined);
});

// iOS Safari: a Strict gate cookie is not sent with the JS of a page opened from another app, so the page stays white.
test('the gate cookie is SameSite=Lax, never Strict', () => {
  const src = readFileSync(new URL('./worker.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /__Host-viralview=[^`]*SameSite=Strict/);
  assert.doesNotMatch(src.replace(/\/\/.*$/gm, ''), /SameSite=Strict/);
});

test('signed out: a page gets a 401 page with the dashboard link, an API call 401 JSON; /__login does not exist', async () => {
  const { go, seen } = setup();
  const nav = await go('/', { headers: { Accept: 'text/html' } });
  assert.equal(nav.status, 401);
  assert.match(await nav.text(), /href="https:\/\/jonmac\.ai\/dash\/#viralview"/);
  const api = await go('/api/projects');
  assert.equal(api.status, 401);
  assert.deepEqual(await api.json(), { code: 'signin_expired', signin: 'https://jonmac.ai/dash/#viralview' });
  for (const path of ['/__login', '/api/x', '/assets/a-12345678.js']) assert.equal((await go(path, { method: 'POST', headers: { Origin: HOST } })).status, 401, path);
  const forged = `__Host-viralview=${Math.floor(Date.now() / 1000) + 3600}.${'0'.repeat(64)}`;
  assert.equal((await go('/', { headers: { Cookie: forged } })).status, 401);
  assert.equal(seen.app.length, 0);
});

test('a MacFrames gate cookie never opens ViralView', async () => {
  const { go, seen } = setup();
  const mf = await import('../macframes/worker.js');
  const env = { GATE_SECRET: 'gate-secret-for-tests-32-bytes-ok', MACFRAMES_GATE_KEY: 'k', MACFRAMES_ACCESS_PASSWORD: 'p', TRIES: {}, MACFRAMES: {},
    DASH: { fetch: async (u) => handleApi(new Request(u), DASH_ENV, {}) } };
  const set = (await mf.default.fetch(new Request(`https://macframes.jonmac.ai/__enter?t=${await macframesTicket(DASH_ENV)}`), env)).headers.get('Set-Cookie').split(';')[0];
  const [, value] = set.split('=');
  assert.equal((await go('/', { headers: { Cookie: `__Host-viralview=${value}` } })).status, 401);
  assert.equal(seen.app.length, 0);
});

// Dashboard 3 MacFrames page (docs/dashboard-3.md): the ticket that opens the app, and the page that sends the tab there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleApi } from '../src/api.js';
import { signSession, hmacHex, COOKIE } from '../src/auth.js';
import { hyperTicket } from '../src/hyper.js';
import { macframesTicket, macframesTicketOk } from '../src/macframes.js';
import { renderMacframes, openMacframes } from '../public/d3/js/macframes.js';

const SECRET = 'test-session-secret-32-bytes-ok!';
const env = { SESSION_SECRET: SECRET };
const api = (path, headers = {}, method = 'GET') => handleApi(new Request(`https://jonmac.ai/dashboard/api${path}`, { method, headers }), env, {});
const session = async () => `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`;
const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');

test('ticket: Jon’s session only; the answer is the app’s entry address with a 60-second ticket the check accepts', async () => {
  assert.equal((await api('/macframes/ticket')).status, 401);
  assert.equal((await api('/macframes/ticket', { Cookie: `${COOKIE}=1.2` })).status, 401);
  assert.equal((await api('/macframes/ticket', { Cookie: await session() }, 'POST')).status, 403);
  const res = await api('/macframes/ticket', { Cookie: await session() });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('Cache-Control'), 'no-store');
  const m = /^https:\/\/macframes\.jonmac\.ai\/__enter\?t=(\d+\.[0-9a-f]{64})$/.exec((await res.json()).url);
  assert.ok(m);
  const ok = await api(`/macframes/check?t=${m[1]}`);
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true });
});

test('check: a Hyper ticket never opens MacFrames or the reverse; nothing else passes', async () => {
  const now = Date.now();
  const sec = Math.floor(now / 1000);
  const good = await macframesTicket(env, now);
  const hyper = await hyperTicket(env, now);
  assert.equal((await api(`/hyper/check?t=${hyper}`)).status, 200);
  assert.equal((await api(`/hyper/check?t=${good}`)).status, 401);
  assert.equal(await macframesTicketOk(env, good, now), true);
  assert.equal(await macframesTicketOk(env, good, now + 60_000), false);
  assert.equal(await macframesTicketOk({ SESSION_SECRET: 'another' }, good, now), false);
  assert.equal(await macframesTicketOk({}, good, now), false);
  const far = `${sec + 3600}.${await hmacHex(SECRET, `macframes.${sec + 3600}`)}`;
  const [exp, sig] = good.split('.');
  for (const t of [hyper, '', 'x', await signSession(SECRET, sec + 30), far, `${Number(exp) + 1}.${sig}`, `${good} `]) {
    const res = await api(`/macframes/check?t=${encodeURIComponent(t)}`);
    assert.equal(res.status, 401, t);
    assert.deepEqual(await res.json(), { ok: false });
  }
});

test('page: the full tab goes to exactly macframes.jonmac.ai, never a frame; signed out shows the sign-in note', async () => {
  const html = renderMacframes(null);
  assert.match(html, /<h1>MacFrames<\/h1>/);
  assert.doesNotMatch(html, /<iframe|—/);
  const open = async (getJson, isConnected = true) => {
    const note = { isConnected, textContent: '', innerHTML: '' };
    const went = [];
    await openMacframes({ querySelector: (s) => (s === '#mfNote' ? note : null) }, getJson, (u) => went.push(u));
    return { note, went };
  };
  const url = 'https://macframes.jonmac.ai/__enter?t=1.abc';
  assert.deepEqual((await open(async () => ({ body: { url } }))).went, [url]);
  assert.deepEqual((await open(async () => ({ body: { url } }), false)).went, []); // Jon left the page
  const out = await open(async () => ({ signedOut: true }));
  assert.match(out.note.innerHTML, /href="\/dash\/"/);
  assert.deepEqual(out.went, []);
  for (const bad of [undefined, 'javascript:alert(1)', 'http://macframes.jonmac.ai/', 'https://macframes.jonmac.ai.evil.example/', 'https://macframes.jonmac.ai@evil.example/', 'https://hyper.jonmac.ai/__enter?t=1', 'https://macframes.jonmac.ai:8443/']) {
    const r = await open(async () => ({ body: { url: bad } }));
    assert.deepEqual(r.went, [], bad);
    assert.match(r.note.textContent, /Could not open MacFrames/);
  }
  assert.match((await open(async () => { throw new Error('answered 500'); })).note.textContent, /answered 500/);
});

test('shell: #macframes asks for one ticket and replaces the tab once, however often the data reloads', async () => {
  const settle = async () => { for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r)); };
  const store = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
  const nodes = new Map();
  const node = () => ({ innerHTML: '', textContent: '', hidden: false, dataset: {}, setAttribute() {}, removeAttribute() {}, getAttribute: () => null, addEventListener() {} });
  const note = { isConnected: true };
  const main = { ...node(), querySelector: (s) => (s === '#mfNote' && main.innerHTML.includes('id="mfNote"') ? note : null) };
  nodes.set('main', main);
  const went = [];
  const asked = [];
  const ticks = [];
  const url = 'https://macframes.jonmac.ai/__enter?t=1.abc';
  const realInterval = globalThis.setInterval;
  Object.assign(globalThis, {
    document: { documentElement: node(), title: '', visibilityState: 'visible', querySelectorAll: () => [], getElementById: (k) => nodes.get(k) || nodes.set(k, node()).get(k), addEventListener() {} },
    window: { addEventListener() {} }, location: { hash: '#macframes', replace: (u) => went.push(u) }, localStorage: store(), sessionStorage: store(),
    fetch: async (u) => { asked.push(String(u)); return Response.json(String(u).endsWith('/macframes/ticket') ? { url } : {}); },
  });
  globalThis.setInterval = (fn) => { ticks.push(fn); return 0; };
  try {
    await import('../public/d3/js/app.js?macframes=1');
    await settle();
    const d2 = () => asked.filter((u) => /\/d2\b/.test(u)).length;
    const before = d2();
    for (let i = 0; i < 2; i++) { for (const fn of ticks) fn(); await settle(); }
    assert.ok(d2() > before, 'the data did reload');
  } finally { globalThis.setInterval = realInterval; }
  assert.equal(globalThis.document.title, 'MacFrames · Jon Mac');
  assert.equal(asked.filter((u) => u.endsWith('/macframes/ticket')).length, 1);
  assert.deepEqual(went, [url]);
});

test('menu: MacFrames sits after Hyper; jonmac.ai/macframes (the Skool link) keeps its one route', () => {
  assert.match(read('../public/d3/index.html'), /Hyper<\/a>\n<a href="#macframes" data-nav="macframes">.*MacFrames<\/a>\n<a href="#personal"/);
  assert.equal(read('../wrangler.jsonc').match(/jonmac\.ai\/macframes/g).length, 1); // macframes.io is its own custom domain
});

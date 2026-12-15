// Qwen on Jon's MacBook Pro: the page's one On/Off button (signed-in) and the Mac's switch script (own device secret).
// Planted: on main these routes, the mbp_qwen data field and the page card do not exist, so every test here fails.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import * as mon from '../src/monitor.js';
import { signSession, COOKIE } from '../src/auth.js';

const PUSH_SECRET = 's'.repeat(40);
const DEVICE_SECRET = 'd'.repeat(64);
const SESSION_SECRET = 'x'.repeat(32);
const ASSETS = { fetch: async (r) => new Response(`asset:${new URL(r.url).pathname}`, { status: 200, headers: { 'Content-Type': 'text/html' } }) };
const ORIGIN = 'https://jonmac.ai';

function makeEnv() {
  const store = new Map();
  const storage = { get: async (k) => store.get(k), put: async (k, v) => { store.set(k, v); } };
  const instance = new mon.GpuMonitor({ storage });
  const GPU_MONITOR = { idFromName: (n) => n, get: () => instance };
  return { env: { ASSETS, GPU_MONITOR, MONITOR_PUSH_SECRET: PUSH_SECRET, MBP_QWEN_SECRET: DEVICE_SECRET, SESSION_SECRET }, instance, store };
}
const call = (env, path, init = {}) => worker.fetch(new Request(ORIGIN + path, init), env, {});
const cookie = async () => `${COOKIE}=${await signSession(SESSION_SECRET, Date.now() + 3600e3)}`;
const press = async (env, body, extra = {}) => call(env, '/monitor/api/mbp-qwen', {
  method: 'POST',
  headers: { Cookie: await cookie(), Origin: ORIGIN, 'Content-Type': 'application/json', ...extra },
  body: typeof body === 'string' ? body : JSON.stringify(body),
});
const device = (env, method = 'GET', body, auth = `Bearer ${DEVICE_SECRET}`) => call(env, '/monitor/api/mbp-qwen/device', {
  method,
  headers: { Authorization: auth, 'Content-Type': 'application/json' },
  ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
});
const data = async (env) => (await call(env, '/monitor/api/data', { headers: { Cookie: await cookie() } })).json();

test('mbp-qwen button: signed out 401, cross-origin or no Origin 403, GET 405', async () => {
  const { env, store } = makeEnv();
  const r = await call(env, '/monitor/api/mbp-qwen', { method: 'POST', headers: { Origin: ORIGIN }, body: '{"desired":"on"}' });
  assert.equal(r.status, 401);
  assert.equal((await press(env, { desired: 'on' }, { Origin: 'https://evil.example' })).status, 403);
  const noOrigin = await call(env, '/monitor/api/mbp-qwen', { method: 'POST', headers: { Cookie: await cookie() }, body: '{"desired":"on"}' });
  assert.equal(noOrigin.status, 403);
  assert.equal((await call(env, '/monitor/api/mbp-qwen', { headers: { Cookie: await cookie() } })).status, 405);
  assert.equal(store.get('mbp_qwen'), undefined, 'nothing stored');
});

test('mbp-qwen button: anything but on/off is 400 and stores nothing', async () => {
  const { env, store } = makeEnv();
  for (const body of [{ desired: 'restart' }, { desired: 'ON' }, { desired: 1 }, {}, { action: 'on' }, 'not json', '[]']) {
    assert.equal((await press(env, body)).status, 400, JSON.stringify(body));
  }
  assert.equal(store.get('mbp_qwen'), undefined);
});

test('mbp-qwen button: signed-in press stores desired; card waits (not pending) until the Mac first reports', async () => {
  const { env, store } = makeEnv();
  const r = await press(env, { desired: 'on' });
  assert.equal(r.status, 200);
  const v = (await r.json()).mbp_qwen;
  assert.equal(v.desired, 'on');
  assert.equal(store.get('mbp_qwen').desired, 'on');
  assert.equal(v.pending, false, 'never reported: waiting, not a stuck change');
  assert.equal(v.state, 'waiting');
});

test('mbp-qwen device: no, wrong, near-miss or GPU1 secret is 401; short server secret is 401', async () => {
  const { env } = makeEnv();
  for (const auth of ['', 'Bearer wrong', `Bearer ${DEVICE_SECRET}x`, DEVICE_SECRET, `Bearer ${PUSH_SECRET}`]) {
    assert.equal((await device(env, 'GET', undefined, auth)).status, 401, auth);
    assert.equal((await device(env, 'POST', { actual: 'on', health: 'ok' }, auth)).status, 401, auth);
  }
  const short = makeEnv();
  short.env.MBP_QWEN_SECRET = 'short';
  assert.equal((await device(short.env, 'GET', undefined, 'Bearer short')).status, 401);
  delete short.env.MBP_QWEN_SECRET;
  assert.equal((await device(short.env, 'GET', undefined, 'Bearer ')).status, 401);
});

test('mbp-qwen device: right secret reads desired; report is shaped; bad state 400; oversize 413', async () => {
  const { env, store } = makeEnv();
  let r = await device(env);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { desired: null });
  await press(env, { desired: 'on' });
  r = await device(env, 'POST', { actual: 'off', health: 'fail', cmd: 'rm -rf /', note: 'x'.repeat(50) });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { desired: 'on' }, 'the answer is only on/off, never a command');
  const rep = store.get('mbp_qwen').report;
  assert.deepEqual(Object.keys(rep).sort(), ['actual', 'health', 'received_at']);
  for (const bad of [{ actual: 'running' }, {}, 'nope', '[]']) assert.equal((await device(env, 'POST', bad)).status, 400, JSON.stringify(bad));
  assert.equal((await device(env, 'POST', JSON.stringify({ actual: 'on', pad: 'x'.repeat(2000) }))).status, 413);
  assert.equal((await device(env, 'PUT', '{}')).status, 405);
});

test('mbp-qwen data: api/data carries the card; On press -> Starting (pending) -> On (done) -> Off press -> Turning off -> Off', async () => {
  const { env } = makeEnv();
  let d = await data(env);
  assert.equal(d.mbp_qwen.state, 'waiting');
  await device(env, 'POST', { actual: 'off', health: 'fail' });
  d = await data(env);
  assert.equal(d.mbp_qwen.state, 'off');
  assert.equal(d.mbp_qwen.next, 'on');
  assert.equal(d.mbp_qwen.online, true);
  await press(env, { desired: 'on' });
  d = await data(env);
  assert.equal(d.mbp_qwen.state, 'starting');
  assert.equal(d.mbp_qwen.pending, true);
  await device(env, 'POST', { actual: 'starting', health: 'fail' });
  assert.equal((await data(env)).mbp_qwen.pending, true);
  await device(env, 'POST', { actual: 'on', health: 'ok' });
  d = await data(env);
  assert.equal(d.mbp_qwen.state, 'on');
  assert.equal(d.mbp_qwen.pending, false);
  assert.equal(d.mbp_qwen.next, 'off');
  await press(env, { desired: 'off' });
  d = await data(env);
  assert.equal(d.mbp_qwen.state, 'stopping');
  assert.equal(d.mbp_qwen.pending, true);
  await device(env, 'POST', { actual: 'off', health: 'fail' });
  d = await data(env);
  assert.equal(d.mbp_qwen.state, 'off');
  assert.equal(d.mbp_qwen.pending, false);
  assert.equal(d.mbp_qwen.next, 'on');
  // a later crash after reaching On shows Error with the button free
  await press(env, { desired: 'on' });
  await device(env, 'POST', { actual: 'on', health: 'ok' });
  await device(env, 'POST', { actual: 'error', health: 'fail' });
  d = await data(env);
  assert.equal(d.mbp_qwen.state, 'error');
  assert.equal(d.mbp_qwen.pending, false);
  assert.ok(d.mbp_qwen.note);
});

test('mbp-qwen view: silent Mac shows offline since its last report (Kelowna time); stuck change turns Error after 5 min', () => {
  assert.equal(typeof mon.mbpQwenView, 'function');
  const t = Date.UTC(2026, 11, 15, 17, 0, 0); // 10:00 Kelowna (UTC-7)
  const rec = { desired: 'off', desired_at: t - 1000, reached_at: t, report: { actual: 'off', health: 'fail', received_at: t } };
  assert.equal(mon.mbpQwenView(rec, t + 10e3).state, 'off');
  const off = mon.mbpQwenView(rec, t + mon.MBP_STALE_MS + 1000);
  assert.equal(off.state, 'offline');
  assert.equal(off.online, false);
  assert.match(off.offline_since_text, /10:00/);
  const stuck = { desired: 'on', desired_at: t - mon.MBP_STUCK_MS - 1000, reached_at: null, report: { actual: 'off', health: 'fail', received_at: t } };
  const v = mon.mbpQwenView(stuck, t + 5000);
  assert.equal(v.state, 'error');
  assert.equal(v.pending, false);
  assert.match(v.note, /5 minutes/);
});

// Planted (stats cards): on main the report drops the stats and the card has no CPU/RAM/VRAM tiles, so these fail.
test('mbp-qwen stats: report with stats is stored and shown on api/data; junk dropped; old report -> null', async () => {
  const { env, store } = makeEnv();
  const stats = { cpu: 12.5, ram_used: 20e9, ram_total: 34359738368, gpu_mem: 24302436352, gpu_busy: 3 };
  assert.equal((await device(env, 'POST', { actual: 'on', health: 'ok', ...stats })).status, 200);
  assert.deepEqual(store.get('mbp_qwen').report.stats, stats);
  let d = await data(env);
  assert.deepEqual(d.mbp_qwen.stats, stats);
  // junk: strings, negatives, out-of-range %, nested objects -> dropped or clamped, never passed through
  await device(env, 'POST', { actual: 'on', health: 'ok', cpu: 250, ram_used: -5, ram_total: '34359738368', gpu_mem: { x: 1 }, gpu_busy: -3, evil: 'rm -rf /' });
  d = await data(env);
  assert.deepEqual(d.mbp_qwen.stats, { cpu: 100, ram_used: null, ram_total: null, gpu_mem: null, gpu_busy: 0 });
  assert.equal(JSON.stringify(env.GPU_MONITOR.get().mbpRec).includes('rm -rf'), false);
  // an old script (no stats) -> null, and the report keeps only actual/health/received_at
  await device(env, 'POST', { actual: 'on', health: 'ok' });
  d = await data(env);
  assert.equal(d.mbp_qwen.stats, null);
  assert.deepEqual(Object.keys(env.GPU_MONITOR.get().mbpRec.report).sort(), ['actual', 'health', 'received_at']);
  for (const junk of [{ cpu: 'x' }, { cpu: NaN }, { ram_used: null }]) assert.equal(mon.shapeMbpStats(junk), null, JSON.stringify(junk));
});

test('mbp-qwen stats: stale or never-reported Mac shows no stats', () => {
  const t = Date.UTC(2026, 11, 15, 17, 0, 0);
  const rec = { desired: null, report: { actual: 'on', health: 'ok', stats: { cpu: 40, ram_used: 1e9, ram_total: 2e9, gpu_mem: 5e8, gpu_busy: 9 }, received_at: t } };
  assert.equal(mon.mbpQwenView(rec, t + 5000).stats.cpu, 40);
  assert.equal(mon.mbpQwenView(rec, t + mon.MBP_STALE_MS + 1000).stats, null);
  assert.equal(mon.mbpQwenView({}, t).stats, null);
});

test('mbp-qwen stats page: CPU, RAM and VRAM (shared) tiles from q.stats, "no data" when missing', () => {
  const html = readFileSync(new URL('../public/monitor/index.html', import.meta.url), 'utf8');
  const fn = html.slice(html.indexOf('function mbpPanel'));
  assert.match(fn, /q\.stats/);
  assert.match(fn, /tile\('CPU'/);
  assert.match(fn, /tile\('RAM'/);
  assert.match(fn, /VRAM \(shared\)/);
  assert.match(fn, /'no data'/);
  assert.match(fn, /no separate VRAM/);
});

test('mbp-qwen page: card "Qwen on MacBook Pro" with one button posting to api/mbp-qwen, textContent only', () => {
  const html = readFileSync(new URL('../public/monitor/index.html', import.meta.url), 'utf8');
  assert.match(html, /Qwen on MacBook Pro/);
  assert.match(html, /fetch\('api\/mbp-qwen'/);
  assert.match(html, /d\.mbp_qwen/);
  assert.match(html, /Turn on/);
  assert.match(html, /Turn off/);
  assert.match(html, /Mac offline since/);
  assert.doesNotMatch(html, /innerHTML|insertAdjacentHTML|document\.write/);
});

test('mbp-qwen Mac script: fixed actions only, secret never on the command line, plist has no secret', () => {
  const sh = readFileSync(new URL('../mac/qwen-switch.sh', import.meta.url), 'utf8');
  const plist = readFileSync(new URL('../mac/com.jonmac.qwen-switch.plist', import.meta.url), 'utf8');
  assert.match(sh, /^#!\/bin\/zsh/);
  assert.doesNotMatch(sh, /\beval\b|\bsource\b|^\s*\.\s/m, 'never runs text from the server or the conf');
  assert.match(sh, /-K -/, 'secret goes to curl on stdin');
  assert.doesNotMatch(sh, /-H\s+["']?Authorization:.*\$/, 'no secret in argv');
  assert.match(sh, /com\.jonmac\.warmind-llama/);
  assert.match(sh, /bootout/);
  assert.match(sh, /bootstrap/);
  assert.match(plist, /<string>com\.jonmac\.qwen-switch<\/string>/);
  assert.match(plist, /<key>StartInterval<\/key>\s*<integer>10<\/integer>/);
  assert.doesNotMatch(plist + sh, /[0-9a-f]{40,}/i, 'no secret checked in');
});

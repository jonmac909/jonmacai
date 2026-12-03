// Dashboard 3 Gemini page (card t_0ee83229d3e644dd): nav entry, route, gemini_usage feed API, and renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleApi } from '../src/api.js';
import { sha256Hex } from '../src/bots.js';
import { signSession, COOKIE } from '../src/auth.js';
import { sqliteD1 } from './sqlited1.mjs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const SECRET = 'test-session-secret-32-bytes-ok!';

async function makeEnv() {
  const db = sqliteD1();
  const tok = async (bot, ch) => {
    const raw = `ccb_${ch.repeat(43)}`;
    await db.prepare('INSERT INTO bot_tokens (bot, token_hash, created_at) VALUES (?, ?, ?)').bind(bot, await sha256Hex(raw), '2026-11-28T00:00:00Z').run();
    return raw;
  };
  return {
    env: { DB: db, SESSION_SECRET: SECRET },
    tokens: { developer: await tok('developer', 'd'), ana: await tok('ana', 'a'), sponsors: await tok('sponsors', 's') },
  };
}

async function call(env, tokens, method, path, { bot, jon, body } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (bot) headers.Authorization = `Bearer ${tokens[bot]}`;
  if (jon) {
    headers.Cookie = `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`;
    if (method !== 'GET') headers['X-CC'] = '1';
  }
  const res = await handleApi(new Request(`https://jonmac.ai/dashboard/api${path}`, {
    method, headers, body: body === undefined ? undefined : JSON.stringify(body),
  }), env);
  return { status: res.status, body: await res.json() };
}

const SAMPLE_FEED = {
  updatedAt: '2026-11-28T10:30:00-08:00',
  activeId: 'a01084834100',
  accounts: [
    {
      id: 'a01084834100', email: 'a01084834100@gmail.com', status: 'ok', active: true, source: 'api',
      fiveHour: { usedPct: 12, remainingPct: 88, resetsAt: '2026-11-28T15:00:00-08:00' },
      weekly: { usedPct: 45, remainingPct: 55, resetsAt: '2026-12-04T00:00:00-08:00' },
      error: null,
    },
    {
      id: 'a01084834101', email: 'a01084834101@gmail.com', status: 'ok', active: false, source: 'api',
      fiveHour: { usedPct: 78, remainingPct: 22, resetsAt: '2026-11-28T14:15:00-08:00' },
      weekly: { usedPct: 60, remainingPct: 40, resetsAt: '2026-12-03T00:00:00-08:00' },
      error: null,
    },
    {
      id: 'a01084834102', email: 'a01084834102@gmail.com', status: 'limited', active: false, source: 'api',
      fiveHour: { usedPct: 100, remainingPct: 0, resetsAt: '2026-11-28T13:00:00-08:00' },
      weekly: { usedPct: 92, remainingPct: 8, resetsAt: '2026-12-01T00:00:00-08:00' },
      error: null,
    },
    {
      id: 'a01084834103', email: 'a01084834103@gmail.com', status: 'ok', active: false, source: 'fallback',
      fiveHour: { usedPct: null, remainingPct: null, resetsAt: '2026-11-28T16:00:00-08:00' },
      weekly: { usedPct: null, remainingPct: null, resetsAt: null },
      error: null,
    },
    {
      id: 'a01084834104', email: 'a01084834104@gmail.com', status: 'error', active: false, source: 'api',
      fiveHour: null, weekly: null, error: 'Token expired',
    },
    {
      id: 'a01084834105', email: 'a01084834105@gmail.com', status: 'ok', active: false, source: 'api',
      fiveHour: { usedPct: 0, remainingPct: 100, resetsAt: null },
      weekly: { usedPct: 10, remainingPct: 90, resetsAt: '2026-12-05T00:00:00-08:00' },
      error: null,
    },
  ],
};

test('rail has one Gemini link, app.js routes #gemini to renderGemini with GET /dashboard/api/v1/feeds/gemini_usage, and CSS has .gm rules', () => {
  const index = read('../public/d3/index.html');
  assert.equal((index.match(/data-nav="gemini"/g) || []).length, 1);
  assert.match(index, /<a href="#gemini" data-nav="gemini">.*<\/svg>Gemini<\/a>/);
  const app = read('../public/d3/js/app.js');
  assert.match(app, /import \{ renderGemini, feedStamp \} from '\.\/gemini\.js';/);
  assert.match(app, /gemini: 'Gemini'/);
  assert.match(app, /getJson\('\/dashboard\/api\/v1\/feeds\/gemini_usage'\)/);
  const css = read('../public/d3/css/d3.css');
  for (const cls of ['gmtbl', 'gmbar', 'gmact', 'gmfb']) assert.match(css, new RegExp(`\\.d3 \\.${cls}\\b`), cls);
});

test('gemini_usage feed API: allows developer and ana to PUT, Jon to GET, rejects bad shapes and unauthorized bots', async () => {
  const { env, tokens } = await makeEnv();
  assert.equal((await call(env, tokens, 'GET', '/v1/feeds/gemini_usage', { jon: true })).body.feed, null);
  assert.equal((await call(env, tokens, 'PUT', '/v1/feeds/gemini_usage', { bot: 'sponsors', body: SAMPLE_FEED })).status, 403);
  assert.equal((await call(env, tokens, 'PUT', '/v1/feeds/gemini_usage', { bot: 'developer', body: { accounts: 'nope' } })).status, 400);
  assert.equal((await call(env, tokens, 'PUT', '/v1/feeds/gemini_usage', {
    bot: 'developer', body: { accounts: [{ id: 'a1' }, { id: 'a1' }] },
  })).status, 400);
  assert.equal((await call(env, tokens, 'PUT', '/v1/feeds/gemini_usage', {
    bot: 'developer', body: { accounts: [{ id: 'a1', fiveHour: { usedPct: 'lots' } }] },
  })).status, 400);

  const put = await call(env, tokens, 'PUT', '/v1/feeds/gemini_usage', { bot: 'developer', body: SAMPLE_FEED });
  assert.equal(put.status, 201);
  const got = await call(env, tokens, 'GET', '/v1/feeds/gemini_usage', { jon: true });
  assert.equal(got.status, 200);
  assert.equal(got.body.feed.data.accounts.length, 6);
  assert.equal(got.body.feed.data.activeId, 'a01084834100');
  assert.equal(got.body.feed.data.accounts[3].source, 'fallback');
  assert.equal(got.body.feed.data.accounts[3].fiveHour.usedPct, null);
});

test('renderGemini: renders 6 accounts, Active badge, 5h & weekly limits, fallback state, and graceful empty/loading states', async () => {
  const { renderGemini } = await import('../public/d3/js/gemini.js');
  const html = renderGemini(null, { ok: true, feed: { data: SAMPLE_FEED, createdAt: '2026-11-28T18:30:00.000Z' } }, { now: Date.parse('2026-11-28T18:40:00Z') });
  assert.match(html, /<h1>Gemini<\/h1>/);
  assert.match(html, /6 accounts/);
  assert.match(html, /Data from Nov 28, 11:30 AM/);
  const expectedVan = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Vancouver', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(SAMPLE_FEED.updatedAt));
  assert.ok(html.includes(expectedVan), `expected America/Vancouver time "${expectedVan}"`);
  for (const acc of SAMPLE_FEED.accounts) {
    assert.ok(html.includes(acc.email), `missing ${acc.email}`);
  }
  assert.equal((html.match(/class="pill ok gmact"/g) || []).length, 1, 'only one active badge');
  assert.match(html, /12%/);
  assert.match(html, /45%/);
  assert.match(html, /100%/);
  assert.match(html, /92%/);
  assert.match(html, /fallback/i);
  assert.match(html, /Token expired/);
  assert.doesNotMatch(html, /NaN|null%|undefined/);

  // Loading, error, null feed, and empty accounts list
  assert.match(renderGemini(null, undefined), /Loading/);
  assert.match(renderGemini(null, { error: 'boom' }), /Could not load Gemini usage/);
  assert.match(renderGemini(null, { ok: true, feed: null }), /No Gemini usage feed/);
  assert.match(renderGemini(null, { ok: true, feed: { data: { accounts: [] } } }), /No Gemini accounts/);

  // Escapes untrusted content
  const xss = renderGemini(null, {
    ok: true,
    feed: { data: { accounts: [{ id: '<img onerror=1>', email: '<script>x</script>', status: 'error', active: false, error: '<b>bad</b>' }] } },
  });
  assert.doesNotMatch(xss, /<script>|<img|<b>bad<\/b>/);
});

// ---- Refresh button (Jon, 2026-11-28): a click queues gemini.refresh for GPU1, whose claimer runs gemini_usage.py ----

test('gemini.refresh: Jon queues it for gpu1 (not done on the Worker), a second click joins it, gpu1 claims it, no session is refused', async () => {
  const { env, tokens } = await makeEnv();
  env.MACHINE_TOKEN_GPU1 = 'gpu1-machine-token-for-tests-0123456789';
  const first = await call(env, tokens, 'POST', '/actions', { jon: true, body: { kind: 'gemini.refresh', payload: {}, idemKey: 'gemini:1' } });
  assert.equal(first.status, 200);
  assert.equal(first.body.status, 'queued');
  const row = await env.DB.prepare('SELECT target, status FROM actions WHERE id = ?').bind(first.body.id).first();
  assert.deepEqual({ ...row }, { target: 'gpu1', status: 'queued' });
  const again = await call(env, tokens, 'POST', '/actions', { jon: true, body: { kind: 'gemini.refresh', payload: {}, idemKey: 'gemini:2' } });
  assert.equal(again.body.id, first.body.id);
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM actions WHERE kind = 'gemini.refresh'").first();
  assert.equal(n.n, 1);
  const anon = await handleApi(new Request('https://jonmac.ai/dashboard/api/actions', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CC': '1' }, body: JSON.stringify({ kind: 'gemini.refresh', payload: {} }),
  }), env);
  assert.equal(anon.status, 401);
  const claim = await handleApi(new Request('https://jonmac.ai/dashboard/api/actions/claim', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.MACHINE_TOKEN_GPU1}` }, body: JSON.stringify({ machine: 'gpu1' }),
  }), env);
  const got = (await claim.json()).actions.map((a) => a.kind);
  assert.deepEqual(got, ['gemini.refresh']);
  const done = await handleApi(new Request(`https://jonmac.ai/dashboard/api/actions/${first.body.id}/complete`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.MACHINE_TOKEN_GPU1}` }, body: JSON.stringify({ ok: true, result: { exit: 0 } }),
  }), env);
  assert.equal(done.status, 200);
  const third = await call(env, tokens, 'POST', '/actions', { jon: true, body: { kind: 'gemini.refresh', payload: {}, idemKey: 'gemini:3' } });
  assert.notEqual(third.body.id, first.body.id); // finished, so a new click queues a new run
});

test('renderGemini: a reset time in the past shows "Reset, refresh pending" instead of the stale %, plus data age and the Refresh button states', async () => {
  const { renderGemini, feedStamp } = await import('../public/d3/js/gemini.js');
  const resp = { ok: true, feed: { data: SAMPLE_FEED, createdAt: '2026-11-28T18:30:00.000Z' } };
  const late = renderGemini(null, resp, { now: Date.parse('2026-11-28T22:20:00Z') }); // past the second account's 5h reset (14:15 -08:00 = 22:15Z), before the first's (23:00Z)
  const row1 = late.split('<tr').find((r) => r.includes('a01084834101@gmail.com'));
  assert.match(row1, /Reset, refresh pending/);
  assert.doesNotMatch(row1, /78%/); // the old 5h number is gone
  assert.match(row1, /60%/); // weekly reset still ahead: its % stays
  assert.match(late, /data-gmrefresh/);
  assert.match(late, />Refresh</);
  assert.match(late, /Data from Nov 28, 11:30 AM/);
  const busy = renderGemini(null, resp, { now: Date.parse('2026-11-28T18:40:00Z'), refresh: { state: 'busy' } });
  assert.match(busy, /data-gmrefresh disabled/);
  assert.match(busy, /Refreshing…/);
  assert.match(busy, /gmspin/);
  assert.doesNotMatch(busy, /Reset, refresh pending/);
  assert.match(renderGemini(null, resp, { refresh: { state: 'done' } }), /Updated/);
  assert.match(renderGemini(null, resp, { refresh: { state: 'fail', msg: 'No new data after 90 s' } }), /No new data after 90 s/);
  assert.equal(feedStamp(resp), '2026-11-28T18:30:00.000Z');
  assert.equal(feedStamp(null), '');
  const app = read('../public/d3/js/app.js');
  assert.match(app, /kind: 'gemini\.refresh'/);
  assert.match(app, /data-gmrefresh/);
  assert.match(app, /GM_WAIT_MS = 90000/);
  assert.match(app, /renderGemini\(S\.d2, S\.gemini, \{ refresh: S\.ui\.gmRefresh/);
});

test('GPU1 claimer: gemini.refresh runs gemini_usage.py once for all claimed requests and completes each with the exit code only', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const py = process.platform === 'win32' ? 'python' : 'python3';
  const code = [
    'import sys, types',
    "sys.path.insert(0, 'collectors/lib'); sys.path.insert(0, 'collectors/gpu1')",
    "sys._base_executable = 'BASE-PY'",
    'import run',
    'done, calls = [], []',
    'run.complete = lambda base, token, aid, ok, result: done.append((aid, ok, result))',
    "fake = lambda cmd, **kw: (calls.append(cmd), types.SimpleNamespace(returncode=0, stdout=b'secret-ish', stderr=b''))[1]",
    "print(run.gemini_refresh('b', 't', [{'id': 'a1'}, {'id': 'a2'}], run=fake))",
    "print(len(calls), calls[0][-1].endswith('gemini_usage.py'), calls[0][1])",
    "print(calls[0][0] == 'BASE-PY')",  // the venv's base Python (has tzdata), never the venv's own
    'print(done)',
    "print(run.gemini_refresh('b', 't', [], run=fake), len(calls))",
    "bad = lambda cmd, **kw: types.SimpleNamespace(returncode=2, stdout=b'', stderr=b'')",
    "run.gemini_refresh('b', 't', [{'id': 'a3'}], run=bad); print(done[-1])",
  ].join('\n');
  const r = spawnSync(py, ['-I', '-c', code], { encoding: 'utf8', cwd: root });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(r.stdout.trim().split(/\r?\n/), [
    'True',
    '1 True -I',
    'True',
    "[('a1', True, {'exit': 0}), ('a2', True, {'exit': 0})]",
    'None 1',
    "('a3', False, {'exit': 2})",
  ]);
});

test('renderGemini: active account at weekly 100% with 5h blank goes red (2026-12-03 Neon down), 5h 100% too, stale or inactive does not', async () => {
  const { renderGemini } = await import('../public/d3/js/gemini.js');
  const now = Date.parse('2026-12-03T22:00:00Z');
  const acc = (over) => ({ id: 'a1', email: 'a1@gmail.com', status: 'ok', active: true, source: 'api', error: null,
    fiveHour: { usedPct: null, remainingPct: null, resetsAt: null }, weekly: { usedPct: 30, remainingPct: 70, resetsAt: '2026-12-08T19:19:00-08:00' }, ...over });
  const row = (a) => renderGemini(null, { ok: true, feed: { data: { accounts: [a] } } }, { now }).split('<tr').find((r) => r.includes('a1@gmail.com'));
  const weeklyFull = row(acc({ weekly: { usedPct: 100, remainingPct: 0, resetsAt: '2026-12-08T19:19:00-08:00' } }));
  assert.match(weeklyFull, /class="is-active gmdown"/);
  assert.match(weeklyFull, /pill bad gmact gmdown/);
  assert.match(weeklyFull, /limit hit/);
  assert.match(weeklyFull, /100%/);
  const fiveFull = row(acc({ fiveHour: { usedPct: 100, remainingPct: 0, resetsAt: '2026-12-03T23:00:00Z' } }));
  assert.match(fiveFull, /gmdown/);
  assert.doesNotMatch(row(acc({})), /gmdown/); // healthy active account stays green
  assert.doesNotMatch(row(acc({ active: false, weekly: { usedPct: 100, remainingPct: 0, resetsAt: '2026-12-08T19:19:00-08:00' } })), /gmdown/);
  assert.doesNotMatch(row(acc({ weekly: { usedPct: 100, remainingPct: 0, resetsAt: '2026-12-01T00:00:00Z' } })), /gmdown/); // reset passed: stale %
  assert.match(read('../public/d3/css/d3.css'), /\.d3 \.gmtbl tbody tr\.gmdown\{/);
});

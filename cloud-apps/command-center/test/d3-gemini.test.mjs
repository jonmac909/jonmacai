// Dashboard 3 Gemini page (card t_0ee83229d3e644dd): nav entry, route, gemini_usage feed API, and renderer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { handleApi } from '../src/api.js';
import { sha256Hex } from '../src/bots.js';
import { signSession, COOKIE } from '../src/auth.js';
import { sqliteD1 } from './sqlited1.mjs';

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
  assert.match(app, /import \{ renderGemini \} from '\.\/gemini\.js';/);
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
  const html = renderGemini(null, { ok: true, feed: { data: SAMPLE_FEED, createdAt: '2026-11-28T18:30:00.000Z' } });
  assert.match(html, /<h1>Gemini<\/h1>/);
  assert.match(html, /6 accounts/);
  assert.match(html, /Last updated/i);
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

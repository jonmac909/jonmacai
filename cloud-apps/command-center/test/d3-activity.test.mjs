// Dashboard 3 Team activity page (card t_607e90c017a04cc8): nav entry, route, team_activity feed API, and renderer.
// Planted: a bad shape is 400; a gap (null) renders as "Gap: reason", never 0; names are escaped; no session is refused.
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
    await db.prepare('INSERT INTO bot_tokens (bot, token_hash, created_at) VALUES (?, ?, ?)').bind(bot, await sha256Hex(raw), '2026-12-18T00:00:00Z').run();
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

const day = (date, m, r, a, extra = {}) => ({ date, manualJon: m, manualTeam: 1, routine: r, automation: a, unclassified: 0, manual: m + 1, auto: r + a, helpers: 0, ...extra });
const GAP_DAY = { date: '2026-12-12', manualJon: null, manualTeam: null, routine: null, automation: null, unclassified: null, manual: null, auto: null, helpers: 0, gap: 'history not imported yet' };
const SAMPLE = {
  window: { from: '2026-12-11', to: '2026-12-18', asOf: '2026-12-18T17:25-07:00', tz: 'America/Vancouver', partialDay: '2026-12-18' },
  team: { days: [day('2026-12-11', 10, 5, 3), day('2026-12-18', 2, 1, 1)] },
  bots: [
    {
      name: 'Olivia', slug: 'developer', model: 'claude-opus-5-5',
      days: [day('2026-12-11', 4, 2, 0), GAP_DAY],
      totals: { manualJon: 4, manualTeam: 1, routine: 2, automation: 0, unclassified: 0, manual: 5, auto: 2, helpers: 3 },
      routines: [{ name: 'Morning check', schedule: 'daily 08:00', active: true, runs: 7, ok: 6, failed: 1, other: 0, scheduled: 7, script: 0, webhookReceipts: 0 }],
      skills: [{ name: 'build-on-request', n: 9, kind: 'team' }],
      tools: [{ name: 'Bash', n: 40 }],
      mcps: [{ name: 'openbot', n: 5 }],
      cards: { count: 4, fromDashboard: 3, fromToolCalls: 2 },
      gaps: [{ what: 'tools', reason: 'antigravity history imported only up to Dec 18 09:05' }],
    },
    {
      name: '<img src=x onerror=alert(1)>', slug: null, model: null,
      days: [day('2026-12-11', 0, 0, 1)],
      totals: { manualJon: 0, manualTeam: 1, routine: 0, automation: 1, unclassified: 0, manual: 1, auto: 1, helpers: 0 },
      routines: [{ name: '<script>x</script>', schedule: 'daily 09:00', active: false, runs: 0, ok: 0, failed: 0 }],
      skills: [], tools: [{ name: '"><b>t</b>', n: 1 }], mcps: [],
      cards: { count: null, fromDashboard: null, fromToolCalls: 0 },
      gaps: [{ what: 'cards', reason: 'no dashboard slug <b>x</b>' }],
    },
  ],
  gaps: [],
};

test('rail has one Team activity link after Gemini, app.js routes #activity to renderActivity with GET /dashboard/api/v1/feeds/team_activity, CSS has .ta rules', () => {
  const index = read('../public/d3/index.html');
  assert.equal((index.match(/data-nav="activity"/g) || []).length, 1);
  assert.match(index, /data-nav="gemini">.*Gemini<\/a>\n<a href="#activity" data-nav="activity">.*<\/svg>Team activity<\/a>/);
  const app = read('../public/d3/js/app.js');
  assert.match(app, /import \{ renderActivity \} from '\.\/activity\.js';/);
  assert.match(app, /activity: 'Team activity'/);
  assert.match(app, /getJson\('\/dashboard\/api\/v1\/feeds\/team_activity'\)/);
  const css = read('../public/d3/css/d3.css');
  for (const cls of ['tabar', 'tatbl', 'tagap', 'taday']) assert.match(css, new RegExp(`\\.d3 \\.${cls}\\b`), cls);
});

test('team_activity feed API: developer and ana PUT, Jon GETs, no session is refused, bad shapes are 400, gaps stay null', async () => {
  const { env, tokens } = await makeEnv();
  assert.equal((await call(env, tokens, 'GET', '/v1/feeds/team_activity')).status, 401);
  assert.equal((await call(env, tokens, 'GET', '/v1/feeds/team_activity', { jon: true })).body.feed, null);
  assert.equal((await call(env, tokens, 'PUT', '/v1/feeds/team_activity', { bot: 'sponsors', body: SAMPLE })).status, 403);
  const bad = async (body) => (await call(env, tokens, 'PUT', '/v1/feeds/team_activity', { bot: 'developer', body })).status;
  assert.equal(await bad({ ...SAMPLE, window: 'x' }), 400);
  assert.equal(await bad({ ...SAMPLE, bots: 'nope' }), 400);
  assert.equal(await bad({ ...SAMPLE, bots: [SAMPLE.bots[0], SAMPLE.bots[0]] }), 400);
  assert.equal(await bad({ ...SAMPLE, team: { days: [{ ...day('2026-12-11', 1, 1, 1), routine: 'lots' }] } }), 400);
  assert.equal(await bad({ ...SAMPLE, team: { days: [{ ...day('2026-12-11', 1, 1, 1), routine: -1 }] } }), 400);
  assert.equal(await bad({ ...SAMPLE, bots: Array.from({ length: 41 }, (_, i) => ({ ...SAMPLE.bots[0], name: `b${i}` })) }), 400);
  assert.equal(await bad({ ...SAMPLE, bots: [{ ...SAMPLE.bots[0], tools: Array.from({ length: 41 }, (_, i) => ({ name: `t${i}`, n: 1 })) }] }), 400);

  const put = await call(env, tokens, 'PUT', '/v1/feeds/team_activity', { bot: 'developer', body: { ...SAMPLE, bots: [{ ...SAMPLE.bots[0], secretUrl: 'https://hooks.example/abc' }, SAMPLE.bots[1]] } });
  assert.equal(put.status, 201);
  assert.equal((await call(env, tokens, 'PUT', '/v1/feeds/team_activity', { bot: 'ana', body: SAMPLE })).status, 201);
  const got = await call(env, tokens, 'GET', '/v1/feeds/team_activity', { jon: true });
  assert.equal(got.status, 200);
  const data = got.body.feed.data;
  assert.equal(data.bots.length, 2);
  assert.equal(data.bots[0].days[1].routine, null, 'a gap stays null, not 0');
  assert.equal(data.bots[0].days[1].gap, 'history not imported yet');
  assert.equal(data.bots[1].cards.count, null);
  assert.ok(!JSON.stringify(put.body).includes('hooks.example'), 'unknown fields are dropped');
});

test('renderActivity: totals, per-day bars, bot table, routines, skills, tools, and gaps as "Gap: reason" not 0', async () => {
  const { renderActivity } = await import('../public/d3/js/activity.js');
  const html = renderActivity(null, { ok: true, feed: { data: SAMPLE, createdAt: '2026-12-19T00:30:00.000Z' } });
  assert.match(html, /<h1>Team activity<\/h1>/);
  assert.match(html, /2 bots/);
  assert.match(html, /Morning check/);
  assert.match(html, /daily 08:00/);
  assert.match(html, /build-on-request/);
  assert.match(html, /Bash/);
  assert.match(html, /class="tabar"/);
  assert.match(html, /\(so far\)/);
  assert.match(html, /Gap: history not imported yet/);
  assert.match(html, /Gap: no card source/);
  // the gap day's bar row must not show a 0 total
  const gapRow = html.split('<div class="taday">').find((r) => r.includes('Dec 12'));
  assert.ok(gapRow && gapRow.includes('Gap:'), 'gap day shows Gap');
  assert.ok(!/<span class="tanum">0<\/span>/.test(gapRow), 'gap day is not 0');
  // Team manual total = 11 + 3 = 14; automatic share = (5+3+1+1)/(14+10) = 42%
  assert.match(html, /<b class="tastat">14<\/b>/);
  assert.match(html, /42%/);
});

test('renderActivity: escapes bot, routine, tool and gap text', async () => {
  const { renderActivity } = await import('../public/d3/js/activity.js');
  const html = renderActivity(null, { ok: true, feed: { data: SAMPLE } });
  assert.ok(!html.includes('<img src=x'), 'bot name escaped');
  assert.ok(!html.includes('<script>x</script>'), 'routine name escaped');
  assert.ok(!html.includes('"><b>t</b>'), 'tool name escaped');
  assert.ok(!html.includes('slug <b>x</b>'), 'gap reason escaped');
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
});

test('renderActivity: loading, error and empty states', async () => {
  const { renderActivity } = await import('../public/d3/js/activity.js');
  assert.match(renderActivity(null, undefined), /Loading/);
  assert.match(renderActivity(null, { error: 'boom <x>' }), /Could not load team activity: boom &lt;x&gt;/);
  assert.match(renderActivity(null, { ok: true, feed: null }), /No team activity feed posted yet/);
});

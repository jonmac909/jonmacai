// t_b186ff189c6741d1 (11-30): Sydney's daily insights doc (POST/GET /track2/insights, shown escaped) and Skool short-link
// sales on their piece rows (tr_slug_pieces). Planted faults: HTML in a doc must not render; a slug sale must not count twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sha256Hex } from '../src/bots.js';
import { mdLite } from '../public/d3/js/track.js';
import { sqliteD1 } from './sqlited1.mjs';

const BOT = `ccb_${'research'.padEnd(43, 'x')}`;
const iso = (ms) => new Date(ms).toISOString();
async function env0() {
  const db = sqliteD1();
  await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'research', 'x').run();
  return { DB: db, SESSION_SECRET: 'test-session-secret-32-bytes-ok!' };
}
async function call(env, method, path, body, auth = true) {
  const h = new Headers({ 'User-Agent': 'node-test' });
  if (auth) h.set('Authorization', `Bearer ${BOT}`);
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}

test('insights doc: POST then GET returns it, one per day, bot only', async () => {
  const env = await env0();
  assert.equal((await call(env, 'POST', '/insights', { text: 'x' }, false)).status, 401);
  assert.equal((await call(env, 'POST', '/insights', { date: '2026-13-01', text: 'x' })).status, 400);
  assert.equal((await call(env, 'GET', '/insights')).body.doc, null);
  assert.equal((await call(env, 'POST', '/insights', { date: '2026-11-29', text: '# Old' })).status, 200);
  assert.equal((await call(env, 'POST', '/insights', { date: '2026-11-30', text: '# First' })).status, 200);
  const r = await call(env, 'POST', '/insights', { date: '2026-11-30', text: '# Track 11-30\n- works' });
  assert.equal(r.body.doc.by, 'research');
  const g = (await call(env, 'GET', '/insights')).body.doc;
  assert.deepEqual([g.date, g.text], ['2026-11-30', '# Track 11-30\n- works'], 'latest day, second post replaced the first');
  assert.equal((await call(env, 'GET', '/insights?date=2026-11-29')).body.doc.text, '# Old');
});

test('insights doc: HTML is escaped, simple markdown kept', () => {
  const h = mdLite('# Head <img src=x onerror=alert(1)>\n- **big** <script>bad()</script>\n| a | b |\n|---|---|\n| <b>1</b> | `c` |');
  assert.ok(!/<img|<script|<b>1/.test(h), h);
  assert.ok(h.includes('&lt;script&gt;') && h.includes('<h3>Head &lt;img') && h.includes('<li><b>big</b>') && h.includes('<th>a</th>') && h.includes('<td>&lt;b&gt;1&lt;/b&gt;</td>') && h.includes('<code>c</code>'));
});

test('slug sale shows on its piece row; tiles and totals unchanged', async () => {
  const env = await env0();
  const db = env.DB;
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  const now = Date.now();
  const p = (await call(env, 'POST', '/pieces', { platform: 'youtube', external_id: 'TlZK_qF2qCI', title: 'I Tested Gemini 4 Neon', url: 'https://www.youtube.com/watch?v=TlZK_qF2qCI' })).body.piece;
  await call(env, 'POST', '/pieces', { platform: 'youtube', external_id: 'other', title: 'Other video' });
  const before = { home: (await call(env, 'GET', '/home?range=7d')).body };
  await run("INSERT INTO tr_skool_members (member_id, name, status, ltv_cents, updated_at, joined_from) VALUES ('m1', 'A', 'active', 0, 'x', 'external:youtube.com')");
  await run("INSERT INTO tr_skool_members (member_id, name, status, ltv_cents, updated_at, joined_from) VALUES ('m2', 'B', 'active', 0, 'x', 'direct:')");
  await run("INSERT INTO tr_skool_members (member_id, name, status, ltv_cents, updated_at, joined_from) VALUES ('m3', 'C', 'active', 0, 'x', 'external:instagram.com')");
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:m1:join:1', 'skool', 'join', 39, 'USD', ?, 'x')", iso(now - 3600e3));
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:m2:join:2', 'skool', 'join', 9, 'USD', ?, 'x')", iso(now - 1800e3));
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:m3:join:3', 'skool', 'join', 5, 'USD', ?, 'x')", iso(now - 600e3));
  await run('INSERT INTO skool_clicks (slug, at) VALUES (?, ?)', 'neon', iso(now - 2 * 3600e3));
  const home0 = (await call(env, 'GET', '/home?range=7d')).body;
  const plat0 = (await call(env, 'GET', '/platforms/yt?range=7d')).body;
  assert.equal(plat0.pieces.find((x) => x.id === p.id).joins, 0, 'no mapping yet: neon is not this piece');
  await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('neon', ?, 'x')", p.id);
  const home = (await call(env, 'GET', '/home?range=7d')).body;
  const plat = (await call(env, 'GET', '/platforms/yt?range=7d')).body;
  const row = plat.pieces.find((x) => x.id === p.id);
  assert.deepEqual([row.joins, row.revenue, row.clicks], [2, 48, 1], 'YouTube-named sale + direct sale credited to neon by click; the Instagram one is not');
  assert.equal(plat.pieces.reduce((n, x) => n + x.joins, 0), 2);
  assert.deepEqual([plat.kpis.joins, plat.kpis.revenue, plat.kpis.clicks], [plat0.kpis.joins, plat0.kpis.revenue, plat0.kpis.clicks], 'platform totals unchanged (no double count)');
  assert.deepEqual([home.totals, home.platforms], [home0.totals, home0.platforms], 'home tiles and totals unchanged');
  assert.equal(home.totals.joins, 3);
  assert.notDeepEqual(before.home.totals, home.totals);
  const one = (await call(env, 'GET', `/pieces/${p.id}?range=7d`)).body.funnel;
  assert.deepEqual([one.joins, one.revenue], [2, 48]);
  assert.equal((await call(env, 'GET', '/platforms/yt?range=7d&format=long')).body.pieces.length, 0);
});

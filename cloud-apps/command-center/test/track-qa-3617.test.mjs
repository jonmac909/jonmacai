// Track QA (12-04 insights "Tracking health"): /resources Skool button counted, daily trend = kept clicks, health block
// uses the reconcile and Home's Unmatched rule, single-field topic edit. Each test fails on the code before this change.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sha256Hex } from '../src/bots.js';
import { signSession, COOKIE } from '../src/auth.js';
import { upsertPiece } from '../src/trackv2.js';
import { setCollector } from '../src/trackv2_collect.js';
import { sqliteD1 } from './sqlited1.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const BOT = `ccb_${'developer'.padEnd(43, 'x')}`;
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const iso = (ms) => new Date(ms).toISOString();

async function setup() {
  const db = sqliteD1();
  await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'developer', 'x').run();
  return { db, env: { DB: db, SESSION_SECRET: SECRET } };
}
async function call(env, path, { auth = 'jon', method = 'GET', body } = {}) {
  const h = new Headers({ 'User-Agent': 'node-test' });
  if (auth === 'jon') h.set('Cookie', `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`);
  if (auth === 'bot') h.set('Authorization', `Bearer ${BOT}`);
  if (body !== undefined) h.set('Content-Type', 'application/json');
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}
async function visit(env, path) {
  const waits = [];
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { redirect: 'manual', headers: { 'User-Agent': UA, Referer: 'https://jonmac.ai/resources' } }), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}

test('planted: the /resources Skool button is a logged click and still lands on the same Skool URL, per ?src', async () => {
  const { db, env } = await setup();
  await upsertPiece(db, { platform: 'web', external_id: 'skool', title: 'jonmac.ai/skool' }); // migration 0050 makes it on live data
  const want = {
    '': 'https://www.skool.com/jonmac/plans?utm_source=web&utm_medium=resources&utm_campaign=resources',
    ig: 'https://www.skool.com/jonmac/plans?utm_source=instagram&utm_medium=resources&utm_campaign=ig',
    tt: 'https://www.skool.com/jonmac/plans?utm_source=tiktok&utm_medium=resources&utm_campaign=tt',
    ytai: 'https://www.skool.com/jonmac/plans?utm_source=youtube&utm_medium=resources&utm_campaign=ytai',
  };
  for (const [src, to] of Object.entries(want)) {
    const h = await (await visit(env, `/resources${src ? `?src=${src}` : ''}`)).text();
    const href = (h.match(/<a class="btn" href="([^"]+)"/) || [])[1]?.replace(/&amp;/g, '&');
    assert.ok(href?.startsWith('/skool?'), `button goes through the tracked /skool, got ${href}`);
    const r = await visit(env, href);
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('Location'), to, `same destination as before for src=${src}`);
  }
  const n = (await db.prepare("SELECT COUNT(*) n FROM tr_clicks c JOIN tr_pieces p ON p.id = c.piece_id WHERE p.external_id = 'skool' AND c.referrer LIKE 'jonmac.ai/resources%'").first()).n;
  assert.equal(n, 4, 'one logged click per button press');
});

test('planted: the daily trend per platform adds up to the kept clicks (short-link clicks included, team IP left out)', async () => {
  const { db, env } = await setup();
  const yt = await upsertPiece(db, { platform: 'yt', external_id: 'abcdefghijk', title: 'A video' });
  const now = Date.now();
  for (let i = 0; i < 2; i++) await db.prepare('INSERT INTO tr_clicks (at, piece_id, platform) VALUES (?, ?, ?)').bind(iso(now - (i + 1) * 3600e3), yt.id, 'yt').run();
  const click = (slug, ago, ip) => db.prepare('INSERT INTO skool_clicks (slug, at, ip) VALUES (?, ?, ?)').bind(slug, iso(now - ago), ip).run();
  await click('ig', 2 * 3600e3, '198.51.100.1');
  await click('ig', 26 * 3600e3, '198.51.100.2');
  await click('tt', 50 * 3600e3, '198.51.100.3'); // before the /track reset below: in neither
  await click('tt', 30 * 3600e3, '198.51.100.5');
  await db.prepare("INSERT INTO skool_settings (key, value, updated_at) VALUES ('skool_stats_reset_at', ?, ?)").bind(iso(now - 40 * 3600e3), iso(now)).run();
  await click('ig', 3 * 3600e3, '216.232.165.114'); // team IP: removed from totals and trend alike
  await click('not-a-link', 3 * 3600e3, '198.51.100.4'); // not a /track link: in neither
  const b = (await call(env, '/home?range=7d')).body;
  const trendSum = b.platforms.reduce((n, t) => n + t.trend.reduce((m, d) => m + d.clicks, 0), 0);
  assert.equal(b.totals.clicks, 5);
  assert.equal(trendSum, b.totals.clicks, 'trend lines sum to the kept clicks');
  for (const t of b.platforms) assert.equal(t.trend.reduce((m, d) => m + d.clicks, 0), t.clicks, `${t.code} trend = its tile`);
});

test('planted: health shows the daily reconcile result and no-source = Home Unmatched (same rule)', async () => {
  const { db, env } = await setup();
  const now = Date.now();
  await setCollector(db, 'skool_reconcile', { status: 'live', ok: true, reason: 'Skool and Track agree on 2026-12-03: 1 joins ($9)', cursor: { day: '2026-12-03', done: true, gap: false } }, now);
  // A Skool-says-YouTube join with no tracked click (code yt, no piece) and a Skool-network join (no code): both unmatched.
  await db.prepare("INSERT INTO tr_skool_members (member_id, status, joined_from, updated_at) VALUES ('m1', 'active', 'external:youtube.com', 'x'), ('m2', 'active', 'discovery', 'x')").run();
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:m1:join:x', 'skool', 'join', 76, 'USD', ?, 'x'), ('skool:m2:join:x', 'skool', 'join', 9, 'USD', ?, 'x')")
    .bind(iso(now - 3 * 864e5), iso(now - 2 * 864e5)).run();
  const home = (await call(env, '/home?range=30d')).body;
  const h = (await call(env, '/insights?range=30d')).body.health;
  assert.equal(home.sales_check.unmatched.sales, 2);
  assert.equal(h.sales_no_source, home.sales_check.unmatched.sales, 'health no-source = Home Unmatched');
  assert.equal(h.sales_no_source_revenue, home.sales_check.unmatched.revenue);
  assert.equal(h.sales_reconcile?.ok, true, 'reconcile shows when it agrees too');
  assert.equal(h.sales_reconcile.day, '2026-12-03');
  assert.match(h.sales_reconcile.text, /agree/);
  // A result older than 36 h is stale: not OK, says so.
  await db.prepare("UPDATE tr_collectors SET last_run_at = ? WHERE name = 'skool_reconcile'").bind(iso(now - 40 * 3600e3)).run();
  const s = (await call(env, '/insights?range=30d')).body.health.sales_reconcile;
  assert.equal(s.ok, false);
  assert.equal(s.stale, true);
  assert.match(s.text, /has not run since 2026-12-03/);
});

test('planted: PATCH /pieces/:id/topic sets only the topic, bot key or Jon with X-CC; unknown labels and no sign-in refused', async () => {
  const { db, env } = await setup();
  const before = (await db.prepare('SELECT COUNT(*) n FROM tr_pieces').first()).n + 1;
  const p = await upsertPiece(db, { platform: 'yt', external_id: 'zyxwvutsrqp', title: 'Claude Opus 5.5 Just Made Video Editing UNFAIR', tags: { topic: 'AI model test', hook: 'Statement / demo', format: 'long' } });
  assert.equal((await call(env, `/pieces/${p.id}/topic`, { auth: 'none', method: 'PATCH', body: { topic: 'AI video editing' } })).status, 401);
  assert.equal((await call(env, `/pieces/${p.id}/topic`, { auth: 'jon', method: 'PATCH', body: { topic: 'AI video editing' } })).status, 403, 'Jon needs X-CC');
  assert.equal((await call(env, `/pieces/${p.id}/topic`, { auth: 'bot', method: 'PATCH', body: { topic: 'AI vidoe editing' } })).status, 400, 'typo refused');
  assert.equal((await call(env, '/pieces/999999/topic', { auth: 'bot', method: 'PATCH', body: { topic: 'AI tools' } })).status, 404);
  for (const topic of ['AI video editing', 'Claude skills', 'AI tools']) {
    const r = await call(env, `/pieces/${p.id}/topic`, { auth: 'bot', method: 'PATCH', body: { topic } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.piece.tags, { topic, hook: 'Statement / demo', format: 'long' }, 'other tags kept');
  }
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM tr_pieces').first()).n, before, 'nothing added or removed');
});

test('planted: Insights shows the reconcile as OK when Skool and Track agree and as Fix on a gap', async () => {
  const { renderTrack, trackRoute } = await import('../public/d3/js/track.js');
  const view = (rec) => renderTrack({ main: { health: { sales_reconcile: rec } }, outliers: {}, collectors: {} }, trackRoute('#track/insights'), {});
  assert.match(view({ ok: true, day: '2026-12-03', text: 'Skool and Track agree on 2026-12-03: 1 joins ($9)' }), /<span class="pill ok">OK<\/span> Skool and Track agree on 2026-12-03/);
  assert.match(view({ ok: false, day: '2026-12-03', text: 'Sales gap on 2026-12-03' }), /<span class="pill bad">Fix<\/span> Sales gap on 2026-12-03/);
  assert.match(view({ ok: false, stale: true, text: 'Daily Skool reconcile has not run since 2026-12-01' }), /<span class="pill warn">Check<\/span> Daily Skool reconcile/);
  assert.match(view('Sales gap (old string)'), /<span class="pill bad">Fix<\/span> Sales gap \(old string\)/);
});

// Every /resources link must be a logged jonmac.ai link: a direct skool.com href would be an uncounted click.
const directSkool = (html) => [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]).filter((u) => /^(https?:)?\/\/([\w-]+\.)*skool\.com/i.test(u.replace(/&amp;/g, '&')));
test('planted: /resources has no direct skool.com link for any ?src; the check catches one planted in a guide card', async () => {
  const { env } = await setup();
  for (const src of ['', 'ig', 'tt', 'yts', 'yt', 'ytai']) {
    const h = await (await visit(env, `/resources${src ? `?src=${src}` : ''}`)).text();
    assert.deepEqual(directSkool(h), [], `src=${src}`);
  }
  const { hubPage } = await import('../src/guides.js');
  const GUIDES = (await import('../src/data/guides.gen.js')).default;
  const planted = [{ ...GUIDES[0], href: 'https://www.skool.com/jonmac/about' }, ...GUIDES.slice(1)];
  const bad = await (await hubPage(new Request('https://jonmac.ai/resources?src=ig'), env, planted)).text();
  assert.deepEqual(directSkool(bad), ['https://www.skool.com/jonmac/about'], 'the planted direct link is caught');
});

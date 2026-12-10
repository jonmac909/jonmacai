// t_30e54b302e0047d1 (12-01): jonmac.ai/ig2 is Jon's 2nd Instagram @jonmacofficial. Same lander as /ig with its own utm,
// and Track shows one Instagram row per account. Planted fault: before this change /ig2 was not a link at all (404 or
// the main site) and every Instagram bio click counted on one shared row, so an ig2 click never reached @jonmacofficial.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { sha256Hex } from '../src/bots.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const BOT = `ccb_${'research'.padEnd(43, 'x')}`;
const MIG = readFileSync(new URL('../migrations/0051_track_ig2_link.sql', import.meta.url), 'utf8');
const iso = (ms) => new Date(ms).toISOString();
async function go(env, path, headers = {}) {
  const waits = [];
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (iPhone) Instagram', ...headers } }), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
async function api(env, path) {
  const h = new Headers({ 'User-Agent': 'node-test', Authorization: `Bearer ${BOT}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { headers: h }), env, { waitUntil() {} });
  return r.json();
}

test('/ig2 opens the same lander as /ig with its own utm (instagram / jonmacofficial)', async () => {
  const env = { DB: sqliteD1() };
  for (const [slug, campaign] of [['ig', 'bio'], ['ig2', 'jonmacofficial']]) {
    const r = await go(env, `/${slug}`);
    assert.equal(r.status, 302, slug);
    const to = new URL(r.headers.get('Location'));
    assert.equal(to.origin + to.pathname, 'https://www.skool.com/jonmac/about', slug);
    assert.deepEqual(Object.fromEntries(to.searchParams), { utm_source: 'instagram', utm_medium: 'social', utm_campaign: campaign }, slug);
  }
  const n = (s) => env.DB.prepare('SELECT COUNT(*) n FROM skool_clicks WHERE slug = ?').bind(s).first().then((x) => x.n);
  assert.deepEqual([await n('ig'), await n('ig2')], [1, 1], 'each click stored under its own link');
  assert.equal((await go(env, '/ig2/')).status, 302, 'trailing slash is the same link');
});

test('planted: an ig2 click and its sale land on the @jonmacofficial row, not @jonmacbiz', async () => {
  const db = sqliteD1();
  await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'research', 'x').run();
  const env = { DB: db, SESSION_SECRET: 'test-session-secret-32-bytes-ok!' };
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  const now = Date.now();
  // A live-like Track database: one real @jonmacbiz reel, then migration 0051 (twice: safe to re-run).
  await run("INSERT INTO tr_pieces (platform, external_id, title, url, tags, created_at, updated_at) VALUES ('ig', '18120333755327632', 'A reel', 'https://www.instagram.com/reel/x/', '{}', 'x', 'x')");
  for (const sql of [MIG, MIG]) for (const s of sql.split(/;\s*$/m).map((x) => x.replace(/^--.*$/gm, '').trim()).filter(Boolean)) await db.prepare(s).run();
  const ties = (await db.prepare("SELECT s.slug, p.external_id FROM tr_slug_pieces s JOIN tr_pieces p ON p.id = s.piece_id WHERE s.slug IN ('ig', 'ig2') ORDER BY s.slug").all()).results;
  assert.deepEqual(ties.map((t) => [t.slug, t.external_id]), [['ig', 'link:ig'], ['ig2', 'link:ig2']]);
  // Clicks through the real redirects: 1 on /ig, 2 on /ig2, plus a bot click on /ig2 the click audit hides.
  await go(env, '/ig'); await go(env, '/ig2'); await go(env, '/ig2?fbclid=1');
  await go(env, '/ig2', { 'User-Agent': 'facebookexternalhit/1.1' });
  await run("UPDATE skool_clicks SET at = ? WHERE slug = 'ig'", iso(now - 5 * 3600e3)); // the newest click before the sale is ig2's
  await run("UPDATE skool_clicks SET at = ? WHERE slug = 'ig2'", iso(now - 2 * 3600e3));
  await run("INSERT INTO tr_skool_members (member_id, name, status, ltv_cents, updated_at, joined_from) VALUES ('m1', 'A', 'active', 0, 'x', 'external:instagram.com')");
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:m1:join:1', 'skool', 'join', 9, 'USD', ?, 'x')", iso(now - 1.5 * 3600e3));

  const plat = await api(env, '/platforms/ig?range=7d');
  const row = (title) => plat.pieces.find((p) => p.title.startsWith(title));
  const biz = row('@jonmacbiz'), off = row('@jonmacofficial');
  assert.ok(biz && off, 'one row per Instagram account');
  assert.deepEqual([off.clicks, off.joins, off.revenue], [2, 1, 9], '@jonmacofficial: the ig2 clicks (bot click filtered) and the sale after them');
  assert.deepEqual([biz.clicks, biz.joins, biz.revenue], [1, 0, 0], '@jonmacbiz: only the /ig click');
  assert.equal(off.title, '@jonmacofficial bio link (jonmac.ai/ig2)');
  assert.equal(biz.title, '@jonmacbiz bio link (jonmac.ai/ig)');
  assert.ok(!(plat.shared?.links || []).some((l) => ['ig', 'ig2'].includes(l.slug)), 'bio links are off the shared row');
  const tile = (await api(env, '/home?range=7d')).platforms.find((t) => t.code === 'ig');
  const sum = (k) => plat.pieces.reduce((n, x) => n + x[k], 0) + (plat.shared?.[k] || 0);
  assert.deepEqual([sum('clicks'), sum('joins'), sum('revenue')], [tile.clicks, tile.joins, tile.revenue], 'rows add up to the Instagram tile');
});

test('an empty database stays empty: 0051 writes nothing without real Instagram posts', async () => {
  const db = sqliteD1();
  const n = await db.prepare("SELECT COUNT(*) n FROM tr_pieces WHERE external_id IN ('link:ig', 'link:ig2')").first();
  assert.equal(n.n, 0);
});

test('a reel caption naming jonmac.ai/ig2 never takes the @jonmacofficial clicks', async () => {
  const { linksOfPiece } = await import('../src/trackv2_api.js');
  assert.deepEqual(linksOfPiece({ platform: 'ig', title: 'follow jonmac.ai/ig2', url: '' }, [{ code: 'ig', slug: 'ig2' }]), []);
});

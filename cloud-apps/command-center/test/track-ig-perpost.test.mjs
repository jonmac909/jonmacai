// t_4b2d210fc3194eb0 (11-30): Instagram pieces show their own clicks and sales. Planted fault: an IG reel whose caption
// names its link (jonmac.ai/reanimateig), or whose OpenReply DM link is mapped to it (skillsig), showed 0 clicks and 0 sales
// while the tile counted them. Bio and unmapped DM clicks go on one shared row, so piece rows + shared = the tile.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sha256Hex } from '../src/bots.js';
import { sqliteD1 } from './sqlited1.mjs';
import { linksOfPiece } from '../src/trackv2_api.js';

const BOT = `ccb_${'research'.padEnd(43, 'x')}`;
const iso = (ms) => new Date(ms).toISOString();
async function call(env, method, path, body) {
  const h = new Headers({ 'User-Agent': 'node-test', Authorization: `Bearer ${BOT}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}

test('IG pieces: caption-named and DM-mapped links count on the post; the rest is one shared row', async () => {
  const db = sqliteD1();
  await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'research', 'x').run();
  const env = { DB: db, SESSION_SECRET: 'test-session-secret-32-bytes-ok!' };
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  const now = Date.now();
  for (const w of ['reanimate', 'skills', 'levels']) await run('INSERT INTO skool_words (word, title, created_at) VALUES (?, ?, ?)', w, `${w} video`, 'x');
  const add = async (external_id, title) => (await call(env, 'POST', '/pieces', { platform: 'instagram', external_id, title, url: `https://www.instagram.com/reel/${external_id}/` })).body.piece;
  const rean = await add('18120333755327632', 'jonmac.ai/reanimateig');
  const skills = await add('18601739437069118', '5 Claude skills blowing up on GitHub this month');
  const plain = await add('17885888997627113', 'MCP is officially cooked');
  // Every IG piece gets its own jonmac.ai/go link the moment it is added.
  for (const p of [rean, skills, plain]) assert.equal(p.link?.code, `ig-${p.id}`);
  await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('skillsig', ?, 'x')", skills.id); // migration 0047 row
  const click = (slug, ago) => run('INSERT INTO skool_clicks (slug, at) VALUES (?, ?)', slug, iso(now - ago));
  await click('reanimateig', 5 * 3600e3); await click('reanimateig', 4 * 3600e3);
  await click('skillsig', 3 * 3600e3);
  await click('ig', 2 * 3600e3); await click('ig', 2.5 * 3600e3); await click('levelsig', 6 * 3600e3);
  // A per-post /go click lands on its piece too.
  await run('INSERT INTO tr_clicks (at, piece_id, platform) VALUES (?, ?, ?)', iso(now - 3600e3), plain.id, 'ig');
  // Sales: one 20 min after a skillsig click (with no later click), one after the bio click.
  await run("INSERT INTO tr_skool_members (member_id, name, status, ltv_cents, updated_at, joined_from) VALUES ('m1', 'A', 'active', 0, 'x', 'external:instagram.com')");
  await run("INSERT INTO tr_skool_members (member_id, name, status, ltv_cents, updated_at, joined_from) VALUES ('m2', 'B', 'active', 0, 'x', 'external:instagram.com')");
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:m1:join:1', 'skool', 'join', 9, 'USD', ?, 'x')", iso(now - 2.9 * 3600e3));
  await run("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:m2:join:2', 'skool', 'join', 9, 'USD', ?, 'x')", iso(now - 1.5 * 3600e3));

  const plat = (await call(env, 'GET', '/platforms/ig?range=7d')).body;
  const row = (p) => plat.pieces.find((x) => x.id === p.id);
  assert.deepEqual([row(rean).clicks, row(rean).joins], [2, 0], 'caption names jonmac.ai/reanimateig: its clicks are this post');
  // Track attribution rule (Jon 2026-12-10): the bio-click sale (m2) goes to the last content click before it, skillsig.
  assert.deepEqual([row(skills).clicks, row(skills).joins], [1, 2], 'OpenReply skillsig link is this post, with both sales (last content click)');
  assert.deepEqual([row(plain).clicks, row(plain).joins], [1, 0], '/go/ig-N click is this post');
  assert.ok(plat.shared, 'shared row present');
  assert.equal(plat.shared.title, 'IG shared link (bio/DM), not per post');
  assert.deepEqual([plat.shared.clicks, plat.shared.joins], [3, 0], 'bio + unmapped levelsig clicks; the bio-click sale moved to skillsig');
  assert.deepEqual(plat.shared.links.map((l) => l.slug).sort(), ['ig', 'levelsig']);
  assert.ok(!/—/.test(plat.shared.title), 'no em dash');
  const sum = (k) => plat.pieces.reduce((n, x) => n + x[k], 0) + plat.shared[k];
  const tile = (await call(env, 'GET', '/home?range=7d')).body.platforms.find((t) => t.code === 'ig');
  assert.deepEqual([sum('clicks'), sum('joins'), sum('revenue')], [tile.clicks, tile.joins, tile.revenue], 'piece rows + shared row = the Instagram tile');
  assert.deepEqual([plat.kpis.clicks, plat.kpis.joins], [tile.clicks, tile.joins]);
  // Filtered views have no shared row (it would not match the filter).
  assert.equal((await call(env, 'GET', '/platforms/ig?range=7d&format=short')).body.shared, null);
  // Never invented: a caption that only looks similar claims nothing.
  assert.equal(plat.pieces.filter((x) => x.clicks).length, 3);
});

// Review minors 1, 2, 4: caption matching never claims a bio slug, runs on IG only, and an empty slug claims nothing.
const ig = (title) => ({ platform: 'ig', title, url: '' });
test('minor 1: a caption naming the bio link jonmac.ai/ig claims nothing', () => {
  assert.deepEqual(linksOfPiece(ig('link in bio jonmac.ai/ig'), [{ code: 'ig', slug: 'ig' }]), [], 'bio slug stays shared');
  assert.equal(linksOfPiece(ig('jonmac.ai/reanimateig'), [{ code: 'ig', slug: 'reanimateig' }]).length, 1, 'real caption link still counts');
});
test('minor 2: caption matching is IG only', () => {
  assert.deepEqual(linksOfPiece({ platform: 'yt', title: 'Get it at jonmac.ai/neon', url: '' }, [{ code: 'yt', slug: 'neon' }]), []);
});
test('minor 4: an empty slug claims nothing', () => {
  assert.deepEqual(linksOfPiece(ig('go to jonmac.ai/ now'), [{ code: 'ig', slug: '' }, { code: 'ig', slug: '!!' }]), []);
});

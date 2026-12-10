// jonmac.ai/igai, /igdaily, /igmore, /igdoes, /igreels (0057, @jonmacreels): one tracked bio link per extra Instagram account, like /ig2 (track-ig2.test.mjs).
// Planted fault: before this change none was a link (404 or the main site), so no click reached its account's row.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { sha256Hex } from '../src/bots.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const ACCOUNTS = { igai: 'jonmac.ai', igdaily: 'jonmacdaily', igmore: 'morejonmac', igdoes: 'jonmacdoesai', igreels: 'jonmacreels' };
const BOT = `ccb_${'research'.padEnd(43, 'x')}`;
const sql = (f) => readFileSync(new URL(`../migrations/${f}`, import.meta.url), 'utf8');
async function migrate(db, f) {
  for (const s of sql(f).replace(/^--.*$/gm, '').split(/;\s*$/m).map((x) => x.trim()).filter(Boolean)) await db.prepare(s).run();
}
async function go(env, path) {
  const waits = [];
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (iPhone) Instagram' } }), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const rows = async (db, q) => (await db.prepare(q).all()).results.map((r) => ({ ...r }));
// A live-like Track database: one real reel, /ig and /ig2 tied (0051), then 0055 and 0057.
async function setup() {
  const db = sqliteD1();
  await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'research', 'x').run();
  await db.prepare("INSERT INTO tr_pieces (platform, external_id, title, url, tags, created_at, updated_at) VALUES ('ig', '18120333755327632', 'A reel', 'https://www.instagram.com/reel/x/', '{}', 'x', 'x')").run();
  await migrate(db, '0051_track_ig2_link.sql');
  const before = await rows(db, 'SELECT * FROM tr_pieces ORDER BY id');
  await migrate(db, '0055_track_ig_account_links.sql');
  await migrate(db, '0057_track_igreels_link.sql');
  return { db, before, env: { DB: db, SESSION_SECRET: 'test-session-secret-32-bytes-ok!' } };
}

for (const [slug, handle] of Object.entries(ACCOUNTS)) {
  test(`planted: /${slug} is a 302 with its own utm, its click lands on @${handle} only`, async () => {
    const { db, env } = await setup();
    const r = await go(env, `/${slug}?fbclid=1`);
    assert.equal(r.status, 302);
    const to = new URL(r.headers.get('Location'));
    assert.equal(to.origin + to.pathname, 'https://www.skool.com/jonmac/about');
    assert.deepEqual(Object.fromEntries(to.searchParams), { utm_source: 'instagram', utm_medium: 'social', utm_campaign: handle });
    assert.equal((await go(env, `/${slug}/`)).status, 302, 'trailing slash is the same link');
    assert.deepEqual(await rows(db, 'SELECT slug, COUNT(*) n FROM skool_clicks GROUP BY slug'), [{ slug, n: 2 }], 'stored under its own slug only');
    await db.prepare('UPDATE skool_clicks SET at = ?').bind(new Date(Date.now() - 2 * 3600e3).toISOString()).run();
    const plat = await (await worker.fetch(new Request('https://jonmac.ai/dashboard/api/track2/platforms/ig?range=7d', { headers: { 'User-Agent': 'node-test', Authorization: `Bearer ${BOT}` } }), env, { waitUntil() {} })).json();
    assert.deepEqual(plat.pieces.filter((p) => p.clicks).map((p) => [p.title, p.clicks]), [[`@${handle} bio link (jonmac.ai/${slug})`, 2]], 'no other row, @jonmacbiz included');
    assert.equal(plat.shared?.clicks || 0, 0, 'off the shared row');
  });
}

test('0055 and 0057 add one piece and one tie per account, changes no old row, and a re-run changes nothing', async () => {
  const { db, before } = await setup();
  const all = async () => [await rows(db, 'SELECT * FROM tr_pieces ORDER BY id'), await rows(db, 'SELECT * FROM tr_slug_pieces ORDER BY slug')];
  const once = await all();
  assert.deepEqual(once[0].slice(0, before.length), before);
  const added = once[0].slice(before.length);
  assert.deepEqual(added.map((p) => [p.external_id, p.title]), Object.entries(ACCOUNTS).map(([s, h]) => [`link:${s}`, `@${h} bio link (jonmac.ai/${s})`]));
  for (const p of added) {
    assert.equal(p.short_code, `ig-${p.id}`);
    assert.equal(once[1].find((t) => `link:${t.slug}` === p.external_id)?.piece_id, p.id);
  }
  await migrate(db, '0055_track_ig_account_links.sql');
  await migrate(db, '0057_track_igreels_link.sql');
  assert.deepEqual(await all(), once);
});

test('an empty database stays empty: 0055 and 0057 write nothing without real Instagram posts', async () => {
  assert.deepEqual(await rows(sqliteD1(), "SELECT id FROM tr_pieces WHERE external_id LIKE 'link:ig%'"), []);
});

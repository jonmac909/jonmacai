// jonmac.ai/checkout (t_4ce41261ae6345e5, 12-10): the Commas close link for Skool DM sales, a tracked web piece like /call (migration 0068).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { untrackedLinks } from '../src/trackv2_api.js';
import { RESERVED } from '../src/skoolroutes.js';
import { sqliteD1 } from './sqlited1.mjs';

const DOC = 'https://commas.com/checkout/ggr8DkS3HNcqS';
const MIG = new URL('../migrations/0068_track_checkout_link.sql', import.meta.url);

async function visit(env, path, headers = {}) {
  const req = new Request(`https://jonmac.ai${path}`, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', ...headers } });
  const waits = [];
  const r = await worker.fetch(req, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}

test('planted: /checkout redirects 302 to the Commas checkout exactly, logs one click on its own piece, re-runnable migration', async () => {
  assert.ok(existsSync(MIG), 'migration 0068 adds the checkout piece');
  const db = sqliteD1();
  const read = async () => (await db.prepare("SELECT * FROM tr_pieces WHERE platform = 'web' ORDER BY id").all()).results;
  const before = await read();
  db.sqlite.exec(readFileSync(MIG, 'utf8'));
  assert.deepEqual(await read(), before); // re-run changes nothing
  const piece = before.find((p) => p.external_id === 'checkout');
  assert.deepEqual([piece?.url, piece?.short_code, piece?.target_url], ['https://jonmac.ai/checkout', `web-${piece?.id}`, DOC]);
  const r = await visit({ DB: db }, '/checkout');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), DOC);
  const vid = /jm_vid=([0-9a-f]{32})/.exec(r.headers.get('Set-Cookie') || '')?.[1];
  assert.ok(vid);
  assert.deepEqual((await db.prepare('SELECT piece_id, platform, visitor_id FROM tr_clicks').all()).results.map(Object.values), [[piece.id, 'web', vid]]);
  await visit({ DB: db }, '/checkout?qc=1');
  await visit({ DB: db }, '/checkout', { 'User-Agent': 'curl/8.4.0' });
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks').first()).n, 1);
  // A marked test click (UA ending in "testbot") is stored but flagged, so /track never counts it.
  await visit({ DB: db }, '/checkout', { 'User-Agent': 'Mozilla/5.0 (checkout-link-1210 testbot)' });
  const t = await db.prepare("SELECT is_bot, bot_reason FROM tr_clicks WHERE ua LIKE '%testbot%'").first();
  assert.equal(t?.is_bot, 1);
  assert.ok(!(await untrackedLinks(db)).includes('checkout'));
  db.sqlite.prepare("UPDATE tr_pieces SET target_url = NULL WHERE platform = 'web' AND external_id = 'checkout'").run();
  assert.ok((await untrackedLinks(db)).includes('checkout'));
});

test('planted: the checkout* route keeps /checkout?query, passes other paths to the main site, reserves checkout, commas.com only', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.equal(cfg.split('"pattern": "jonmac.ai/checkout*"').length - 1, 1);
  assert.ok(RESERVED.has('checkout'));
  const db = sqliteD1(), seen = [];
  const APEX = { fetch: async (req) => { seen.push(new URL(req.url).pathname); return new Response('site', { status: 418 }); } };
  assert.equal((await visit({ DB: db, APEX }, '/checkout?utm_source=ig')).headers.get('Location'), DOC);
  const others = ['/checkout/', '/checkout-x', '/checkouts', '/Checkout', '/checkout/x', '/checkout/success'];
  for (const p of others) assert.equal((await visit({ DB: db, APEX }, p)).status, 418, p);
  assert.deepEqual(seen, others);
  for (const bad of ['https://evil.example/checkout/ggr8DkS3HNcqS', 'https://commas.com.evil.example/checkout/ggr8DkS3HNcqS', 'http://commas.com/checkout/ggr8DkS3HNcqS', 'https://cal.com/x']) {
    db.sqlite.prepare("UPDATE tr_pieces SET target_url = ? WHERE platform = 'web' AND external_id = 'checkout'").run(bad);
    assert.equal((await visit({ DB: db }, '/checkout')).status, 404, bad);
  }
});

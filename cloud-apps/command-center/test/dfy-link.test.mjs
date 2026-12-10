// jonmac.ai/dfy (t_386c0bb2f85b4957, 12-10): Jon's DFY offer Google Doc, a tracked web piece like /chat (migration 0066).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { untrackedLinks } from '../src/trackv2_api.js';
import { RESERVED } from '../src/skoolroutes.js';
import { sqliteD1 } from './sqlited1.mjs';

const DOC = 'https://docs.google.com/document/d/1dGMmnp2MV-RPBU3Me1QxuFOkbKjGlyV3AZOafBrDFnA/edit?usp=sharing';
const MIG = new URL('../migrations/0066_track_dfy_link.sql', import.meta.url);

async function visit(env, path, headers = {}) {
  const req = new Request(`https://jonmac.ai${path}`, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', ...headers } });
  const waits = [];
  const r = await worker.fetch(req, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}

test('planted: /dfy redirects 302 to the DFY Google Doc exactly, logs one click on its own piece, re-runnable migration', async () => {
  assert.ok(existsSync(MIG), 'migration 0066 adds the dfy piece');
  const db = sqliteD1();
  const read = async () => (await db.prepare("SELECT * FROM tr_pieces WHERE platform = 'web' ORDER BY id").all()).results;
  const before = await read();
  db.sqlite.exec(readFileSync(MIG, 'utf8'));
  assert.deepEqual(await read(), before); // re-run changes nothing
  const piece = before.find((p) => p.external_id === 'dfy');
  assert.deepEqual([piece?.url, piece?.short_code, piece?.target_url], ['https://jonmac.ai/dfy', `web-${piece?.id}`, DOC]);
  const r = await visit({ DB: db }, '/dfy');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), DOC);
  const vid = /jm_vid=([0-9a-f]{32})/.exec(r.headers.get('Set-Cookie') || '')?.[1];
  assert.ok(vid);
  assert.deepEqual((await db.prepare('SELECT piece_id, platform, visitor_id FROM tr_clicks').all()).results.map(Object.values), [[piece.id, 'web', vid]]);
  await visit({ DB: db }, '/dfy?qc=1');
  await visit({ DB: db }, '/dfy', { 'User-Agent': 'curl/8.4.0' });
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks').first()).n, 1);
  // A marked test click (UA ending in "testbot") is stored but flagged, so /track never counts it.
  await visit({ DB: db }, '/dfy', { 'User-Agent': 'Mozilla/5.0 (dfy-link-1210 testbot)' });
  const t = await db.prepare("SELECT is_bot, bot_reason FROM tr_clicks WHERE ua LIKE '%testbot%'").first();
  assert.equal(t?.is_bot, 1);
  assert.ok(!(await untrackedLinks(db)).includes('dfy'));
  db.sqlite.prepare("UPDATE tr_pieces SET target_url = NULL WHERE platform = 'web' AND external_id = 'dfy'").run();
  assert.ok((await untrackedLinks(db)).includes('dfy'));
});

test('planted: the dfy* route keeps /dfy?query, passes other paths to the main site, reserves dfy, docs.google.com only', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.equal(cfg.split('"pattern": "jonmac.ai/dfy*"').length - 1, 1);
  assert.ok(RESERVED.has('dfy'));
  const db = sqliteD1(), seen = [];
  const APEX = { fetch: async (req) => { seen.push(new URL(req.url).pathname); return new Response('site', { status: 418 }); } };
  assert.equal((await visit({ DB: db, APEX }, '/dfy?utm_source=ig')).headers.get('Location'), DOC);
  const others = ['/dfy/', '/dfy-x', '/dfyz', '/Dfy', '/dfy/x'];
  for (const p of others) assert.equal((await visit({ DB: db, APEX }, p)).status, 418, p);
  assert.deepEqual(seen, others);
  for (const bad of ['https://evil.example/document/d/x', 'https://docs.google.com.evil.example/x', 'https://drive.google.com/x', 'http://docs.google.com/x']) {
    db.sqlite.prepare("UPDATE tr_pieces SET target_url = ? WHERE platform = 'web' AND external_id = 'dfy'").run(bad);
    assert.equal((await visit({ DB: db }, '/dfy')).status, 404, bad);
  }
});

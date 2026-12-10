// jonmac.ai/call (t_386c0bb2f85b4957, 12-10): Jon's Cal.com booking page, a tracked web piece like /call (migration 0067).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { untrackedLinks } from '../src/trackv2_api.js';
import { RESERVED } from '../src/skoolroutes.js';
import { sqliteD1 } from './sqlited1.mjs';

const DOC = 'https://cal.com/jon-mac-7tvk9z/jonmac?overlayCalendar=true';
const MIG = new URL('../migrations/0067_track_call_link.sql', import.meta.url);

async function visit(env, path, headers = {}) {
  const req = new Request(`https://jonmac.ai${path}`, { redirect: 'manual', headers: { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', ...headers } });
  const waits = [];
  const r = await worker.fetch(req, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}

test('planted: /call redirects 302 to the Cal.com booking page exactly, logs one click on its own piece, re-runnable migration', async () => {
  assert.ok(existsSync(MIG), 'migration 0067 adds the call piece');
  const db = sqliteD1();
  const read = async () => (await db.prepare("SELECT * FROM tr_pieces WHERE platform = 'web' ORDER BY id").all()).results;
  const before = await read();
  db.sqlite.exec(readFileSync(MIG, 'utf8'));
  assert.deepEqual(await read(), before); // re-run changes nothing
  const piece = before.find((p) => p.external_id === 'call');
  assert.deepEqual([piece?.url, piece?.short_code, piece?.target_url], ['https://jonmac.ai/call', `web-${piece?.id}`, DOC]);
  const r = await visit({ DB: db }, '/call');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), DOC);
  const vid = /jm_vid=([0-9a-f]{32})/.exec(r.headers.get('Set-Cookie') || '')?.[1];
  assert.ok(vid);
  assert.deepEqual((await db.prepare('SELECT piece_id, platform, visitor_id FROM tr_clicks').all()).results.map(Object.values), [[piece.id, 'web', vid]]);
  await visit({ DB: db }, '/call?qc=1');
  await visit({ DB: db }, '/call', { 'User-Agent': 'curl/8.4.0' });
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks').first()).n, 1);
  // A marked test click (UA ending in "testbot") is stored but flagged, so /track never counts it.
  await visit({ DB: db }, '/call', { 'User-Agent': 'Mozilla/5.0 (call-link-1210 testbot)' });
  const t = await db.prepare("SELECT is_bot, bot_reason FROM tr_clicks WHERE ua LIKE '%testbot%'").first();
  assert.equal(t?.is_bot, 1);
  assert.ok(!(await untrackedLinks(db)).includes('call'));
  db.sqlite.prepare("UPDATE tr_pieces SET target_url = NULL WHERE platform = 'web' AND external_id = 'call'").run();
  assert.ok((await untrackedLinks(db)).includes('call'));
});

test('planted: the call* route keeps /call?query, passes other paths to the main site, reserves call, cal.com only', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.equal(cfg.split('"pattern": "jonmac.ai/call*"').length - 1, 1);
  assert.ok(RESERVED.has('call'));
  const db = sqliteD1(), seen = [];
  const APEX = { fetch: async (req) => { seen.push(new URL(req.url).pathname); return new Response('site', { status: 418 }); } };
  assert.equal((await visit({ DB: db, APEX }, '/call?utm_source=ig')).headers.get('Location'), DOC);
  const others = ['/call/', '/call-x', '/callz', '/Call', '/call/x', '/callback'];
  for (const p of others) assert.equal((await visit({ DB: db, APEX }, p)).status, 418, p);
  assert.deepEqual(seen, others);
  for (const bad of ['https://evil.example/jon-mac-7tvk9z/jonmac', 'https://cal.com.evil.example/x', 'https://app.cal.com.evil/x', 'http://cal.com/x', 'https://docs.google.com/x']) {
    db.sqlite.prepare("UPDATE tr_pieces SET target_url = ? WHERE platform = 'web' AND external_id = 'call'").run(bad);
    assert.equal((await visit({ DB: db }, '/call')).status, 404, bad);
  }
});

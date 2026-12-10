// QC sweeps are never stored (t_6c33800b83bc4567). On 2026-12-07 two QC helper scripts checked every word link from the
// office with User-Agent "qc-check" and "Mozilla/5.0 qc-check" and no ?qc marker: 756 rows went into skool_clicks.
// Planted: on the old code these visits store a row (fails); on the new code none do. Sydney's daily logging test
// (jm-linkcheck) and a real browser still store theirs. SQLite stand-in for D1, never the live database.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { isBotUA } from '../src/trackfilter.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const TEAM_IPV6 = '2001:569:f05c:7900:34ee:748c:6cdb:4db4'; // the office address the 2026-12-07 sweeps came from
async function visit(env, path, ua) {
  const req = new Request(`https://jonmac.ai${path}`, { redirect: 'manual', headers: { 'User-Agent': ua, 'CF-Connecting-IP': TEAM_IPV6 } });
  Object.defineProperty(req, 'cf', { value: { country: 'CA', city: 'Kelowna' } });
  const waits = [];
  const r = await worker.fetch(req, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const count = async (db, ua) => (await db.prepare('SELECT COUNT(*) AS n FROM skool_clicks WHERE ua = ?').bind(ua).first()).n;

test('QC sweep user agents are bots; jm-linkcheck and real browsers are not', () => {
  for (const ua of ['qc-check', 'Mozilla/5.0 qc-check']) assert.equal(isBotUA(ua), true, ua);
  for (const ua of ['Mozilla/5.0 (Windows NT 10.0) jm-linkcheck',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36']) assert.equal(isBotUA(ua), false, ua);
});

test('a word-link sweep with a qc-check user agent stores no click; the redirect still works', async () => {
  const db = sqliteD1();
  for (const ua of ['qc-check', 'Mozilla/5.0 qc-check']) {
    for (const path of ['/neon', '/neonx', '/neonli', '/neonfb', '/neonig', '/neontt']) {
      const r = await visit({ DB: db }, path, ua);
      assert.equal(r.status, 302, `${ua} ${path}`);
      assert.match(r.headers.get('Location') || '', /^https:\/\/www\.skool\.com\/jonmac\/plans\?/);
    }
    assert.equal(await count(db, ua), 0, `${ua} stored clicks`);
  }
  const sydney = 'Mozilla/5.0 (Windows NT 10.0) jm-linkcheck';
  await visit({ DB: db }, '/neon', sydney);
  assert.equal(await count(db, sydney), 1, 'the daily logging test must still log');
});

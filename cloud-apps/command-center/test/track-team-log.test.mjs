// A team-IP click on a root short link is stored (like /go, /hq and /skool) and never counted: the click audit shows it as
// team_ip, every reader of skool_clicks hides it. Bots and ?qc=1 are never stored. SQLite stand-in for D1, never live.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { trackerData, linkStats, lastClicks } from '../src/skool.js';
import { clickAudit } from '../src/trackfilter.js';
import { sqliteD1 } from './sqlited1.mjs';

const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const SLUGS = { gemini: 'youtube', ig: 'instagram', ig2: 'instagram', tt: 'tiktok', x: 'x', li: 'linkedin', fb: 'facebook',
  reanimateig: 'instagram', reanimatett: 'tiktok', motionig: 'instagram', motiontt: 'tiktok', claude: 'youtube' };
const TEAM = ['216.232.165.114', '2001:569:f05c:7900::1'];

async function setup() {
  const db = sqliteD1();
  for (const w of ['gemini', 'reanimate', 'motion', 'claude']) {
    await db.prepare('INSERT INTO skool_words (word, title, youtube_url, created_at) VALUES (?, ?, NULL, ?)').bind(w, `Video ${w}`, '2026-11-30T00:00:00Z').run();
  }
  const hit = async (path, ip, ua = PHONE) => {
    const waits = [];
    const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { redirect: 'manual', headers: { 'User-Agent': ua, 'CF-Connecting-IP': ip } }), { DB: db }, { waitUntil: (p) => waits.push(p) });
    await Promise.all(waits);
    const to = new URL(r.headers.get('Location'));
    assert.equal(r.status, 302, path);
    assert.equal(to.origin + to.pathname, 'https://www.skool.com/jonmac/plans', path);
    assert.equal(to.searchParams.get('utm_source'), SLUGS[path.slice(1).split('?')[0]], path);
  };
  const stored = async (slug) => (await db.prepare('SELECT COUNT(*) AS n FROM skool_clicks WHERE slug = ?').bind(slug).first()).n;
  // 20 s apart: no link-check sweep, so team_ip is the only possible reason.
  const spread = () => db.prepare("UPDATE skool_clicks SET at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-' || (rowid * 20) || ' seconds')").run();
  const counts = async (slug) => [(await trackerData(db)).rows.find((r) => r.slug === slug).clicks.all, (await linkStats(db)).find((l) => l.slug === slug).clicks];
  return { db, hit, stored, spread, counts };
}

for (const slug of Object.keys(SLUGS)) {
  test(`planted: a team-IP click on /${slug} is stored once and never counted`, async () => {
    const { db, hit, stored, spread, counts } = await setup();
    await hit(`/${slug}`, TEAM[0]);
    assert.equal(await stored(slug), 1, 'old code stores no row');
    await hit(`/${slug}`, TEAM[1]);
    await spread();
    const a = await clickAudit(db, 'skool_clicks');
    assert.deepEqual([a.total, a.removed.team_ip, a.removed_total, a.kept], [2, 2, 2, 0]);
    assert.deepEqual(await counts(slug), [0, 0]);
    assert.deepEqual(await lastClicks(db, [new Date().toISOString()]), [null]); // never claims a sale
    await hit(`/${slug}`, '203.0.113.9'); // an outside visitor is kept
    assert.equal((await clickAudit(db, 'skool_clicks')).kept, 1);
    assert.deepEqual(await counts(slug), [1, 1]);
    assert.equal((await lastClicks(db, [new Date().toISOString()]))[0].slug, slug);
  });
}

test('planted: all 12 links from the team IP: 12 rows, all removed as team_ip; bots and ?qc=1 write no row', async () => {
  const { db, hit, spread, counts } = await setup();
  for (const slug of Object.keys(SLUGS)) {
    for (const ip of [TEAM[0], '203.0.113.9']) {
      await hit(`/${slug}?qc=1`, ip);
      await hit(`/${slug}`, ip, 'curl/8.4.0');
      await hit(`/${slug}`, ip, 'Mozilla/5.0 HeadlessChrome/131.0.0.0');
    }
  }
  assert.equal((await clickAudit(db, 'skool_clicks')).total, 0);
  for (const slug of Object.keys(SLUGS)) await hit(`/${slug}`, TEAM[0]);
  await spread();
  const a = await clickAudit(db, 'skool_clicks');
  assert.deepEqual([a.total, a.removed.team_ip, a.kept], [12, 12, 0]);
  for (const slug of Object.keys(SLUGS)) assert.deepEqual(await counts(slug), [0, 0], slug);
});

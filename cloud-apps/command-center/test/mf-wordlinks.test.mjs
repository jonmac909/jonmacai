// macframes.io/<word> (card t_42ccb9cee22e4145, Jon 12-12): the same words as jonmac.ai/<word>, sent to the macframes.io
// VSL page instead of Skool. One click row per word click in skool_clicks (dest 'macframes', same flags as the jonmac.ai
// word links), then 302 to /?v=<word> with the jonmac.ai utm convention, so the visit, the lead and the booking keep the word.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const M = await import('../src/mftrack.js');
const T = await import('../public/d3/js/track.js');

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const BOT = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';

async function call(href, { db, headers = {}, method = 'GET', body } = {}) {
  const req = new Request(href, { method, redirect: 'manual', headers: { 'User-Agent': IPHONE, 'CF-Connecting-IP': '198.51.100.23', ...headers }, body });
  Object.defineProperty(req, 'cf', { value: { country: 'US', city: 'Austin' } });
  const waits = [];
  const r = await worker.fetch(req, { DB: db }, { waitUntil: (p) => waits.push(p) });
  await Promise.allSettled(waits);
  return r;
}
const cookiesOf = (r) => (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
const rows = (db, sql, ...a) => db.sqlite.prepare(sql).all(...a).map((x) => ({ ...x }));
const clicks = (db) => rows(db, 'SELECT * FROM skool_clicks ORDER BY id');
const loc = (r) => new URL(r.headers.get('Location'), 'https://macframes.io');
function withWord(db) {
  db.sqlite.prepare("INSERT INTO skool_words (word, title, youtube_url, created_at) VALUES ('robotx2', 'Robot Video Two', 'https://youtu.be/abcdefghijk', '2026-12-01T00:00:00.000Z')").run();
  return db;
}
const range = () => ({ range: '7d', from: M.kelowna(Date.now() - 6 * 864e5).date, to: M.kelowna(Date.now() + 864e5).date, fromUtc: new Date(Date.now() - 7 * 864e5).toISOString(), toUtc: new Date(Date.now() + 864e5).toISOString() });

test('a known word logs one click (word, destination macframes) and lands on the VSL with v=<word> and the YouTube utm tags', async () => {
  const db = withWord(sqliteD1());
  for (const path of ['/robotx2', '/RobotX2/', '/neon']) {
    const r = await call(`https://macframes.io${path}`, { db, headers: { Referer: 'https://www.youtube.com/' } });
    assert.equal(r.status, 302, path);
    const u = loc(r);
    assert.equal(u.origin + u.pathname, 'https://macframes.io/', `${path} lands on the VSL page`);
    const word = path.toLowerCase().replace(/\//g, '');
    assert.equal(u.searchParams.get('v'), word);
    assert.equal(u.searchParams.get('utm_source'), 'youtube'); assert.equal(u.searchParams.get('utm_medium'), 'video'); assert.equal(u.searchParams.get('utm_campaign'), word);
  }
  const c = clicks(db);
  assert.deepEqual(c.map((x) => [x.slug, x.dest, x.is_bot, x.is_test]), [['robotx2', 'macframes', 0, 0], ['robotx2', 'macframes', 0, 0], ['neon', 'macframes', 0, 0]]);
  assert.equal(c[0].country, 'US'); assert.ok(c[0].ip && c[0].ua, 'ip/ua kept for the Track click filter, like jonmac.ai');
  // The landing page view keeps source youtube and the word.
  const r2 = await call('https://macframes.io/?v=robotx2&utm_source=youtube&utm_medium=video&utm_campaign=robotx2', { db });
  assert.equal(r2.status, 200);
  const v = rows(db, "SELECT source, utm_campaign, word FROM mf_visits WHERE kind = 'page'");
  assert.deepEqual(v, [{ source: 'youtube', utm_campaign: 'robotx2', word: 'robotx2' }]);
});

test('incoming utm tags and query params ride along; v is always the word', async () => {
  const db = sqliteD1();
  const r = await call('https://macframes.io/neon?utm_campaign=mf-wordlinks-1212&v=zz&team=1', { db });
  const u = loc(r);
  assert.equal(u.searchParams.get('v'), 'neon'); assert.equal(u.searchParams.get('utm_campaign'), 'mf-wordlinks-1212'); assert.equal(u.searchParams.get('team'), '1');
  assert.equal(u.searchParams.get('utm_source'), 'youtube');
  assert.equal(clicks(db)[0].team, 1, '?team=1 marks the click as team');
});

test('an unknown word lands on the VSL page but stores no click (t_49e0a34bacd44dd7)', async () => {
  const db = sqliteD1();
  const r = await call('https://macframes.io/NoSuchWord9', { db });
  assert.equal(r.status, 302);
  assert.equal(loc(r).pathname, '/'); assert.equal(loc(r).searchParams.get('v'), 'nosuchword9');
  assert.deepEqual(clicks(db), []);
});

test('scanner paths (/feed, /rss, /otp-login, /sign-in) store no click; bio links, words and skool_links slugs still do (t_49e0a34bacd44dd7)', async () => {
  const db = withWord(sqliteD1());
  db.sqlite.prepare("INSERT INTO skool_links (slug, title, created_at) VALUES ('mfcampaign', 'A campaign link', '2026-12-01T00:00:00.000Z')").run();
  const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
  for (const p of ['/feed', '/rss', '/otp-login', '/sign-in']) {
    const r = await call(`https://macframes.io${p}`, { db, headers: { 'User-Agent': UA } });
    assert.equal(r.status, 302, p);
  }
  assert.deepEqual(clicks(db), [], 'no click rows for scanner paths');
  for (const p of ['/youtube', '/robotx2', '/robotx2ig', '/neon', '/mfcampaign']) await call(`https://macframes.io${p}`, { db, headers: { 'User-Agent': UA } });
  assert.deepEqual(clicks(db).map((x) => [x.slug, x.dest]), [['youtube', 'macframes'], ['robotx2', 'macframes'], ['robotx2ig', 'macframes'], ['neon', 'macframes'], ['mfcampaign', 'macframes']]);
});

test('a failed skool_words read still stores the click (a registered word is never lost)', async () => {
  const db = sqliteD1();
  db.sqlite.exec('DROP TABLE skool_words');
  await call('https://macframes.io/robotx2', { db });
  assert.deepEqual(clicks(db).map((x) => x.slug), ['robotx2']);
});

test('macframes.io paths stay as they were and are never a word', async () => {
  const db = sqliteD1();
  const expect = [['/', 200], ['/booked', 302], ['/prep?booked=1', 200], ['/go', 200], ['/privacy', 200], ['/terms', 200], ['/spec', 200], ['/home', 200], ['/apply', 200], ['/apply/booked', 301], ['/api/mf/e', 405], ['/api/b2b/apply', null],
    ['/Booked', 404], ['/API', 404], ['/media', 404], ['/favicon.ico', null], ['/robots.txt', null], ['/a/b', 404], ['/x', 404], ['/' + 'a'.repeat(60), 404]];
  for (const [p, st] of expect) {
    const r = await call(`https://macframes.io${p}`, { db });
    if (st != null) assert.equal(r.status, st, p);
    if (p === '/booked') assert.equal(r.headers.get('Location'), 'https://macframes.io/prep?booked=1', '/booked is the /prep?booked=1 hop, not a word');
    else assert.notEqual(r.status, 302, `${p} is no word link`);
  }
  assert.equal(clicks(db).length, 0, 'no click rows for site paths');
  // HEAD and POST on a word: no click, no redirect loop.
  assert.equal((await call('https://macframes.io/neon', { db, method: 'HEAD' })).status, 302);
  assert.equal(clicks(db).length, 0, 'HEAD is no click');
});

test('a bot user agent is stored flagged (never counted); ?qc=1 is stored as a test row', async () => {
  const db = sqliteD1();
  assert.equal((await call('https://macframes.io/neon', { db, headers: { 'User-Agent': BOT } })).status, 302);
  assert.equal((await call('https://macframes.io/neon?qc=1', { db })).status, 302);
  const c = clicks(db);
  assert.equal(c.length, 2);
  assert.equal(c[0].is_bot, 1); assert.ok(c[0].bot_reason);
  assert.equal(c[1].is_test, 1); assert.equal(c[1].team, 1);
});

test('jonmac.ai/<word> is unchanged: still Skool, still a plain word click (no destination)', async () => {
  const db = sqliteD1();
  const r = await call('https://jonmac.ai/neon', { db });
  assert.equal(r.status, 302);
  assert.match(r.headers.get('Location'), /^https:\/\/www\.skool\.com\/jonmac\/about\?utm_source=youtube&utm_medium=video&utm_campaign=neon$/);
  const c = clicks(db);
  assert.equal(c.length, 1); assert.equal(c[0].slug, 'neon'); assert.equal(c[0].dest, null);
});

test('a lead after a word click carries the word (first touch), and Track shows clicks, visits, leads per word and video', async () => {
  const db = withWord(sqliteD1());
  await call('https://jonmac.ai/robotx2', { db }); // an old jonmac.ai click on the same word
  const r1 = await call('https://macframes.io/robotx2', { db, headers: { Referer: 'https://www.youtube.com/' } });
  const r2 = await call(loc(r1).href, { db });
  const ck = cookiesOf(r2);
  // a later direct visit in a new session
  db.sqlite.exec("UPDATE mf_visits SET at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 hours')");
  const r3 = await call('https://macframes.io/', { db, headers: { Cookie: /mf_vid=[0-9a-f]{32}/.exec(ck)[0] } });
  const ck3 = `${/mf_vid=[0-9a-f]{32}/.exec(ck)[0]}; ${/mf_sid=[0-9a-f]{32}/.exec(cookiesOf(r3))[0]}`;
  const body = { step: 'start', first_name: 'Dana', last_name: 'Test', email: 'dana@example.com', phone: '+15550100123', social_url: 'youtube.com/@dana', revenue: 'est_yes', sms_consent: false, landing: '/' };
  const a = await call('https://macframes.io/api/b2b/apply', { db, method: 'POST', headers: { Cookie: ck3, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await a.json()).ok, true);
  const t = rows(db, 'SELECT first_word, last_word FROM mf_lead_touch')[0];
  assert.equal(t.first_word, 'robotx2', 'first touch word');
  const d = await M.mfTrackView(db, new URLSearchParams(''), range());
  const w = (d.by_word || []).find((x) => x.word === 'robotx2');
  assert.ok(w, 'a by_word row');
  assert.equal(w.title, 'Robot Video Two');
  assert.equal(w.mf_clicks, 1); assert.equal(w.jm_clicks, 1); assert.equal(w.visits, 1); assert.equal(w.leads, 1);
  assert.equal(d.leads_list[0].word, 'robotx2');
  const html = T.renderTrack({ main: { ok: true, ...d } }, { view: 'macframes' }, { tk: { mf: { range: '7d' } } });
  assert.match(html, /macframes\.io\/robotx2/); assert.match(html, /Robot Video Two/);
});

test('macframes.io clicks never count as jonmac.ai (Skool) clicks: the Track click filter and the click audit leave them out', async () => {
  const { clickFilter, clickAudit } = await import('../src/trackfilter.js');
  const db = sqliteD1();
  await call('https://jonmac.ai/neon', { db });
  const count = async (opts) => { const F = await clickFilter(db, 'skool_clicks', 'k', opts); return (await db.prepare(`SELECT COUNT(*) AS n FROM skool_clicks k WHERE ${F.clause}`).bind(...F.params).first()).n; };
  const before = await count(); const auditBefore = await clickAudit(db, 'skool_clicks');
  await call('https://macframes.io/neon', { db, headers: { 'CF-Connecting-IP': '198.51.100.99' } });
  assert.equal(clicks(db).length, 2);
  assert.equal(await count(), before, 'jonmac.ai counts unchanged');
  assert.equal(await count({ macframes: true }), before + 1, 'the macframes.io card sees it');
  assert.deepEqual(await clickAudit(db, 'skool_clicks'), auditBefore, 'audit unchanged');
});

test('words with no video and no lead (typos, scanners) collapse into one Other row; real words keep their title', () => {
  const rows = [{ word: 'wp-admin', mf_clicks: 9, jm_clicks: 0, visits: 3, leads: 0, booked: 0 }, { word: 'neon', mf_clicks: 2, jm_clicks: 5, visits: 1, leads: 0, booked: 0 },
    { word: 'typo1', mf_clicks: 1, jm_clicks: 0, visits: 1, leads: 1, booked: 0 }];
  const out = M.finishWords(rows, new Map([['neon', { title: 'Gemini 4 Neon' }]]));
  assert.deepEqual(out.map((x) => [x.word, x.title, x.mf_clicks]), [['neon', 'Gemini 4 Neon', 2], ['typo1', null, 1], [null, null, 9]]);
  assert.equal(out[2].other, 1);
  const html = T.renderTrack({ main: { ok: true, by_word: out } }, { view: 'macframes' }, { tk: { mf: { range: '7d' } } });
  assert.match(html, /Other words \(1\)/); assert.doesNotMatch(html, /wp-admin/);
});

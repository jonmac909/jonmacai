// Card t_6753680821b64fa7 (Sydney 2026-12-14, Track health). Planted tests: each fails on origin/main before this change.
// 1. Relay link sweeps (2026-12-14 12:10-12:59Z: every word link opened twice within a second from two home-ISP or YouTube
//    AS36040 IPs, YouTube referrer, desktop UA) are flagged; real viewers on the same links stay counted.
// 2. The YouTube platform KPIs sum the Studio snapshots their piece rows show (impressions, weighted CTR / AVD / AVP).
// 3. A YouTube piece made by a word link is tagged at once, and the import names it (counts.bare) until it has a date.
// New exports are read from the module objects, so on the old code each test fails by assertion, not by an import error.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as TF from '../src/trackfilter.js';
import * as SL from '../src/shortlinks.js';
import { ingestPublic } from '../src/trackv2_collect.js';
import { addDays, ymdOf } from '../src/trackv2_api.js';
import * as UI from '../public/d3/js/track.js';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { sqliteD1 } from './sqlited1.mjs';

const DESK = ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:162.0) Gecko/20100101 Firefox/162.0'];
const YT_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 com.google.ios.youtube/21.45.4 (iPhone16,2; U; CPU iOS 26_1 like Mac OS X; en_US)';
const NETS = [[5089, 'Virgin Media Limited', 'GB'], [5378, 'Vodafone Limited', 'GB'], [18881, 'TELEFONICA BRASIL S.A', 'BR'], [701, 'Verizon Business', 'US'], [7922, 'Comcast Cable Communications, LLC', 'US']];
const T0 = Date.parse('2026-12-14T12:12:25.538Z');
const at = (ms) => new Date(ms).toISOString();

// The 12-14 sweep: one word every 18 s, each opened twice ~0.5 s apart from two different IPs (rows as stored, unflagged).
function sweep(words, start = T0, idBase = 1000) {
  const out = [];
  words.forEach((w, i) => {
    for (let k = 0; k < 2; k++) {
      const n = NETS[(i * 2 + k) % NETS.length];
      out.push({ id: idBase + i * 2 + k, link: w, at: at(start + i * 18000 + k * 500), ip: `81.${i}.${k}.${(i * 7 + k) % 250}`, ua: DESK[(i + k) % DESK.length],
        referrer: 'www.youtube.com/', visitor_id: `v${i}${k}`, country: n[2], asn: n[0], as_org: n[1], team: null, platform: 'yt' });
    }
  });
  return out;
}
const WORDS = ['topview11', 'sound10', 'edit10', 'create10', 'soro10', 'tool10', 'turns10', 'tiktok10', 'exactly10', 'lovart10'];

test('planted: the 12-14 relay sweep (2 hits per word from 2 IPs, YouTube referrer) is flagged relay; old filter keeps it', () => {
  const rows = sweep(WORDS);
  const flags = TF.flagNeighbours(rows);
  const relay = rows.filter((r) => flags.get(r.id) === 'relay').length;
  assert.equal(relay, rows.length, `all ${rows.length} sweep clicks are relay (old code: ${[...flags.values()].join(',') || 'none flagged'})`);
  assert.ok(TF.BOT_REASONS.includes('relay'));
});

test('planted: real viewers stay counted next to and outside a sweep', () => {
  const rows = sweep(WORDS);
  // a real phone viewer on a swept word, 20 s after the crawler; a real desktop viewer on another word mid-sweep
  const human = [
    { id: 1, link: 'lovart10', at: at(T0 + 9 * 18000 + 20000), ip: '24.80.1.2', ua: YT_IOS, referrer: 'www.youtube.com/', country: 'US', asn: 21928, as_org: 'T-Mobile USA, Inc.', platform: 'yt' },
    { id: 2, link: 'qwen', at: at(T0 + 3 * 18000 + 300), ip: '24.80.9.9', ua: DESK[0], referrer: 'www.youtube.com/', country: 'CA', asn: 852, as_org: 'TELUS Communications Inc.', platform: 'yt' },
  ];
  const flags = TF.flagNeighbours([...rows, ...human]);
  assert.equal(flags.get(1), undefined);
  assert.equal(flags.get(2), undefined);
  // a popular new video: pairs of viewers within 2 s on ONE link all day, and pairs on 4 links in 3 minutes: not a sweep
  const popular = [];
  for (let i = 0; i < 20; i++) for (let k = 0; k < 2; k++) popular.push({ id: 100 + i * 2 + k, link: 'newvid', at: at(T0 + i * 9000 + k * 700), ip: `70.1.${i}.${k}`, ua: YT_IOS, referrer: 'www.youtube.com/', platform: 'yt' });
  const four = sweep(WORDS.slice(0, TF.RELAY_MIN_LINKS ? TF.RELAY_MIN_LINKS - 1 : 4), T0, 500);
  const f2 = TF.flagNeighbours([...popular, ...four]);
  assert.equal([...f2.values()].filter((v) => v === 'relay').length, 0, 'one hot link or 4 links with pairs is not a relay sweep');
  // a lead or buyer click inside a sweep is never relay (scannerExempt)
  const f3 = TF.flagNeighbours(rows, new Map(), TF.rowBotReason, TF.onYouTubeLink, (r) => r.id === 1000);
  assert.equal(f3.get(1000), undefined);
});

test('planted: YouTube LLC (AS36040) is a datacenter; a home ISP is not', () => {
  assert.equal(TF.rowBotReason({ ip: '74.125.1.1', ua: DESK[0], asn: 36040, as_org: 'YouTube, LLC' }), 'datacenter');
  assert.equal(TF.rowBotReason({ ip: '81.1.1.1', ua: DESK[0], asn: 5089, as_org: 'Virgin Media Limited' }), null);
});

test('planted: stored at insert (postInsertCheck) and dropped from the click audit; real clicks kept', async () => {
  const db = sqliteD1();
  const rows = sweep(WORDS);
  const ins = (r) => db.prepare('INSERT INTO skool_clicks (id, slug, at, referrer, country, ip, ua, visitor_id, asn, as_org, is_bot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)')
    .bind(r.id, r.link, r.at, r.referrer, r.country, r.ip, r.ua, r.visitor_id || null, r.asn, r.as_org).run();
  const human = { id: 1, link: 'qwen', at: at(T0 + 3 * 18000 + 300), ip: '24.80.9.9', ua: YT_IOS, referrer: 'www.youtube.com/', country: 'CA', asn: 852, as_org: 'TELUS Communications Inc.' };
  await ins(human);
  await TF.postInsertCheck(db, 'skool_clicks', { ...human, slug: human.link }, 'yt');
  for (const r of rows) { await ins(r); await TF.postInsertCheck(db, 'skool_clicks', { ...r, slug: r.link }, 'yt'); }
  const flagged = (await db.prepare("SELECT COUNT(*) n FROM skool_clicks WHERE is_bot = 1 AND bot_reason = 'relay'").first()).n;
  assert.equal(flagged, rows.length, 'every sweep click stored is_bot = 1, relay');
  const audit = await TF.clickAudit(db, 'skool_clicks', '2026-12-14T00:00:00Z', '2026-12-15T00:00:00Z');
  assert.equal(audit.kept, 1, 'only the real click is kept');
  assert.equal(audit.flagged_by.relay, rows.length);
});

// ---- 2. YouTube platform KPIs from Studio snapshots ----
const SECRET = 'test-session-secret-32-bytes-ok!';
async function api(env, path) {
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { headers: h }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}

test('planted: YouTube platform KPIs give impressions, weighted CTR, AVD and AVP from the Studio numbers the rows show', async () => {
  const db = sqliteD1();
  const env = { DB: db, SESSION_SECRET: SECRET };
  const now = Date.now(), today = ymdOf(now);
  const p = (id, views) => ({ external_id: id, account: 'jon-mac', title: id, posted_at: new Date(now - 5 * 864e5).toISOString(), format: 'long', views });
  await ingestPublic({ DB: db }, { pieces: [p('StudioVidA1', 900), p('StudioVidB2', 100), p('NoStudioC33', 50)] }, { nowMs: now });
  await ingestPublic({ DB: db }, { metrics: [
    { video_id: 'StudioVidA1', date: today, views: 3000, impressions: 30000, ctr: 6, avd: 300, avp: 40 },
    { video_id: 'StudioVidB2', date: today, views: 1000, impressions: 10000, ctr: 2, avd: 100, avp: 20 },
  ] }, { nowMs: now });
  const r = await api(env, '/platforms/yt?range=30d');
  assert.equal(r.status, 200);
  const k = r.body.kpis;
  // CTR weighted by impressions: (6*30000 + 2*10000) / 40000 = 5; AVD by views: (300*3000 + 100*1000) / 4000 = 250;
  // AVP by views: (40*3000 + 20*1000) / 4000 = 35. The piece with no Studio numbers adds nothing.
  assert.deepEqual([k.impressions, k.ctr, k.avd, k.avp, k.studio_pieces, k.studio_as_of], [40000, 5, 250, 35, 2, today]);
  const rows = Object.fromEntries(r.body.pieces.map((x) => [x.external_id, x]));
  assert.equal(rows.StudioVidA1.impressions + rows.StudioVidB2.impressions, k.impressions, 'the KPI is the sum of the rows');
  // a range with no snapshot inside it: empty KPIs, never invented
  const old = await api(env, `/platforms/yt?range=custom&from=${addDays(today, -10)}&to=${addDays(today, -3)}`);
  assert.deepEqual([old.body.kpis.ctr, old.body.kpis.avd, old.body.kpis.studio_pieces], [null, null, 0]);
});

test('planted: the YouTube platform page shows Impressions, CTR, AVD and AVP cards with the Studio date', () => {
  assert.equal(typeof UI.ytKpiRow, 'function', 'no YouTube KPI row on the platform page');
  const html = UI.ytKpiRow({ impressions: 40000, ctr: 5, avd: 250, avp: 35, studio_pieces: 2, studio_as_of: '2026-12-14' });
  for (const s of ['Impressions', '40,000', 'CTR', '5%', 'AVD', '4:10', 'AVP', '35%', 'as of 2026-12-14', '2 videos']) assert.ok(html.includes(s), `missing ${s}`);
  const none = UI.ytKpiRow({ impressions: 0, ctr: null, avd: null, avp: null, studio_pieces: 0 });
  assert.ok(!/as of/.test(none) && !/n\/a/.test(none), 'no numbers: empty cards, no invented values');
});

// ---- 3. back-catalog pieces made by word links ----
test('planted: a word link on an unseen video makes a tagged piece; the import names it until it has a date, then fills it', async () => {
  const db = sqliteD1();
  const now = Date.parse('2026-12-14T11:51:05Z');
  const piece = await SL.ensureTracked(db, { slug: 'lovart10', code: 'yt', title: 'Lovart Turns 1 Phone Photo Into 96 Product Shots (Full Tutorial)', youtube_url: 'https://www.youtube.com/watch?v=YwFE2V7bPu0' }, now);
  const tags = JSON.parse(piece.tags);
  assert.ok(tags.topic && tags.hook && tags.cta, `tagged at insert: ${piece.tags}`);
  assert.equal(piece.posted_at, null);
  const ask = await ingestPublic({ DB: db }, { pieces: [] }, { nowMs: now });
  assert.deepEqual(ask.bare, ['YwFE2V7bPu0'], 'the import is told which videos have no date');
  // the GPU1 import sends it back from the YouTube Data API (Jon Mac main, 2026-08-05, 1,565 views)
  const done = await ingestPublic({ DB: db }, { pieces: [{ external_id: 'YwFE2V7bPu0', account: 'jon-mac', title: 'Lovart Turns 1 Phone Photo Into 96 Product Shots (Full Tutorial)', posted_at: '2026-08-05T17:04:54Z', format: 'long', views: 1565 }] }, { nowMs: now + 3600e3 });
  assert.equal(done.bare, undefined);
  const row = await db.prepare("SELECT posted_at, account, tags FROM tr_pieces WHERE external_id = 'YwFE2V7bPu0'").first();
  assert.deepEqual([row.posted_at, row.account], ['2026-08-05T17:04:54.000Z', 'jon-mac']);
  assert.deepEqual(JSON.parse(row.tags), tags, 'tags kept');
  const views = await db.prepare("SELECT SUM(views) v FROM tr_daily d JOIN tr_pieces p ON p.id = d.piece_id WHERE p.external_id = 'YwFE2V7bPu0'").first();
  assert.equal(views.v, 1565);
});

test('planted: the import tags a piece it receives that has no tags yet', async () => {
  const db = sqliteD1();
  const now = Date.parse('2026-12-14T12:00:00Z');
  await db.prepare("INSERT INTO tr_pieces (platform, external_id, title, url, tags, created_at, updated_at) VALUES ('yt', 'zO3oWlar2Ec', 'I Made 18 UGC Ads From 1 Product Photo (Full Arcads Tutorial)', 'https://www.youtube.com/watch?v=zO3oWlar2Ec', '{}', 'x', 'x')").run();
  await ingestPublic({ DB: db }, { pieces: [{ external_id: 'zO3oWlar2Ec', account: 'jon-mac', title: 'I Made 18 UGC Ads From 1 Product Photo (Full Arcads Tutorial)', posted_at: '2026-08-04T13:00:04Z', format: 'long', views: 2149 }] }, { nowMs: now });
  const t = JSON.parse((await db.prepare("SELECT tags FROM tr_pieces WHERE external_id = 'zO3oWlar2Ec'").first()).tags);
  assert.equal(t.format, 'long');
  assert.equal(t.cta, 'Skool link in description');
  assert.ok(t.topic && t.hook);
});

// ---- review fixes ----
test('planted (review): desktop viewers in pairs on a busy link are not a sweep (hot-link guard)', () => {
  const busy = [];
  // a new video: 10 desktop viewers on ONE link inside 3 minutes, in pairs, plus 4 swept words: 5 links with pairs
  for (let i = 0; i < 5; i++) for (let k = 0; k < 2; k++) busy.push({ id: 300 + i * 2 + k, link: 'newvid', at: at(T0 + i * 15000 + k * 600), ip: `70.2.${i}.${k}`, ua: DESK[k], referrer: 'www.youtube.com/', platform: 'yt' });
  const four = sweep(WORDS.slice(0, 4), T0, 500);
  const f = TF.flagNeighbours([...busy, ...four]);
  assert.equal(busy.filter((r) => f.get(r.id) === 'relay').length, 0, 'busy-link viewers stay counted');
  assert.equal(four.filter((r) => f.get(r.id) === 'relay').length, 0, '4 swept links alone are under RELAY_MIN_LINKS');
});

test('planted (review): a relay flag is cleared when the click turns out to be a lead (syncScannerFlags), like burst/publish', async () => {
  const db = sqliteD1();
  const rows = sweep(WORDS);
  for (const r of rows) {
    await db.prepare('INSERT INTO skool_clicks (id, slug, at, referrer, country, ip, ua, asn, as_org, is_bot, bot_reason) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)')
      .bind(r.id, r.link, r.at, r.referrer, r.country, r.ip, r.ua, r.asn, r.as_org, 'relay').run();
  }
  const lead = rows[4]; // this "sweep" hit was a person: they sign up on the same word from the same IP later
  await db.prepare('INSERT INTO skool_leads (slug, email, at, ip, ua) VALUES (?, ?, ?, ?, ?)').bind(lead.link, 'real@person.com', at(T0 + 3600e3), lead.ip, lead.ua).run();
  await TF.syncScannerFlags(db);
  const got = await db.prepare('SELECT is_bot, bot_reason FROM skool_clicks WHERE id = ?').bind(lead.id).first();
  assert.deepEqual([got.is_bot, got.bot_reason], [0, null], 'the lead click is counted again');
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM skool_clicks WHERE bot_reason = 'relay'").first()).n, rows.length - 1);
});

test('planted (review): a word link on a /shorts/ URL is tagged as a Short', async () => {
  const db = sqliteD1();
  const p = await SL.ensureTracked(db, { slug: 'shorty10', code: 'yt', title: 'A quick one', youtube_url: 'https://www.youtube.com/shorts/AbCdEfGhIjK' }, Date.parse('2026-12-14T12:00:00Z'));
  assert.equal(JSON.parse(p.tags).length, 'Short-form');
});

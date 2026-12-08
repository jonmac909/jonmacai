// t_084b33d2b8324c0c: all 4 Jon Mac YouTube channels in Track, and the Studio metrics ingest (POST /dash/__internal/track-ingest
// { metrics }) with its numbers on /dashboard/api/track2 and the Track page. Planted: each test fails on the code before it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import { collectYouTubePublic, ingestPublic, YT_CHANNELS, YT_CHANNEL_IDS } from '../src/trackv2_collect.js';
import { trackIngestRoute } from '../src/cron.js';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { addDays, ymdOf } from '../src/trackv2_api.js';

const NOW = Date.parse('2026-11-29T16:00:00Z'); // 09:00 Kelowna, Vancouver day 2026-11-29
const DB0 = () => sqliteD1();
const rows = async (db, sql, ...a) => (await db.prepare(sql).bind(...a).all()).results;
const VID = 'StudioVid01';
const piece = { external_id: VID, account: 'jon-mac', title: 'Studio one', posted_at: '2026-11-20T15:00:00Z', format: 'long', views: 900 };
const good = { video_id: VID, date: '2026-11-28', views: 1234, impressions: 20000, ctr: 5.2, avd: 312.5, avp: 41.5, duration_sec: 760 };
const studioCount = async (db) => (await db.prepare('SELECT COUNT(*) n FROM tr_daily WHERE studio_views IS NOT NULL OR studio_impressions IS NOT NULL OR studio_ctr IS NOT NULL OR studio_avd IS NOT NULL OR studio_avp IS NOT NULL').first()).n;
const snapshot = async (db) => JSON.stringify([await rows(db, 'SELECT * FROM tr_daily ORDER BY piece_id, date'), await rows(db, 'SELECT * FROM tr_pieces ORDER BY id')]);

test('planted: both new channel ids are in YT_CHANNELS and the feed list, under their own slugs', () => {
  assert.equal(YT_CHANNEL_IDS['jon-mac-creates'], 'UCkFjK8d-7lfxqv3QUg8cI5Q');
  assert.equal(YT_CHANNEL_IDS['jon-mac-future'], 'UC-IKqe1B22dw4ki-C_L_Aig');
  assert.equal(YT_CHANNELS['jon-mac-creates'], 'Jon Mac Creates');
  assert.equal(YT_CHANNELS['jon-mac-future'], 'Jon Mac Future');
  assert.deepEqual(Object.keys(YT_CHANNEL_IDS).sort(), Object.keys(YT_CHANNELS).sort());
});

test('planted: the public collector reads all 4 feeds and files each video under its channel', async () => {
  const db = DB0();
  const asked = [];
  const feed = (cid) => `<feed>${[1, 2].map((n) => `<entry><yt:videoId>${cid.slice(2, 10)}_v${n}</yt:videoId><title>${cid} ${n}</title><published>2026-11-2${n}T10:00:00+00:00</published><media:statistics views="${n * 10}"/></entry>`).join('')}</feed>`;
  const fetchFn = async (url) => { const cid = new URL(url).searchParams.get('channel_id'); asked.push(cid); return new Response(feed(cid)); };
  await collectYouTubePublic({ DB: db }, { fetchFn, nowMs: NOW });
  assert.equal(asked.length, 4);
  const per = Object.fromEntries((await rows(db, "SELECT account, COUNT(*) n FROM tr_pieces WHERE platform = 'yt' GROUP BY account")).map((r) => [r.account, r.n]));
  assert.deepEqual(per, { 'jon-mac': 2, jonmacai: 2, 'jon-mac-creates': 2, 'jon-mac-future': 2 });
});

test('old pieces payload: same answer and rows as before; new channel accounts accepted', async () => {
  const db = DB0();
  assert.deepEqual(await ingestPublic({ DB: db }, { pieces: [piece] }, { nowMs: NOW }), { pieces: 1, links: 1, rows: 1 });
  assert.deepEqual(await ingestPublic({ DB: db }, { pieces: [{ ...piece, external_id: 'CreatesVid1', account: 'jon-mac-creates' }, { ...piece, external_id: 'FutureVid01', account: 'jon-mac-future' }] }, { nowMs: NOW }),
    { pieces: 2, links: 2, rows: 2 });
  await assert.rejects(ingestPublic({ DB: db }, { pieces: [{ ...piece, account: 'jonmacbiz' }] }, { nowMs: NOW }), RangeError);
  const env = { TRACK_INGEST_KEY: 'k3y', DB: db };
  const r = await trackIngestRoute(new Request('https://jonmac.ai/dash/__internal/track-ingest', { method: 'POST', headers: { 'x-ingest-key': 'k3y' }, body: JSON.stringify({ pieces: [piece] }) }), env);
  assert.deepEqual(await r.json(), { ok: true, pieces: 1, links: 0, rows: 1 });
});

test('planted: Studio metrics are stored on the day for a known video, length on the piece', async () => {
  const db = DB0();
  await ingestPublic({ DB: db }, { pieces: [piece] }, { nowMs: NOW });
  const out = await ingestPublic({ DB: db }, { metrics: [good] }, { nowMs: NOW });
  assert.deepEqual(out, { pieces: 0, links: 0, rows: 0, metrics: { written: 1, skipped: [] } });
  const [d] = await rows(db, "SELECT d.date, d.studio_views, d.studio_impressions, d.studio_ctr, d.studio_avd, d.studio_avp, d.views, d.views_total FROM tr_daily d JOIN tr_pieces p ON p.id = d.piece_id WHERE p.external_id = ? AND d.date = '2026-11-28'", VID);
  assert.deepEqual(d, { date: '2026-11-28', studio_views: 1234, studio_impressions: 20000, studio_ctr: 5.2, studio_avd: 312.5, studio_avp: 41.5, views: null, views_total: null });
  assert.equal((await db.prepare('SELECT duration_sec FROM tr_pieces WHERE external_id = ?').bind(VID).first()).duration_sec, 760);
  // a later body with one field keeps the others (upsert, a missing field is not a clear)
  await ingestPublic({ DB: db }, { metrics: [{ video_id: VID, date: '2026-11-28', ctr: 6 }] }, { nowMs: NOW });
  assert.deepEqual(Object.values((await rows(db, "SELECT studio_ctr, studio_avd FROM tr_daily WHERE date = '2026-11-28'"))[0]), [6, 312.5]);
  // top-level date is the default for rows without one
  await ingestPublic({ DB: db }, { date: '2026-11-29', metrics: [{ video_id: VID, impressions: 25000 }] }, { nowMs: NOW });
  assert.equal((await db.prepare("SELECT studio_impressions n FROM tr_daily WHERE date = '2026-11-29'").first()).n, 25000);
});

test('planted: bad values reject the whole body and write nothing', async () => {
  const db = DB0();
  await ingestPublic({ DB: db }, { pieces: [piece] }, { nowMs: NOW });
  const before = await snapshot(db);
  const bads = [
    { ...good, views: '1234' }, { ...good, ctr: 101 }, { ...good, ctr: -0.1 }, { ...good, avp: 100.5 }, { ...good, avd: -1 }, { ...good, impressions: 1.5 },
    { ...good, duration_sec: 0 }, { ...good, views: Number.NaN }, { ...good, date: '2026-11-31' }, { ...good, date: '2026-11-30' }, { ...good, date: undefined },
    { ...good, video_id: "x'; DROP" }, { video_id: VID, date: '2026-11-28' }, null, [good],
  ];
  for (const bad of bads) await assert.rejects(ingestPublic({ DB: db }, { metrics: [good, bad] }, { nowMs: NOW }), RangeError, JSON.stringify(bad));
  await assert.rejects(ingestPublic({ DB: db }, { metrics: [good, good] }, { nowMs: NOW }), /twice/);
  await assert.rejects(ingestPublic({ DB: db }, { metrics: [] }, { nowMs: NOW }), RangeError);
  await assert.rejects(ingestPublic({ DB: db }, { metrics: Array.from({ length: 101 }, (_, i) => ({ ...good, date: addDays('2026-01-01', i) })) }, { nowMs: NOW }), RangeError);
  await assert.rejects(ingestPublic({ DB: db }, { metrics: [good], dry_run: 'yes' }, { nowMs: NOW }), RangeError);
  await assert.rejects(ingestPublic({ DB: db }, { metrics: [good], pieces: 'x' }, { nowMs: NOW }), RangeError);
  assert.equal(await snapshot(db), before);
  // through the route: 400 with the reason
  const r = await trackIngestRoute(new Request('https://jonmac.ai/dash/__internal/track-ingest', { method: 'POST', headers: { 'x-ingest-key': 'k' }, body: JSON.stringify({ metrics: [{ ...good, ctr: 450 }] }) }), { TRACK_INGEST_KEY: 'k', DB: db });
  assert.equal(r.status, 400);
  assert.match((await r.json()).error, /ctr must be a percent from 0 to 100/);
});

test('planted: an unknown video is skipped and listed, never made into a piece', async () => {
  const db = DB0();
  await ingestPublic({ DB: db }, { pieces: [piece] }, { nowMs: NOW });
  const pieces = (await db.prepare('SELECT COUNT(*) n FROM tr_pieces').first()).n;
  const out = await ingestPublic({ DB: db }, { metrics: [good, { ...good, video_id: 'NotInTrack1' }] }, { nowMs: NOW });
  assert.deepEqual(out.metrics, { written: 1, skipped: ['NotInTrack1'] });
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM tr_pieces').first()).n, pieces);
  assert.equal(await studioCount(db), 1);
});

test('planted: the same body twice leaves the same rows (no double)', async () => {
  const db = DB0();
  await ingestPublic({ DB: db }, { pieces: [piece] }, { nowMs: NOW });
  const body = { metrics: [good, { ...good, date: '2026-11-27', views: 1000 }] };
  await ingestPublic({ DB: db }, body, { nowMs: NOW });
  const once = await rows(db, 'SELECT piece_id, date, studio_views, studio_impressions, studio_ctr, studio_avd, studio_avp FROM tr_daily ORDER BY date');
  await ingestPublic({ DB: db }, body, { nowMs: NOW });
  assert.deepEqual(await rows(db, 'SELECT piece_id, date, studio_views, studio_impressions, studio_ctr, studio_avd, studio_avp FROM tr_daily ORDER BY date'), once);
  assert.equal(await studioCount(db), 2);
});

test('planted: dry_run answers what would be written and writes nothing', async () => {
  const db = DB0();
  await ingestPublic({ DB: db }, { pieces: [piece] }, { nowMs: NOW });
  const before = await snapshot(db);
  const out = await ingestPublic({ DB: db }, { dry_run: true, metrics: [good, { ...good, video_id: 'NotInTrack1' }], pieces: [{ ...piece, external_id: 'BrandNew001' }] }, { nowMs: NOW });
  assert.equal(out.dry_run, true);
  assert.equal(out.pieces, 1);
  assert.equal(out.metrics.written, 0);
  assert.deepEqual(out.metrics.skipped, ['NotInTrack1']);
  assert.equal(out.metrics.would_write.length, 1);
  assert.equal(out.metrics.would_write[0].ctr, 5.2);
  assert.ok(out.metrics.would_write[0].piece_id > 0);
  assert.equal(await snapshot(db), before);
});

// ---- the API and the page ----
const SECRET = 'test-session-secret-32-bytes-ok!';
async function api(env, path) {
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { headers: h }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}

test('planted: track2 shows Studio impressions, CTR, AVD and AVP where present, null (not 0) where missing', async () => {
  const db = DB0();
  const env = { DB: db, SESSION_SECRET: SECRET };
  const today = ymdOf(Date.now());
  const now = Date.now();
  await ingestPublic({ DB: db }, { pieces: [{ ...piece, posted_at: new Date(now - 5 * 864e5).toISOString() }, { ...piece, external_id: 'NoStudio001', posted_at: new Date(now - 5 * 864e5).toISOString() }] }, { nowMs: now });
  await ingestPublic({ DB: db }, { metrics: [{ ...good, date: addDays(today, -2), impressions: 100 }, { ...good, date: addDays(today, -1) }] }, { nowMs: now });
  const r = await api(env, '/platforms/yt?range=30d');
  assert.equal(r.status, 200);
  const by = Object.fromEntries(r.body.pieces.map((p) => [p.external_id, p]));
  const s = by[VID];
  assert.deepEqual([s.impressions, s.ctr, s.avd, s.avp, s.duration_sec, s.studio_as_of], [20000, 5.2, 312.5, 41.5, 760, addDays(today, -1)], 'newest snapshot, not a sum');
  const n = by.NoStudio001;
  assert.deepEqual([n.impressions, n.ctr, n.avd, n.avp, n.duration_sec], [null, null, null, null, null]);
  assert.ok(Number.isFinite(r.body.kpis.impressions), 'totals stay numbers');
  const one = await api(env, `/pieces/${s.id}?range=30d`);
  assert.deepEqual([one.body.funnel.impressions, one.body.funnel.ctr, one.body.funnel.avd, one.body.funnel.avp], [20000, 5.2, 312.5, 41.5]);
  // a range that ends before the first snapshot has none
  const early = await api(env, `/platforms/yt?range=custom&from=${addDays(today, -10)}&to=${addDays(today, -3)}`);
  assert.equal(early.body.pieces.find((p) => p.external_id === VID).ctr, null);
});

test('planted: the Track page has Impressions and AVP columns for YouTube, empty when missing', async () => {
  const { ytVal, pct, int, dur } = await import('../public/d3/js/track.js');
  assert.equal(ytVal(null, pct), '');
  assert.equal(ytVal(undefined, dur), '');
  assert.equal(ytVal(0, int), '0');
  assert.equal(ytVal(41.5, pct), '41.5%');
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../public/d3/js/track.js', import.meta.url), 'utf8');
  assert.match(src, /\['impressions', 'Impressions'\], \['ctr', 'CTR'\], \['avd', 'AVD'\], \['avp', 'AVP'\]/);
});

test("planted (review): dry_run counts a video sent in the same body's pieces as known, like the real run", async () => {
  const db = DB0();
  const body = { dry_run: true, pieces: [piece], metrics: [good] };
  const dry = await ingestPublic({ DB: db }, body, { nowMs: NOW });
  assert.deepEqual([dry.metrics.skipped, dry.metrics.would_write.length, dry.metrics.would_write[0].piece_id], [[], 1, null]);
  const real = await ingestPublic({ DB: db }, { ...body, dry_run: false }, { nowMs: NOW });
  assert.deepEqual(real.metrics, { written: 1, skipped: [] });
});

test('planted (review): a snapshot older than the range is not shown; a real 0 impressions stays 0', async () => {
  const db = DB0();
  const env = { DB: db, SESSION_SECRET: SECRET };
  const today = ymdOf(Date.now());
  const now = Date.now();
  await ingestPublic({ DB: db }, { pieces: [{ ...piece, posted_at: new Date(now - 60 * 864e5).toISOString() }, { ...piece, external_id: 'ZeroImpr001', posted_at: new Date(now - 5 * 864e5).toISOString() }] }, { nowMs: now });
  await ingestPublic({ DB: db }, { metrics: [{ ...good, date: addDays(today, -20) }] }, { nowMs: now });
  const zero = (await db.prepare("SELECT id FROM tr_pieces WHERE external_id = 'ZeroImpr001'").first()).id;
  await db.prepare('INSERT INTO tr_daily (piece_id, date, views, impressions, updated_at) VALUES (?, ?, 5, 0, ?)').bind(zero, addDays(today, -1), 'x').run();
  const by = async (range) => Object.fromEntries((await api(env, `/platforms/yt?range=${range}`)).body.pieces.map((p) => [p.external_id, p]));
  const week = await by('7d');
  assert.deepEqual([week[VID].ctr, week[VID].avp, week[VID].studio_as_of], [null, null, null], 'a 20-day-old snapshot is not this week');
  assert.equal(week.ZeroImpr001.impressions, 0);
  const month = await by('30d');
  assert.deepEqual([month[VID].ctr, month[VID].studio_as_of], [5.2, addDays(today, -20)]);
});
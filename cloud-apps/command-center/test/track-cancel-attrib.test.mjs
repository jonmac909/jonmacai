// Planted regression tests for Track cancel attribution (t_f69a5d7773dc4e0d):
// Before the fix, looseOf ran the 24 h last-click guess on cancels too, so platforms/yt and pieces/:id
// put the 2026-12-06 15:48 PDT Direct cancel onto jonmac.ai/macframes while sales/recent said no source.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { loosePiece } from '../src/trackv2_match.js';
import { ensurePiece } from '../src/trackv2_collect.js';
import { sqliteD1 } from './sqlited1.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const NOW = Date.parse('2026-12-07T14:00:00Z'); // 07:00 Kelowna (UTC-7)

async function api(env, path) {
  const h = new Headers({
    'User-Agent': 'node-test',
    Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`,
  });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { headers: h }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}

async function setup() {
  const db = sqliteD1();
  return { db, env: { DB: db, SESSION_SECRET: SECRET } };
}

test('planted: 2026-12-06 15:48 PDT Direct cancel with /macframes click 27 min prior agrees across platforms/yt, pieces/:id, and sales/recent', async () => {
  const { db, env } = await setup();
  const mac = await ensurePiece(db, { platform: 'yt', external_id: 'link:macframes', title: 'jonmac.ai/macframes' }, NOW);
  await db.prepare("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('macframes', 'MacFrames skill', '', '2026-11-17T15:19:57.000Z', 1)").run();
  await db.prepare("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('macframes', ?, '2026-12-01T00:00:00Z')").bind(mac.id).run();
  // Stranger clicks jonmac.ai/macframes from US 27 minutes before the cancel.
  await db.prepare("INSERT INTO skool_clicks (slug, at, country, city) VALUES ('macframes', '2026-12-06T22:20:50.228Z', 'US', 'Houston')").run();
  // Normal join 1 minute later (still credits macframes in both views).
  await db.prepare("INSERT INTO tr_skool_members (member_id, name, status, approved_at, ltv_cents, updated_at, joined_from, location) VALUES ('mjoin', 'New Join', 'active', '2026-12-06T22:21:30.000Z', 29900, 'x', 'external:jonmac.ai', 'austin (united states)')").run();
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:mjoin:join:1', 'skool', 'join', 299, 'USD', '2026-12-06T22:21:30.000Z', 'x')").run();
  // Exact Dec 6 15:48 PDT cancel: member joined 38 days earlier Direct, cancels with matched_piece = NULL.
  await db.prepare("INSERT INTO tr_skool_members (member_id, name, status, approved_at, cancelled_at, ltv_cents, updated_at, joined_from, location) VALUES ('mcancel', 'Old Member', 'cancelling', '2026-10-29T05:15:40.459Z', '2026-12-06T22:48:18.411Z', 900, 'x', 'direct:', 'vista (united states)')").run();
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:mcancel:cancel:1793250940459', 'skool', 'cancel', NULL, 'USD', '2026-12-06T22:48:18.411Z', 'x')").run();

  const q = 'range=custom&from=2026-12-06&to=2026-12-06';
  const rec = (await api(env, `/sales/recent?${q}`)).body;
  const cancelRow = rec.sales.find((s) => s.kind === 'cancel');
  assert.equal(cancelRow.piece, null, 'sales/recent: cancel has no piece');
  assert.equal(cancelRow.confidence, 'no source');
  assert.equal(cancelRow.unmatched, 'Unmatched (Skool says Direct)');
  const joinRow = rec.sales.find((s) => s.kind === 'join');
  assert.equal(joinRow.piece?.id, mac.id, 'sales/recent: join still credits macframes');

  const yt = (await api(env, `/platforms/yt?${q}`)).body;
  const macRow = yt.pieces.find((p) => p.id === mac.id);
  assert.equal(macRow.joins, 1, 'platforms/yt: macframes keeps its real join');
  assert.equal(macRow.cancels, 0, 'platforms/yt: macframes must NOT receive the Direct cancel');
  assert.equal(yt.kpis.cancels, 0, 'platforms/yt: kpis.cancels must NOT count a Direct cancel');

  const pv = (await api(env, `/pieces/${mac.id}?${q}`)).body;
  assert.equal(pv.funnel.joins, 1, 'pieces/:id: macframes keeps its real join');
  assert.equal(pv.funnel.cancels, 0, 'pieces/:id: macframes must NOT receive the Direct cancel');

  const home = (await api(env, `/home?${q}`)).body;
  assert.equal(home.sales_check.equal, true, 'home: sales_check remains balanced');
  assert.deepEqual(home.unmatched, [], 'home: cancel stays out of unmatched paid-sales buckets');
  assert.equal(home.totals.no_source, 0, 'home: cancel does not increment no_source joins');
  const ytSales = (await api(env, `/sales?platform=yt&${q}`)).body;
  assert.equal(ytSales.unmatched.length, 0, 'sales?platform=yt: cancel stays out of unmatched sales');
  assert.equal(ytSales.pieces.find((x) => x.id === mac.id)?.sales.length, 1, 'sales?platform=yt: only the real join');
});

test('planted: Direct cancel after an IG click does not land on /ig in platforms/ig', async () => {
  const { db, env } = await setup();
  const igBio = await ensurePiece(db, { platform: 'ig', external_id: 'link:ig', title: '@jonmacbiz bio link (jonmac.ai/ig)' }, NOW);
  await db.prepare("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('ig', 'Instagram bio', '', '2026-11-01T00:00:00Z', 0)").run();
  await db.prepare("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('ig', ?, '2026-12-01T00:00:00Z')").bind(igBio.id).run();
  await db.prepare("INSERT INTO skool_clicks (slug, at, country, city) VALUES ('ig', '2026-11-18T17:45:00.000Z', 'US', 'Miami')").run();
  await db.prepare("INSERT INTO tr_skool_members (member_id, name, status, approved_at, removed_at, ltv_cents, updated_at, joined_from, location) VALUES ('migc', 'Churned', 'churned', '2026-10-13T13:12:53.000Z', '2026-11-18T18:01:41.000Z', 900, 'x', 'direct:', 'west palm beach (united states)')").run();
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:migc:cancel:1', 'skool', 'cancel', NULL, 'USD', '2026-11-18T18:01:41.000Z', 'x')").run();

  const q = 'range=custom&from=2026-11-18&to=2026-11-18';
  const rec = (await api(env, `/sales/recent?${q}`)).body.sales.find((s) => s.kind === 'cancel');
  assert.equal(rec.piece, null);
  assert.equal(rec.confidence, 'no source');
  const ig = (await api(env, `/platforms/ig?${q}`)).body;
  assert.equal(ig.kpis.cancels, 0, 'platforms/ig: Direct cancel must not count on IG KPIs');
  assert.equal(ig.shared.cancels, 0, 'platforms/ig: Direct cancel must not count on IG shared');
  assert.equal(ig.pieces.find((p) => p.id === igBio.id).cancels, 0, 'platforms/ig: /ig bio link must have 0 cancels');
});

test('planted: YouTube joined_from cancel never takes a random YT video 24 h click, counts only at platform level', async () => {
  const { db, env } = await setup();
  const neon = await ensurePiece(db, { platform: 'yt', external_id: 'neonvid0001', title: 'Gemini 4 Neon', url: 'https://www.youtube.com/watch?v=neonvid0001' }, NOW);
  await db.prepare("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('neon', 'Gemini 4 Neon', 'https://youtu.be/neonvid0001', '2026-11-01T00:00:00Z', 0)").run();
  await db.prepare("INSERT INTO skool_clicks (slug, at, country, city) VALUES ('neon', '2026-11-23T17:50:00.000Z', 'US', 'Los Angeles')").run();
  await db.prepare("INSERT INTO tr_skool_members (member_id, name, status, approved_at, removed_at, ltv_cents, updated_at, joined_from, location) VALUES ('mytc', 'YT Churned', 'churned', '2026-10-09T18:13:24.000Z', '2026-11-23T18:14:00.000Z', 900, 'x', 'external:youtube.com', 'los angeles (united states)')").run();
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:mytc:cancel:1', 'skool', 'cancel', NULL, 'USD', '2026-11-23T18:14:00.000Z', 'x')").run();

  const q = 'range=custom&from=2026-11-23&to=2026-11-23';
  const rec = (await api(env, `/sales/recent?${q}`)).body.sales.find((s) => s.kind === 'cancel');
  assert.equal(rec.piece, null, 'sales/recent: no piece');
  assert.equal(rec.joined_from, 'YouTube');
  assert.equal(rec.unmatched, 'Unmatched (Skool says YouTube)');

  const yt = (await api(env, `/platforms/yt?${q}`)).body;
  assert.equal(yt.pieces.find((p) => p.id === neon.id).cancels, 0, 'platforms/yt: neon video must NOT be blamed for a 45-day-old cancel');
  assert.equal(yt.kpis.cancels, 1, 'platforms/yt: platform KPI still reflects Skool joined_from YouTube');

  const pv = (await api(env, `/pieces/${neon.id}?${q}`)).body;
  assert.equal(pv.funnel.cancels, 0, 'pieces/:id: neon has 0 cancels');
});

test('stored matched_piece cancel agrees across platforms/yt, pieces/:id, and sales/recent', async () => {
  const { db, env } = await setup();
  const vid = await ensurePiece(db, { platform: 'yt', external_id: 'vidmatched1', title: 'Matched Video' }, NOW);
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, matched_piece, at, created_at) VALUES ('skool:mm:cancel:1', 'skool', 'cancel', NULL, 'USD', ?, '2026-12-06T20:00:00.000Z', 'x')").bind(vid.id).run();

  const q = 'range=custom&from=2026-12-06&to=2026-12-06';
  const rec = (await api(env, `/sales/recent?${q}`)).body.sales.find((s) => s.kind === 'cancel');
  assert.equal(rec.piece?.id, vid.id, 'sales/recent: stored matched_piece shows piece');
  const yt = (await api(env, `/platforms/yt?${q}`)).body;
  assert.equal(yt.pieces.find((p) => p.id === vid.id).cancels, 1, 'platforms/yt: stored matched_piece shows cancel on piece');
  assert.equal(yt.kpis.cancels, 1);
  const pv = (await api(env, `/pieces/${vid.id}?${q}`)).body;
  assert.equal(pv.funnel.cancels, 1, 'pieces/:id: stored matched_piece shows cancel');
});

test('Instagram joined_from cancel never takes a random IG post click, counts only at platform/shared level', async () => {
  const { db, env } = await setup();
  const igBio = await ensurePiece(db, { platform: 'ig', external_id: 'link:ig', title: '@jonmacbiz bio link (jonmac.ai/ig)' }, NOW);
  await db.prepare("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('ig', 'Instagram bio', '', '2026-11-01T00:00:00Z', 0)").run();
  await db.prepare("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('ig', ?, '2026-12-01T00:00:00Z')").bind(igBio.id).run();
  await db.prepare("INSERT INTO skool_clicks (slug, at, country, city) VALUES ('ig', '2026-11-24T17:40:00.000Z', 'US', 'Austin')").run();
  await db.prepare("INSERT INTO tr_skool_members (member_id, name, status, approved_at, removed_at, ltv_cents, updated_at, joined_from, location) VALUES ('migjf', 'IG Churned', 'churned', '2026-10-10T10:00:00.000Z', '2026-11-24T18:00:00.000Z', 900, 'x', 'external:instagram.com', 'austin (united states)')").run();
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES ('skool:migjf:cancel:1', 'skool', 'cancel', NULL, 'USD', '2026-11-24T18:00:00.000Z', 'x')").run();

  const q = 'range=custom&from=2026-11-24&to=2026-11-24';
  const rec = (await api(env, `/sales/recent?${q}`)).body.sales.find((s) => s.kind === 'cancel');
  assert.equal(rec.piece, null);
  assert.equal(rec.joined_from, 'Instagram');
  assert.equal(rec.unmatched, 'Unmatched (Skool says Instagram)');

  const ig = (await api(env, `/platforms/ig?${q}`)).body;
  assert.equal(ig.pieces.find((p) => p.id === igBio.id).cancels, 0, 'platforms/ig: bio link piece must have 0 cancels');
  assert.equal(ig.shared.cancels, 1, 'platforms/ig: unowned IG joined_from cancel lands in shared bucket');
  assert.equal(ig.kpis.cancels, 1, 'platforms/ig: kpis.cancels reflects Skool joined_from Instagram');
});

test('loosePiece: never assigns a piece to a loose cancel even if a slug is present', () => {
  const own = new Map([['macframes', 350]]);
  assert.equal(loosePiece({ kind: 'cancel', slug: 'macframes' }, own), null);
  assert.equal(loosePiece({ kind: 'join', slug: 'macframes' }, own), 350);
});

// matchSale credits word-link clicks (jonmac.ai/<word>, skool_clicks.visitor_id from migration 0059) as well as /go/
// clicks: matched_click = -skool_clicks.id, piece by the link's owner; recent sales and /sales?platform= read the click back.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { linkVisitor, matchSale, parseRange, recentSales } from '../src/trackv2_api.js';
import { igHandle } from '../src/trackv2.js';
import { sqliteD1 } from './sqlited1.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const VID = 'b'.repeat(32);
const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString();

async function setup() {
  const db = sqliteD1();
  const piece = async (ext) => (await db.prepare(`INSERT INTO tr_pieces (platform, external_id, title, created_at, updated_at) VALUES ('yt', ?, ?, 'x', 'x')`).bind(ext, `Video ${ext}`).run()).meta.last_row_id;
  const P = await piece('neonvid'), Q = await piece('othervid');
  await db.prepare("INSERT OR REPLACE INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('neon', ?, 'x')").bind(P).run();
  await db.prepare('INSERT INTO tr_visitors (visitor_id, email, ig_handle, updated_at) VALUES (?, ?, ?, ?)').bind(VID, 'fan@x.com', 'fan_ig', 'x').run();
  const sale = (id, at, email, ig = null) => db.prepare(`INSERT INTO tr_sales (id, source, kind, amount, currency, email, ig_handle, at, created_at) VALUES (?, 'skool', 'join', 49, 'USD', ?, ?, ?, 'x')`).bind(id, email, ig, at).run();
  const word = async (at, vid = VID) => (await db.prepare("INSERT INTO skool_clicks (slug, at, country, visitor_id, city) VALUES ('neon', ?, 'US', ?, 'Austin')").bind(at, vid).run()).meta.last_row_id;
  const go = async (at, pid) => (await db.prepare("INSERT INTO tr_clicks (at, piece_id, platform, visitor_id) VALUES (?, ?, 'yt', ?)").bind(at, pid, VID).run()).meta.last_row_id;
  return { db, P, Q, sale, word, go };
}
const row = (db, id) => db.prepare('SELECT matched_piece, matched_click FROM tr_sales WHERE id = ?').bind(id).first();
async function salesView(db) {
  const h = new Headers({ Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}` });
  const r = await worker.fetch(new Request('https://jonmac.ai/dashboard/api/track2/sales?platform=youtube', { headers: h }), { DB: db, SESSION_SECRET: SECRET }, { waitUntil() {} });
  return r.json();
}

test('matchSale: a word-link click by the buyer email credits its piece; recent sales and the platform view say same email', async () => {
  const { db, P, Q, sale, word, go } = await setup();
  await go(ago(5), Q); // older /go/ click, same browser
  const k = await word(ago(2)); // newer jonmac.ai/neon click: the last click wins
  const at = ago(1);
  await sale('skool:m1:join', at, 'Fan@X.com');
  await sale('skool:m2:join', ago(0.5), 'other@x.com'); // someone else: no stored match (read-time 24 h fallback may still show it)
  const hit = await matchSale(db, 'skool:m1:join');
  assert.deepEqual([hit.piece_id, hit.click_id, hit.by], [P, -k, 'email']);
  assert.deepEqual(await row(db, 'skool:m1:join'), { matched_piece: P, matched_click: -k });
  assert.equal((await row(db, 'skool:m2:join')).matched_piece, null);
  const rec = (await recentSales(db, parseRange(new URLSearchParams()))).sales.find((s) => s.at === at);
  assert.deepEqual([rec?.piece?.id, rec?.match], [P, 'tracked click (same email)']);
  const v = await salesView(db);
  assert.equal(v.pieces.find((p) => p.id === P)?.sales.find((s) => s.at === at)?.method, 'email');
});

test('matchSale: by the sale visitor id and by IG handle too; a later /go/ click still beats an older word click', async () => {
  const { db, P, Q, sale, word, go } = await setup();
  const k = await word(ago(3));
  await sale('skool:m3:join', ago(1), null, '@Fan_IG');
  assert.deepEqual(await matchSale(db, 'skool:m3:join').then((h) => [h.piece_id, h.click_id, h.by]), [P, -k, 'ig']);
  await db.prepare('UPDATE tr_sales SET visitor_id = ? WHERE id = ?').bind(VID, 'skool:m3:join').run();
  assert.equal((await matchSale(db, 'skool:m3:join')).by, 'visitor');
  const c = await go(ago(2), Q);
  assert.deepEqual(await matchSale(db, 'skool:m3:join').then((h) => [h.piece_id, h.click_id]), [Q, c]);
});

test('matchSale: a word click on a link no piece owns, another visitor, or after the sale does not count', async () => {
  const { db, sale, word } = await setup();
  await db.prepare('DELETE FROM tr_slug_pieces').run();
  await word(ago(3));
  await word(ago(2), 'c'.repeat(32));
  await sale('skool:m4:join', ago(1), 'fan@x.com');
  assert.equal((await matchSale(db, 'skool:m4:join')).piece_id, null);
});

test('before migration 0059 (no skool_clicks.visitor_id) matchSale and recent sales keep the old behaviour', async () => {
  const { db, Q, sale, go } = await setup();
  await db.prepare('DROP INDEX skool_clicks_vid').run();
  await db.prepare('ALTER TABLE skool_clicks DROP COLUMN visitor_id').run();
  const c = await go(ago(2), Q);
  await sale('skool:m5:join', ago(1), 'fan@x.com');
  assert.deepEqual(await matchSale(db, 'skool:m5:join').then((h) => [h.piece_id, h.click_id]), [Q, c]);
  const rec = (await recentSales(db, parseRange(new URLSearchParams()))).sales.find((s) => s.piece?.id === Q);
  assert.equal(rec?.match, 'tracked click (same email)');
});

test('linkVisitor never credits an older unmatched sale from a word click (historical sales stay as they are)', async () => {
  const { db, sale, word } = await setup();
  await word(ago(3));
  await sale('skool:m6:join', ago(1), 'fan@x.com');
  const r = await linkVisitor(db, { visitor_id: VID, email: 'fan@x.com' });
  assert.equal(r.rematched, 0);
  assert.deepEqual(await row(db, 'skool:m6:join'), { matched_piece: null, matched_click: null });
});

test('igHandle: a bare instagram.com link is no handle', () => {
  assert.equal(igHandle('https://instagram.com'), null);
  assert.equal(igHandle('www.instagram.com/'), null);
  assert.equal(igHandle('https://instagram.com/Neon_Check/'), 'neon_check');
  assert.equal(igHandle('@Test_User.1'), 'test_user.1');
});

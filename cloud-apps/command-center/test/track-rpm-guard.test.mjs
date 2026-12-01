// Rev / 1K views guard (Jon, 12-01): "I Tried Claude Video Editing to Copy a Viral Video" showed 5 views and $7,800 per 1K.
// Its lifetime views before the first public read sit on the posted day; a 7d range starting after that but before the first
// read only sees the 5 tracked views. Planted: that exact case gives n/a (views marked partial), a normal case still computes.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sha256Hex } from '../src/bots.js';
import { addDays, dayStartUtc, rpmOf, ymdOf } from '../src/trackv2_api.js';
import { rpm, rankPieces, totalsRow, viewsCell } from '../public/d3/js/track.js';
import { sqliteD1 } from './sqlited1.mjs';

const BOT = `ccb_${'developer'.padEnd(43, 'x')}`;
const today = ymdOf(Date.now());
const isoAt = (ymd, h = 12) => new Date(dayStartUtc(ymd) + h * 3600e3).toISOString();
async function api(env, path, method = 'GET', body) {
  const h = new Headers({ 'User-Agent': 'node-test', Authorization: `Bearer ${BOT}` });
  if (body) h.set('Content-Type', 'application/json');
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2${path}`, { method, headers: h, body: body && JSON.stringify(body) }), env, { waitUntil() {} });
  return r.json();
}

test('rpm math: 5 views and $39 is n/a, 10,000 views and $39 is $3.90 (API and page)', () => {
  assert.equal(rpmOf(39, 5), null);
  assert.equal(rpm(39, 5), 'n/a');
  assert.equal(rpmOf(39, 10000), 3.9);
  assert.equal(rpm(39, 10000), '$3.90');
  assert.equal(rpmOf(39, 10000, true), null, 'partial views: n/a');
  assert.equal(rpm(39, 10000, true), 'n/a');
  assert.equal(rpm(39, null), 'n/a');
  assert.equal(viewsCell({ views: null }), 'n/a');
  assert.match(viewsCell({ views: 5, views_partial: true, views_since: '2026-11-29' }), /5\*.*|Partial/);
});

test('planted: Copy a Viral Video case (lifetime 45 on posted day, first read 2 days ago, 5 views in 7d, $39 sale)', async () => {
  const db = sqliteD1();
  await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'developer', 'x').run();
  const env = { DB: db, SESSION_SECRET: 'test-session-secret-32-bytes-ok!' };
  const posted = addDays(today, -14);
  const viral = (await api(env, '/pieces', 'POST', { platform: 'youtube', external_id: 'WOJU7SPvk3Y', title: 'I Tried Claude Video Editing to Copy a Viral Video', format: 'long', posted_at: isoAt(posted) })).piece;
  const big = (await api(env, '/pieces', 'POST', { platform: 'youtube', external_id: 'bigvid00001', title: 'Normal', format: 'long', posted_at: isoAt(addDays(today, -3)) })).piece;
  const none = (await api(env, '/pieces', 'POST', { platform: 'youtube', external_id: 'noviews0001', title: 'No view data', format: 'long', posted_at: isoAt(addDays(today, -3)) })).piece;
  const row = (pid, date, views, total) => db.prepare('INSERT INTO tr_daily (piece_id, date, views, views_total, updated_at) VALUES (?, ?, ?, ?, ?)').bind(pid, date, views, total, 'x').run();
  await row(viral.id, posted, 45, null); // lifetime before the first read, on the posted day
  await row(viral.id, addDays(today, -2), 0, 45); // first read
  await row(viral.id, addDays(today, -1), 1, 46);
  await row(viral.id, today, 4, 50);
  await row(big.id, addDays(today, -3), 10000, 10000); // first read on its posted day: complete
  const sale = (id, piece) => db.prepare('INSERT INTO tr_sales (id, source, kind, amount, currency, matched_piece, at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, 'skool', 'join', 39, 'USD', piece, isoAt(addDays(today, -1)), 'x').run();
  await sale('skool:v', viral.id);
  await sale('skool:b', big.id);
  await sale('skool:n', none.id);

  const r = await api(env, '/platforms/yt?range=7d');
  const by = Object.fromEntries(r.pieces.map((p) => [p.id, p]));
  assert.equal(by[viral.id].views, 5);
  assert.equal(by[viral.id].views_partial, true);
  assert.equal(by[viral.id].views_since, addDays(today, -2));
  assert.equal(by[viral.id].revenue, 39);
  assert.equal(by[viral.id].rpm, null, 'was 7800');
  assert.equal(by[big.id].rpm, 3.9);
  assert.equal(by[none.id].views, null, 'no view data: n/a, not 0');
  assert.equal(by[none.id].rpm, null);
  assert.equal(r.kpis.rpm, null, 'a partial piece makes the platform total partial');
  for (const dir of ['desc', 'asc']) {
    const s = await api(env, `/platforms/yt?range=7d&sort=rpm&dir=${dir}`);
    assert.equal(s.pieces[0].id, big.id, `server ${dir}: n/a last`);
    assert.deepEqual(rankPieces(r.pieces, 'rpm', dir).map((p) => p.id)[0], big.id, `page ${dir}: n/a last`);
  }
  // All time: the posted-day lifetime is inside the range, so 50 views are complete; still under 100, so no Rev / 1K.
  const all = Object.fromEntries((await api(env, '/platforms/yt?range=all')).pieces.map((p) => [p.id, p]));
  assert.equal(all[viral.id].views, 50);
  assert.equal(all[viral.id].views_partial, false);
  assert.equal(all[viral.id].rpm, null);
  // 30d range covers the posted day: complete 50 views.
  const m30 = (await api(env, '/platforms/yt?range=30d')).pieces.find((p) => p.id === viral.id);
  assert.equal(m30.views_partial, false);
  assert.equal(m30.views, 50);
});

test('planted: YouTube Analytics backfill (daily rows from the posted day, lifetime read only lately) is NOT partial and gets Rev / 1K', async () => {
  const db = sqliteD1();
  await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'developer', 'x').run();
  const env = { DB: db, SESSION_SECRET: 'test-session-secret-32-bytes-ok!' };
  const posted = addDays(today, -40);
  const yt = (await api(env, '/pieces', 'POST', { platform: 'youtube', external_id: 'backfill001', title: 'Backfilled', format: 'long', posted_at: isoAt(posted) })).piece;
  const gap = (await api(env, '/pieces', 'POST', { platform: 'youtube', external_id: 'WOJU7SPvk3Y', title: 'Copy a Viral Video', format: 'long', posted_at: isoAt(addDays(today, -14)) })).piece;
  const row = (pid, date, views, total) => db.prepare('INSERT INTO tr_daily (piece_id, date, views, views_total, updated_at) VALUES (?, ?, ?, ?, ?)').bind(pid, date, views, total, 'x').run();
  for (let i = -40; i <= 0; i++) await row(yt.id, addDays(today, i), 50, i >= -2 ? 2000 + i : null); // real daily views, first lifetime read 2 days ago (the old wrong "start")
  await row(gap.id, addDays(today, -14), 45, null);
  await row(gap.id, addDays(today, -2), 0, 45);
  await row(gap.id, addDays(today, -1), 1, 46);
  await row(gap.id, today, 4, 50);
  const sale = (id, piece) => db.prepare('INSERT INTO tr_sales (id, source, kind, amount, currency, matched_piece, at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(id, 'skool', 'join', 39, 'USD', piece, isoAt(addDays(today, -1)), 'x').run();
  await sale('skool:y', yt.id);
  await sale('skool:g', gap.id);
  const by = Object.fromEntries((await api(env, '/platforms/yt?range=7d')).pieces.map((p) => [p.id, p]));
  assert.equal(by[yt.id].views, 350);
  assert.equal(by[yt.id].views_partial, false, 'backfilled days are tracked days');
  assert.equal(by[yt.id].rpm, rpmOf(39, 350));
  assert.ok(by[yt.id].rpm > 0);
  assert.equal(by[gap.id].views, 5);
  assert.equal(by[gap.id].views_partial, true);
  assert.equal(by[gap.id].rpm, null, 'still n/a, not 7800');
  // Totals: partial marker on the totals row and tiles; views stay a number.
  const home = await api(env, '/home?range=7d');
  assert.equal(home.totals.views, 355);
  assert.equal(home.totals.views_partial, true);
  assert.match(totalsRow(home.totals), /355\*/);
  assert.match(totalsRow(home.totals, undefined, false), /title="Partial[^"]*">355<\/span>/); // Overview: no * (t_4e68c68a24c444f7), hover note kept
  assert.doesNotMatch(totalsRow({ views: 355 }), /\*/);
  assert.match(totalsRow({ views: 0 }), /Views<\/span><b>0<\/b>/);
});

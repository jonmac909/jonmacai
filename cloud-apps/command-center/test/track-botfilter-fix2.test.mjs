// Card t_9eb850bfd6ec4fbe, review of #462 (2026-12-09): planted tests for its fault and 2 risks.
// 1. scanner comes before burst, so a click Track drops as scanner is stored as scanner (never a burst the guard keeps).
// 2. posted_at set or moved after the click: the stored scanner flag follows it (upsertPiece, and the collector cron run).
// 3. Lead, buyer and Instagram in-app clicks are never a scanner, stored or read time.
// Every test also checks stored kept (team = 0 AND is_bot = 0) equals Track's read-time kept.
// New exports are read from the module object, so on the old code each test fails by assertion, not by an import error.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import worker from '../src/worker.js';
import { upsertPiece } from '../src/trackv2.js';
import * as TF from '../src/trackfilter.js';
import * as CRON from '../src/cron.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const iso = (ms) => new Date(ms).toISOString();
const CONSUMER = { city: 'Seattle', country: 'US', asn: 7922, asOrganization: 'Comcast Cable Communications, LLC' };
const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
  ig: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 410.0.0.32.88 (iPhone16,2; iOS 26_1; en_US; en; scale=3.00; 1179x2556; 812345678)',
  win: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
  ff: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:161.0) Gecko/20100101 Firefox/161.0',
};
let ipN = 0;
async function visit(db, path, { ua = UA.iphone, ip, headers = {} } = {}) {
  const req = new Request(`https://jonmac.ai${path}`, { redirect: 'manual', headers: { 'User-Agent': ua, 'CF-Connecting-IP': ip || `203.0.113.${++ipN % 250 + 1}`, ...headers } });
  Object.defineProperty(req, 'cf', { value: CONSUMER });
  const waits = [];
  const r = await worker.fetch(req, { DB: db }, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const all = async (db, table = 'skool_clicks') => (await db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()).results;
const flag = (r) => (r.is_bot ? r.bot_reason : 'kept');
// Track's read-time kept ids vs the stored kept ids (team = 0 AND is_bot = 0): must be the same.
async function sameKept(db, table = 'skool_clicks') {
  const F = await TF.clickFilter(db, table);
  const read = (await db.prepare(`SELECT id FROM ${table} WHERE ${F.clause} ORDER BY id`).bind(...F.params).all()).results.map((r) => r.id);
  const stored = (await db.prepare(`SELECT id FROM ${table} WHERE ${TF.KEPT_SQL} ORDER BY id`).all()).results.map((r) => r.id);
  assert.deepEqual(stored, read, 'stored kept = Track kept');
  return read;
}
async function wordPiece(db, slug, postedAt) {
  const piece = await upsertPiece(db, { platform: 'instagram', external_id: `p-${slug}`, title: slug, posted_at: postedAt });
  await db.prepare('INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES (?, ?, ?)').bind(slug, piece.id, iso(Date.now())).run();
  return piece;
}

test('planted fault 1: a burst inside the 0-10 s publish window is stored as scanner, not burst', () => {
  const t0 = Date.parse('2026-12-09T18:00:00Z');
  const rows = [1, 2, 3].map((i) => ({ id: i, link: 'neonig', platform: 'ig', at: iso(t0 + i * 1000), ip: `203.0.113.${i}`, ua: UA.iphone, referrer: null }));
  const got = TF.flagNeighbours(rows, new Map([['neonig', iso(t0)]]));
  assert.deepEqual([...got.values()], ['scanner', 'scanner', 'scanner']);
  assert.ok(TF.BOT_REASONS.indexOf('scanner') < TF.BOT_REASONS.indexOf('burst'), 'BOT_REASONS: scanner before burst');
});

test('planted fault 1 (backfill): stored reasons match Track; a lead in the burst stays kept, the rest are scanner; a stale scanner flag is cleared', () => {
  const t0 = Date.parse('2026-12-09T18:00:00Z');
  const dir = mkdtempSync(join(tmpdir(), 'bf-fix2-'));
  const sc = [1, 2, 3].map((i) => ({ id: i, slug: 'zzfix', at: iso(t0 + i * 1000), referrer: null, country: 'US', ip: `203.0.113.${i}`, ua: UA.iphone, team: null, visitor_id: null, asn: 7922, as_org: 'Comcast', is_bot: 0, bot_reason: null }));
  sc.push({ id: 4, slug: 'zzfix', at: iso(t0 + 30000), referrer: null, country: 'US', ip: '203.0.113.9', ua: UA.ig, team: null, visitor_id: null, asn: 7922, as_org: 'Comcast', is_bot: 1, bot_reason: 'scanner' });
  // A buyer's click stored as publish at insert (the sale came later): cleared, never flag buyers.
  sc.push({ id: 5, slug: 'zzfix', at: iso(t0 + 90000), referrer: null, country: 'US', ip: '203.0.113.10', ua: UA.ff, team: null, visitor_id: 'vbuyer', asn: 7922, as_org: 'Comcast', is_bot: 1, bot_reason: 'publish' });
  const data = { sc, tc: [], pieces: [{ id: 1, platform: 'ig', posted_at: iso(t0) }], slugpieces: [{ slug: 'zzfix', piece_id: 1 }],
    leads: [{ slug: 'zzfix', at: iso(t0 + 60000), ip: '203.0.113.1', ua: 'lead-only browser' }], words: [], links: [], sales: [{ matched_click: null, visitor_id: 'vbuyer' }] };
  for (const [k, v] of Object.entries(data)) writeFileSync(join(dir, `${k}.json`), JSON.stringify(v));
  const r = spawnSync(process.execPath, ['scripts/botfilter-backfill.mjs', '--data', dir, '--out', join(dir, 'out')], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  const csv = existsSync(join(dir, 'out', 'changes.csv')) ? readFileSync(join(dir, 'out', 'changes.csv'), 'utf8').trim().split('\n').slice(1) : [];
  const byId = Object.fromEntries(csv.map((l) => { const c = l.split(',').map((x) => x.replace(/^"|"$/g, '')); return [c[1], c.at(-1)]; }));
  assert.deepEqual(byId, { 2: 'scanner', 3: 'scanner', 4: 'rescan:scanner:clear', 5: 'rescan:publish:clear' }); // id 1 is the lead: kept, as Track keeps it
  const upd = readFileSync(join(dir, 'out', 'updates.sql'), 'utf8');
  assert.match(upd, /SET is_bot = 0, bot_reason = NULL WHERE bot_reason = 'scanner' AND id IN \(4\)/);
  assert.match(upd, /SET is_bot = 0, bot_reason = NULL WHERE bot_reason = 'publish' AND id IN \(5\)/);
});

test('planted risk 2: posted_at filled in after the click flags it scanner; moved away, the flag is cleared', async () => {
  const db = sqliteD1();
  const piece = await wordPiece(db, 'neonig', null);
  await visit(db, '/neonig', { ua: UA.win });
  await visit(db, '/neonig', { ua: UA.iphone, headers: { Referer: 'https://www.youtube.com/' } });
  assert.deepEqual((await all(db)).map(flag), ['kept', 'kept']);
  const at = Date.parse((await all(db))[0].at);
  await upsertPiece(db, { platform: 'instagram', external_id: piece.external_id, posted_at: iso(at - 3000) });
  assert.deepEqual((await all(db)).map(flag), ['scanner', 'kept']);
  await sameKept(db);
  await upsertPiece(db, { platform: 'instagram', external_id: piece.external_id, posted_at: iso(at - 3600 * 1000) });
  assert.deepEqual((await all(db)).map(flag), ['kept', 'kept']);
  await sameKept(db);
});

test('planted risk 2: posted_at written by a collector run is synced at the end of that run (existing cron, no new schedule)', async () => {
  const db = sqliteD1();
  const piece = await wordPiece(db, 'neonig', null);
  await visit(db, '/neonig', { ua: UA.win });
  const at = Date.parse((await all(db))[0].at);
  await CRON.startTrackCollectors({ DB: db }, null, async (env) => {
    await env.DB.prepare('UPDATE tr_pieces SET posted_at = ? WHERE id = ?').bind(iso(at - 2000), piece.id).run();
  });
  assert.deepEqual((await all(db)).map(flag), ['scanner']);
  await sameKept(db);
});

test('planted risk 3: lead, buyer and Instagram in-app clicks 0-10 s after publish are never scanner, stored or read time', async () => {
  const db = sqliteD1();
  await wordPiece(db, 'neonig', iso(Date.now() - 2000));
  await visit(db, '/neonig', { ua: UA.ig }); // Instagram in-app
  await visit(db, '/neonig', { ua: UA.win, ip: '203.0.113.200' }); // becomes a lead
  await visit(db, '/neonig', { ua: UA.iphone, ip: '203.0.113.201' }); // becomes a buyer
  await visit(db, '/neonig', { ua: UA.ff, ip: '203.0.113.202' }); // a scanner (a lead matches by ip or by the same ua, so not UA.win)
  const rows = await all(db);
  assert.deepEqual(rows.map(flag), ['kept', 'scanner', 'scanner', 'scanner']);
  // The lead and the sale arrive after the clicks: the next sync (collector run, or a posted_at write) clears their scanner
  // flag; Track reads the stored flag, so both counts move together.
  await db.prepare('INSERT INTO skool_leads (slug, email, at, email_check, last_at, ip, ua) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind('neonig', 'reader@gmail.com', iso(Date.now()), 'ok', iso(Date.now()), '203.0.113.200', UA.win).run();
  await db.prepare('INSERT INTO tr_sales (id, source, kind, amount, currency, email, visitor_id, matched_piece, matched_click, at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind('s-fix2', 'skool', 'join', 79, 'USD', 'buyer@gmail.com', null, null, -rows[2].id, iso(Date.now()), iso(Date.now())).run();
  assert.deepEqual(await sameKept(db), [rows[0].id]);
  const sync = await TF.syncScannerFlags(db);
  assert.deepEqual(sync.skool_clicks, { flagged: 0, relabelled: 0, cleared: 2 });
  assert.deepEqual((await all(db)).map(flag), ['kept', 'kept', 'kept', 'scanner']);
  assert.deepEqual(await sameKept(db), [rows[0].id, rows[1].id, rows[2].id]);
  // A new click from the lead's ip within the window is kept at insert (postInsertCheck reads the lead).
  await visit(db, '/neonig', { ua: UA.win, ip: '203.0.113.200' });
  assert.equal(flag((await all(db)).at(-1)), 'kept');
  await sameKept(db);
});

const T0 = Date.parse('2026-12-09T18:00:00.000Z');
async function click(db, slug, atMs, { ip = '203.0.113.50', ua = UA.win, reason = null } = {}) {
  await db.prepare('INSERT INTO skool_clicks (slug, at, ip, ua, referrer, country, is_bot, bot_reason) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)')
    .bind(slug, iso(atMs), ip, ua, 'US', reason ? 1 : 0, reason).run();
}

test('review: a stored scanner that is also a sweep is relabelled sweep (not cleared) when posted_at moves', async () => {
  const db = sqliteD1();
  await click(db, 'aa', T0 + 1000);
  await click(db, 'bb', T0 + 2000, { reason: 'sweep' });
  await click(db, 'cc', T0 + 3000, { reason: 'sweep' });
  await wordPiece(db, 'aa', iso(T0));
  await TF.syncScannerFlags(db); // the word was linked after its piece was written: the next cron run
  assert.deepEqual((await all(db)).map(flag), ['scanner', 'sweep', 'sweep']);
  await upsertPiece(db, { platform: 'instagram', external_id: 'p-aa', posted_at: iso(T0 - 3600e3) });
  assert.deepEqual((await all(db)).map(flag), ['sweep', 'sweep', 'sweep']);
  await sameKept(db);
});

test('review: a stale scanner whose read-time sweep needs team rows stays flagged (sweep), so stored kept = Track kept', async () => {
  const db = sqliteD1();
  await click(db, 'aa', T0 + 1000);
  for (const [slug, at] of [['bb', T0 + 2000], ['cc', T0 + 3000]]) {
    await db.prepare('INSERT INTO skool_clicks (slug, at, ip, ua, country, team, is_bot) VALUES (?, ?, ?, ?, ?, 1, 0)').bind(slug, iso(at), '203.0.113.50', UA.win, 'US').run();
  }
  await wordPiece(db, 'aa', iso(T0));
  await TF.syncScannerFlags(db);
  assert.equal(flag((await all(db))[0]), 'scanner');
  await upsertPiece(db, { platform: 'instagram', external_id: 'p-aa', posted_at: iso(T0 - 3600e3) });
  assert.equal(flag((await all(db))[0]), 'sweep');
  await sameKept(db);
});

test('review: the cron run re-syncs a buyer click older than 3 days and a click on a slug with a recent lead', async () => {
  const db = sqliteD1();
  const old = Date.now() - 20 * 864e5;
  await click(db, 'neonig', old, { ip: '203.0.113.90', reason: 'scanner' });
  await click(db, 'neonig', old + 1000, { ip: '203.0.113.91', ua: UA.ff, reason: 'scanner' });
  await db.prepare('INSERT INTO tr_pieces (platform, external_id, posted_at, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)').bind('ig', 'p-old', iso(old - 2000), '{}', iso(old), iso(old)).run();
  const pid = (await db.prepare("SELECT id FROM tr_pieces WHERE external_id = 'p-old'").first()).id;
  await db.prepare('INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES (?, ?, ?)').bind('neonig', pid, iso(old)).run();
  const [a, b] = await all(db);
  await db.prepare('INSERT INTO tr_sales (id, source, kind, amount, currency, email, visitor_id, matched_piece, matched_click, at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind('s-old', 'skool', 'join', 79, 'USD', 'buyer@gmail.com', null, null, -a.id, iso(Date.now()), iso(Date.now())).run();
  await db.prepare('INSERT INTO skool_leads (slug, email, at, email_check, last_at, ip, ua) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind('neonig', 'reader@gmail.com', iso(Date.now()), 'ok', iso(Date.now()), '203.0.113.91', 'other').run();
  await CRON.startTrackCollectors({ DB: db }, null, async () => {});
  assert.deepEqual((await all(db)).map(flag), ['kept', 'kept']);
  assert.ok(b.id);
  await sameKept(db);
});

test('review: a lead that arrives after its click clears a stored publish or burst flag (never flag leads)', async () => {
  const db = sqliteD1();
  await click(db, 'neonig', T0 + 60000, { ip: '203.0.113.77', reason: 'publish' });
  await click(db, 'neonig', T0 + 61000, { ip: '203.0.113.78', ua: UA.ff, reason: 'burst' });
  await db.prepare('INSERT INTO skool_leads (slug, email, at, email_check, last_at, ip, ua) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind('neonig', 'reader@gmail.com', iso(T0 + 300000), 'ok', iso(T0 + 300000), '203.0.113.77', 'other browser').run();
  const sync = await TF.syncScannerFlags(db);
  assert.deepEqual(sync.skool_clicks, { flagged: 0, relabelled: 0, cleared: 1 });
  assert.deepEqual((await all(db)).map(flag), ['kept', 'burst']);
  await sameKept(db);
});

test('review: the cron scope follows pieces updated since (ingestPublic / collectors) and the exact +10.000 s edge agrees with flagNeighbours', async () => {
  const db = sqliteD1();
  const piece = await wordPiece(db, 'neonig', null);
  await click(db, 'neonig', T0 + 10000);
  await click(db, 'neonig', T0 + 10001, { ip: '203.0.113.51' });
  const rows = (await all(db)).map((r) => ({ ...r, link: r.slug, platform: 'ig' }));
  const js = TF.flagNeighbours(rows, new Map([['neonig', iso(T0)]]));
  await db.prepare('UPDATE tr_pieces SET posted_at = ?, updated_at = ? WHERE id = ?').bind(iso(T0), iso(T0 + 9e6), piece.id).run();
  assert.deepEqual((await TF.syncScannerFlags(db, { piecesSince: iso(T0 + 9e6 + 1) })).skool_clicks.flagged, 0); // not updated since
  assert.deepEqual((await TF.syncScannerFlags(db, { piecesSince: iso(T0 + 9e6) })).skool_clicks.flagged, 1);
  assert.deepEqual((await all(db)).map(flag), ['scanner', 'kept']);
  assert.equal(js.get(rows[0].id), 'scanner');
  await sameKept(db);
});
test('review 3: a burst fleet stored as scanner is relabelled burst (not cleared) when posted_at moves 30 s earlier', async () => {
  const db = sqliteD1();
  for (let i = 1; i <= 3; i++) await click(db, 'xx', T0 + i * 1000, { ip: `203.0.113.${60 + i}` });
  await wordPiece(db, 'xx', iso(T0));
  await TF.syncScannerFlags(db);
  assert.deepEqual((await all(db)).map(flag), ['scanner', 'scanner', 'scanner']);
  await upsertPiece(db, { platform: 'instagram', external_id: 'p-xx', posted_at: iso(T0 - 30000) });
  assert.deepEqual((await all(db)).map(flag), ['burst', 'burst', 'burst']);
  await sameKept(db);
});

test('review 3 (backfill): a stale scanner that Track still drops as sweep (team rows in its bucket) is relabelled sweep, not cleared', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bf-fix2s-'));
  const row = (id, slug, s, extra) => ({ id, slug, at: iso(T0 + s * 1000), referrer: null, country: 'US', ip: '203.0.113.50', ua: UA.win, team: null, visitor_id: null, asn: 7922, as_org: 'Comcast', is_bot: 0, bot_reason: null, ...extra });
  const sc = [row(1, 'aa', 1, { is_bot: 1, bot_reason: 'scanner' }), row(2, 'bb', 2, { team: 1 }), row(3, 'cc', 3, { team: 1 })];
  const data = { sc, tc: [], pieces: [{ id: 1, platform: 'ig', posted_at: iso(T0 - 3600e3) }], slugpieces: [{ slug: 'aa', piece_id: 1 }], leads: [], words: [], links: [], sales: [] };
  for (const [k, v] of Object.entries(data)) writeFileSync(join(dir, `${k}.json`), JSON.stringify(v));
  const r = spawnSync(process.execPath, ['scripts/botfilter-backfill.mjs', '--data', dir, '--out', join(dir, 'out')], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  assert.equal(r.status, 0, r.stderr);
  const upd = readFileSync(join(dir, 'out', 'updates.sql'), 'utf8');
  assert.match(upd, /SET bot_reason = 'sweep' WHERE bot_reason = 'scanner' AND id IN \(1\)/);
  assert.doesNotMatch(upd, /is_bot = 0/);
});
test('review 4: stale team-IP rows (team NULL) leave the re-check queue as team = 1, so a human behind them is cleared', async () => {
  const db = sqliteD1();
  for (let i = 0; i < 10; i++) await click(db, 'tt', T0 + 1000 + i * 100, { ip: '216.232.165.114', ua: `${UA.win} t${i}`, reason: 'scanner' });
  await click(db, 'tt', T0 + 8000, { ip: '203.0.113.99', reason: 'scanner' });
  await wordPiece(db, 'tt', iso(T0 - 3600e3)); // posted_at moved an hour earlier: all 11 stale
  await TF.syncScannerFlags(db); // 10 re-checks a run: the team rows first
  await TF.syncScannerFlags(db); // the next run reaches the human (before: team rows stayed first forever)
  const rows = await all(db);
  assert.deepEqual(rows.slice(0, 10).map((r) => [r.team, flag(r)]), Array(10).fill([1, 'kept']));
  assert.equal(flag(rows[10]), 'kept');
  await sameKept(db);
});
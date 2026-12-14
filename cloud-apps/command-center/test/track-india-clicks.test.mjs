// Card t_ab60728cc0fb48d7 (Jon 2026-12-14): "Filter out India clicks from tracking reporting". clickFilter's new first
// reason `country` leaves India clicks (country IN, any case/whitespace) out of every click count (trackerData, linkStats,
// linkClicksByHour, Track v2 piece metrics, the click audit, the macframes.io card). Rows stay in D1; saleClause keeps
// them so an India buyer's sale is still credited. Old code counts India clicks everywhere: the count tests fail.
// SQLite stand-in for D1, never live.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trackerData, linkStats, linkClicksByHour, lastClicks } from '../src/skool.js';
import * as TF from '../src/trackfilter.js';
import { sqliteD1 } from './sqlited1.mjs';
import { readFileSync } from 'node:fs';

const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const ago = (s) => new Date(Date.now() - s * 1000).toISOString();

async function setup() {
  const db = sqliteD1();
  await db.prepare('INSERT INTO skool_words (word, title, youtube_url, created_at) VALUES (?, ?, NULL, ?)').bind('gemini', 'Video gemini', '2026-11-30T00:00:00Z').run();
  const ins = (id, country, sec, ip) => db.prepare('INSERT INTO skool_clicks (id, slug, at, referrer, country, ip, ua, visitor_id) VALUES (?, ?, ?, NULL, ?, ?, ?, ?)')
    .bind(id, 'gemini', ago(sec), country, ip, PHONE, `v${id}`).run();
  // kept: US, CA, no country. India: 'IN', 'in', ' IN ' (all humans) -- 60 s apart, different visitors: no sweep.
  const rows = [[1, 'US'], [2, 'CA'], [3, null], [4, 'IN'], [5, 'in'], [6, ' IN ']];
  for (const [id, c] of rows) await ins(id, c, 600 - id * 60, `203.0.113.${id}`);
  const trIns = (id, country, sec) => db.prepare('INSERT INTO tr_clicks (id, piece_id, platform, at, country, ip, ua, visitor_id) VALUES (?, 1, ?, ?, ?, ?, ?, ?)')
    .bind(id, 'ig', ago(sec), country, `198.51.100.${id}`, PHONE, `t${id}`).run();
  await trIns(1, 'US', 300);
  await trIns(2, 'IN', 240);
  return db;
}

test('planted: India is a click-filter reason, matched trimmed and case-insensitive; saleClause leaves it out', async () => {
  assert.equal(TF.REASONS[0], 'country', 'India is checked first: never a bot or team count');
  const db = sqliteD1();
  const F = await TF.clickFilter(db);
  assert.ok(F.saleClause && !F.saleClause.includes('country'), 'saleClause has no country rule');
  for (const [c, want] of [['IN', 1], ['in', 1], [' IN ', 1], ['US', 0], ['CA', 0], [null, 0], ['', 0], ['ID', 0]]) {
    const r = await db.prepare(`SELECT CASE WHEN ${F.country} THEN 1 ELSE 0 END AS x FROM (SELECT ? AS country)`).bind(c).first();
    assert.equal(r.x, want, String(c));
  }
});

test('planted: India clicks are not counted on /track, Track links, hourly trend or the click audit; US/CA/null stay', async () => {
  const db = await setup();
  const tracked = (await trackerData(db)).rows.find((r) => r.slug === 'gemini');
  assert.equal(tracked.clicks.all, 3, 'old code: 6');
  const ls = (await linkStats(db)).find((l) => l.slug === 'gemini');
  assert.equal(ls.clicks, 3, 'old code: 6');
  assert.equal(ls.unique_clicks, 3, 'old code: 6');
  const hours = await linkClicksByHour(db);
  const hourTotal = [...(hours instanceof Map ? hours.values() : Object.values(hours || {}))]
    .flatMap((v) => (v instanceof Map ? [...v.values()] : typeof v === 'object' ? Object.values(v) : [v]))
    .reduce((t, n) => t + (Number(n) || 0), 0);
  assert.equal(hourTotal, 3, 'hourly trend: old code 6');
  const a = await TF.clickAudit(db, 'skool_clicks');
  assert.deepEqual([a.total, a.removed.country, a.removed_total, a.kept, a.unique_kept], [6, 3, 3, 3, 3]);
  const t = await TF.clickAudit(db, 'tr_clicks');
  assert.deepEqual([t.total, t.removed.country, t.kept, t.unique_kept], [2, 1, 1, 1]);
});

test('planted: a click from India still claims its buyer\'s sale (attribution unchanged)', async () => {
  const db = sqliteD1();
  await db.prepare('INSERT INTO skool_words (word, title, youtube_url, created_at) VALUES (?, ?, NULL, ?)').bind('gemini', 'Video gemini', '2026-11-30T00:00:00Z').run();
  await db.prepare('INSERT INTO skool_clicks (id, slug, at, country, ip, ua) VALUES (1, ?, ?, ?, ?, ?)').bind('gemini', ago(120), 'IN', '203.0.113.50', PHONE).run();
  const [hit] = await lastClicks(db, [new Date().toISOString()]);
  assert.equal(hit?.slug, 'gemini');
});

test('planted: the click audit line names India only when some were left out', async () => {
  const { auditLine } = await import('../public/d3/js/track.js');
  const removed = Object.fromEntries(TF.REASONS.map((k) => [k, 0]));
  assert.ok(!auditLine({ total: 1, removed, removed_total: 0, kept: 1 }).includes('India'));
  assert.ok(auditLine({ total: 4, removed: { ...removed, country: 3 }, removed_total: 3, kept: 1 }).includes('3 India'));
});

// Every query that matches a sale or a lead to a click keeps India clicks (saleClause); a revert to the counting filter
// (F.clause) would quietly take an India buyer's credited click away. Each line below is one sale/lead matching read.
test('planted: every sale and lead matching read uses saleClause, never the counting clause', () => {
  const src = (f) => readFileSync(new URL(`../src/${f}`, import.meta.url), 'utf8').split(/\r?\n/);
  const sites = [
    ['skool.js', 'FROM skool_clicks WHERE at >= ? AND at <= ? AND'], // clickWindow: /track 24 h estimate, lastClicks
    ['skool.js', 'SELECT slug FROM skool_clicks WHERE ip = ?'], // trackerData lead-IP lookup
    ['trackv2_api.js', 'SELECT k.slug FROM skool_clicks k WHERE k.ip = ?'], // applyLeadMatches /free lead -> click
    ['trackv2_api.js', 'WHERE k.visitor_id IS NOT NULL AND k.at >= ?'], // wordClicks (attributeSale)
    ['trackv2_api.js', 'SELECT k.id, k.slug, k.at FROM skool_clicks k WHERE k.ip = ?'], // leadClicks
    ['trackv2_api.js', 'WHERE c.at >= ? AND c.at <= ? AND (c.visitor_id = ?'], // matchSale
    ['trackv2_collect.js', 'SELECT id, at, piece_id, visitor_id FROM tr_clicks WHERE visitor_id = ?'], // recordSale
  ];
  for (const [f, needle] of sites) {
    const hits = src(f).filter((l) => l.includes(needle));
    assert.equal(hits.length, 1, `${f}: ${needle}`);
    assert.ok(hits[0].includes('${F.saleClause}') && !hits[0].includes('${F.clause}'), `${f}: ${needle} must use saleClause`);
  }
});

// /track: a Skool sale with no amount (NULL or 0) shows the plan price as an estimate, kept apart from real payments.
// Read-time only: the stored rows are never changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as skool from '../src/skool.js';
const { trackerData, trackerPage } = skool;
const PLAN = skool.SKOOL_PLAN_USD?.standard ?? 9; // the Standard plan, $9/mo
import { sqliteD1 } from './sqlited1.mjs';

const iso = (ms) => new Date(ms).toISOString();

async function seed() {
  const db = sqliteD1();
  const t = Date.parse('2026-10-01T18:30:00.000Z');
  const zap = (id, email, name, at, amount) => db.prepare('INSERT INTO skool_sales (id, email, name, at, created_at, amount) VALUES (?, ?, ?, ?, ?, ?)').bind(id, email, name, iso(at), iso(at), amount).run();
  await zap('z1', 'paid@x.com', 'Paid Real', t, 9);
  await zap('z2', 'blank@x.com', 'Blank Zap', t - 60e3, null);
  await zap('z3', 'zero@x.com', 'Zero Zap', t - 120e3, 0);
  // A members-page join with a blank amount (tr_sales, as the 2026-10-01 row): a free join, never a sale (test/track-sales-source.test.mjs).
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, email, at, created_at) VALUES (?, 'skool', 'join', NULL, ?, ?, ?)")
    .bind('skool:m1:join:1', 'roster@x.com', iso(t - 180e3), iso(t)).run();
  return db;
}

test('blank-amount sales get the plan price as an estimate; real amounts stay as they are', async () => {
  const db = await seed();
  const d = await trackerData(db);
  const real = d.sales.find((s) => s.name === 'Paid Real');
  assert.equal(real.amount, 9);
  assert.ok(!real.estimated, 'a real amount is not flagged');
  assert.equal(real.amount_est, undefined);
  for (const name of ['Blank Zap', 'Zero Zap']) {
    const s = d.sales.find((x) => x.name === name);
    assert.ok(s, `${name} is listed`);
    assert.equal(s.estimated, true);
    assert.equal(s.amount_est, PLAN);
    assert.equal(s.amount, null, 'no real amount is made up');
  }
  assert.equal(d.sales.length, 3, 'the blank members-page join stays out (free join)');
  assert.equal(d.sales.filter((s) => s.estimated).length, 2);
  assert.equal(d.revenue, 9, 'real revenue counts only real payments');
  assert.equal(d.revenue_est, 2 * PLAN);
  // Nothing written: the blank rows are still blank.
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM skool_sales WHERE amount IS NULL OR amount = 0').first()).n, 2);
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM tr_sales WHERE amount IS NULL').first()).n, 1);
});

test('/track marks estimated rows, splits revenue and shows Vancouver time', async () => {
  const d = await trackerData(await seed());
  const html = trackerPage(d, 'https://jonmac.ai');
  assert.match(html, /Revenue \$9\.00 <span class="est">\+ \$18\.00 est\.<\/span>/);
  assert.match(html, /<span class="est">~\$9 est\.<\/span>/);
  assert.match(html, /2026-10-01 11:30 PDT/, 'paid-at in America/Vancouver');
  assert.doesNotMatch(html, /\d UTC<\/td>/);
});

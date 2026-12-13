// Track v2 #track/links and #track/leads: the Skool link tracker (jonmac.ai/track) read live from its own API, so the new
// page's totals equal the old tracker's for the same data; plus the #track-old styles (QC fail 2026-11-29: unstyled page).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { trackerData, platformOf } from '../src/skool.js';
import { signSession, COOKIE } from '../src/auth.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';
import { renderTrack, trackRoute, trackPaths, trackLoad, trackClick, tkState, skoolTotals, linksForPiece, SKOOL, emDashes } from '../public/d3/js/track.js';

const SECRET = 'test-session-secret-32-bytes-ok!';
const env = () => ({ DB: sqliteD1(), SESSION_SECRET: SECRET, SKOOL_ZAP_TOKEN: 'zap' });
async function go(e, path, { jon = true } = {}) {
  const h = new Headers();
  if (jon) h.set('Cookie', `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`);
  return worker.fetch(new Request(`https://jonmac.ai${path}`, { headers: h, redirect: 'manual' }), e, { waitUntil: () => {} });
}
const iso = (ms) => new Date(ms).toISOString();
const COUNT_TABLES = ['skool_links', 'skool_clicks', 'skool_leads', 'skool_sales', 'skool_settings'];
const counts = async (e) => Promise.all(COUNT_TABLES.map(async (t) => (await e.DB.prepare(`SELECT COUNT(*) AS n FROM ${t}`).first()).n));

// Two video links, clicks on them and on the ig bio link and the neon word link, leads, an exact sale, an estimated sale
// and a sale tied to nothing.
async function seed(e) {
  const now = Date.now(), old = now - 20 * 864e5;
  const run = (sql, ...b) => e.DB.prepare(sql).bind(...b).run();
  await run('INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES (?, ?, ?, ?, 1)', 'vid-one', 'Video One', 'https://www.youtube.com/watch?v=AAAAAAAAAAA', iso(old));
  await run('INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES (?, ?, ?, ?, 0)', 'vid-two', 'Video Two', null, iso(old));
  const click = (slug, at) => run('INSERT INTO skool_clicks (slug, at) VALUES (?, ?)', slug, iso(at));
  for (let i = 0; i < 5; i++) await click('vid-one', now - i * 3600e3);
  for (let i = 0; i < 3; i++) await click('vid-two', old + i * 1000);
  for (let i = 0; i < 4; i++) await click('ig', now - 10 * 864e5 - i * 1000);
  await click('neon', now - 2 * 3600e3);
  const lead = (slug, email, at) => run('INSERT INTO skool_leads (slug, email, at, last_at, email_check) VALUES (?, ?, ?, ?, ?)', slug, email, iso(at), iso(at), 'valid');
  await lead('vid-one', 'ann@gmail.com', now - 5 * 3600e3);
  await lead('ig', 'bob@gmail.com', now - 10 * 864e5);
  const sale = (id, email, name, at) => run('INSERT INTO skool_sales (id, email, name, at, created_at) VALUES (?, ?, ?, ?, ?)', id, email, name, iso(at), iso(at));
  await sale('s1', 'ann@gmail.com', 'Ann', now - 3600e3); // exact: email captured on vid-one
  await sale('s2', 'cat@gmail.com', 'Cat', now - 1800e3); // est.: last click in the 24 h before it
  await sale('s3', 'dan@gmail.com', 'Dan', now - 15 * 864e5); // no click in the 24 h before: not tied
}

test('/track/api/data: the new page totals equal the old tracker for the same data, and reading writes nothing', async () => {
  const e = env(); await seed(e);
  const before = await counts(e);
  const old = await trackerData(e.DB);
  const r = await go(e, SKOOL.data);
  assert.equal(r.status, 200);
  const api = await r.json();
  assert.deepEqual(await counts(e), before, 'read-only: no row added, changed or removed');
  const sum = (f) => old.rows.reduce((s, x) => s + f(x), 0);
  const want = { links: old.rows.length, d7: sum((x) => x.clicks.d7), d30: sum((x) => x.clicks.d30), clicks: sum((x) => x.clicks.all), leads: sum((x) => x.emails),
    exact: sum((x) => x.sales), est: sum((x) => x.estimated), unattributed: old.unattributed, sales: old.sales.length, revenue: old.revenue };
  assert.deepEqual(skoolTotals(api), want);
  assert.deepEqual([want.clicks, want.leads, want.sales, want.exact, want.est, want.unattributed], [13, 2, 3, 1, 1, 1], 'the seed reads as planted');
  // Row by row, the same numbers /track draws, each under its /track group.
  for (const row of old.rows) {
    const mine = api.rows.find((x) => x.slug === row.slug);
    assert.deepEqual([mine.clicks, mine.emails, mine.sales, mine.estimated], [row.clicks, row.emails, row.sales, row.estimated], row.slug);
    assert.equal(mine.group, platformOf(row), row.slug);
  }
  assert.equal(api.rows.find((x) => x.slug === 'ig').group, 'instagram');
  assert.equal(api.rows.find((x) => x.slug === 'vid-one').group, 'youtube');
  assert.equal(typeof api.seq.on, 'boolean');
  // The rendered page shows those totals.
  const html = renderTrack({ main: api }, trackRoute('#track/links'), {});
  for (const [label, v] of [['Clicks all', 13], ['Leads', 2], ['Sales', 3], ['Exact', 1], ['Est.', 1], ['Not tied to a video', 1]]) {
    assert.match(html, new RegExp(`<span class="mut">${label.replace('.', '\\.')}</span><b>${v}</b>`), label);
  }
  assert.match(html, /YouTube \(\d+\)[\s\S]*Instagram \(\d+\)/);
  assert.match(html, /data-tkcap="vid-two" data-on="0"/, 'the email-step toggle for a real link');
  assert.match(html, /Email sequence[\s\S]*Sales not tied to any video[\s\S]*Latest sales[\s\S]*Ann[\s\S]*Exact: email match/);
  assert.match(html, /href="\/track">the Skool tracker/, 'add a link and reset stay on /track');
  assert.equal(emDashes(html), 0);
  // Signed out reads nothing.
  assert.equal((await go(e, SKOOL.data, { jon: false })).status, 401);
});

test('/track/api/leads lists the same leads /track/leads shows', async () => {
  const e = env(); await seed(e);
  const r = await go(e, SKOOL.leads);
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.deepEqual(d.rows.map((x) => x.email).sort(), ['ann@gmail.com', 'bob@gmail.com']);
  assert.equal(d.rows.find((x) => x.email === 'ann@gmail.com').bought, true);
  const html = renderTrack({ main: d }, trackRoute('#track/leads'), {});
  assert.match(html, /Leads \(2\)[\s\S]*ann@gmail\.com/);
  assert.match(html, /href="\/track\/leads\.csv">CSV/);
});

test('Track reads the tracker on home, links, leads and piece; a piece shows its own short links', async () => {
  const tk = tkState({});
  assert.deepEqual(trackRoute('#track/links'), { view: 'links' });
  assert.deepEqual(trackRoute('#track/leads'), { view: 'leads' });
  assert.deepEqual(trackPaths({ view: 'links' }, tk), { main: '/track/api/data' });
  assert.deepEqual(trackPaths({ view: 'leads' }, tk), { main: '/track/api/leads' });
  const seen = [];
  await trackLoad({ view: 'links' }, tk, async (p) => { seen.push(p); return { body: { rows: [] } }; });
  assert.deepEqual(seen, ['/track/api/data', '/dashboard/api/track2/filters'], 'absolute, not under /dashboard/api (+ the Track filter lists)');
  const rows = [{ slug: 'a', title: 'Neon Agents!', youtube_url: null, clicks: {} }, { slug: 'b', title: 'Other', youtube_url: 'https://youtu.be/BBBBBBBBBBB', clicks: {} }, { slug: 'c', title: 'Nope', clicks: {} }];
  assert.deepEqual(linksForPiece({ title: 'neon agents', url: 'https://www.youtube.com/watch?v=BBBBBBBBBBB' }, rows).map((x) => x.slug), ['a', 'b']);
  const piece = renderTrack({ main: { piece: { id: 1, title: 'Neon agents', platform: 'yt' } }, skool: { rows: [{ ...rows[0], clicks: { d7: 1, d30: 4, all: 9 }, emails: 2, sales: 1, estimated: 0, capture: true }] } }, trackRoute('#track/piece/1'), {});
  assert.match(piece, /Skool short links \(1\)[\s\S]*jonmac\.ai\/a[\s\S]*<td class="r">9<\/td>/);
  const home = renderTrack({ main: {}, skool: { rows: rows.map((x) => ({ ...x, clicks: { all: 2 } })), sales: [], unattributed: 0 } }, trackRoute('#track'), {});
  assert.match(home, /Skool short links[\s\S]*Clicks all<\/span><b>6<\/b>/);
  assert.match(renderTrack({ main: {}, skool: { failed: true } }, trackRoute('#track'), {}), /Could not read the Skool tracker/);
});

test('the email-step toggle posts to /track/api/capture and re-reads', async () => {
  const log = [];
  const node = { dataset: { tkcap: 'vid-two', on: '0' }, disabled: false };
  node.closest = (sel) => (sel === '[data-tkcap]' ? node : null);
  const io = { render: () => log.push('render'), reload: () => log.push('reload'), go: () => {}, copy: async () => {}, send: async (m, p, b) => { log.push(`${m} ${p} ${JSON.stringify(b)}`); return { ok: true }; } };
  globalThis.confirm = () => true;
  try {
    assert.equal(trackClick({ target: node }, {}, io), true);
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(log, ['POST /track/api/capture {"slug":"vid-two","capture":true}', 'reload']);
  } finally { delete globalThis.confirm; }
  const app = readFileSync(new URL('../public/d3/js/app.js', import.meta.url), 'utf8');
  assert.match(app, /fetch\(path\.startsWith\('\/track\/'\) \? path : `\/dashboard\/api\$\{path\}`/, 'send() posts /track/api/* as is');
});

// Planted fault (QC 2026-11-29): with no .tkpage rules, D3's own .chip (36 px icon box) and .num (44 px figures) drew the
// old page's channel chips on top of each other and its table headers huge. The old fault fails these; the fix passes.
test('#track-old: the old Track markup is styled and scoped inside .tkpage', () => {
  const css = readFileSync(new URL('../public/d3/css/d3.css', import.meta.url), 'utf8');
  const a = css.indexOf('/* Old Track page (#track-old');
  assert.ok(a > 0, 'the old Track page rules are there');
  const blk = css.slice(a, css.indexOf('/* Home page (home.js', a));
  assert.match(blk, /\.d3 \.tkpage \.chip\{[^}]*width:auto;height:auto/, 'chips size to their text');
  assert.match(blk, /\.d3 \.tkpage th\.num\{font-family:var\(--sans\);font-size:\.8rem/, 'number headers stay small');
  assert.match(blk, /\.d3 \.tkpage td\.num\{font:inherit/, 'number cells are plain text');
  assert.match(blk, /\.d3 \.tkpage \.tblwrap\{overflow-x:auto\}/, 'a wide table scrolls, not cut off');
  assert.match(blk, /\.d3 \.tkpage \.ccgrp\{display:flex;flex-wrap:wrap/);
  for (const line of blk.split('\n').filter((l) => /\{/.test(l) && !/^\s*(\/\*|@|\})/.test(l))) assert.match(line, /^\s*(\[data-theme="dark"\] )?\.d3 \.tkpage/, `scoped: ${line.slice(0, 60)}`);
  const legacy = readFileSync(new URL('../public/d3/js/track-legacy.js', import.meta.url), 'utf8');
  assert.match(legacy, /<div class="tkpage">\$\{draw\(page, null, sub \|\| ''\)\}<\/div>/);
});

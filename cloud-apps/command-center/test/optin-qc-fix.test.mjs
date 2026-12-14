// Card t_910aa610e8bd4128, QC fail p_7be156cb07634bd3 (12-14): planted tests for
// 1. a sale found through a /free sign-up left Lead form under Platform / Account filters and landed on Skool (above its
//    unfiltered total);
// 2. a range that starts before visit logging divided pre-logging sales by post-logging visitors (100%, $299 per click);
// 3. the opt-in rule paragraph repeated 3 times when Lead form was opened.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import * as T from '../public/d3/js/track.js';
import { landingTable } from '../src/tracklanding.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const D = 864e5;
const NOW = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

async function getLanding(env, q) {
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(NOW / 1000) + 3600)}` });
  const r = await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2/landing?${q}`, { headers: h }), env, { waitUntil() {} });
  assert.equal(r.status, 200, q);
  return r.json();
}
// A @JonMacAI YouTube video with the word link 'results'; visits, sign-ups and Skool sales by email are added per test.
async function base() {
  const db = sqliteD1();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  await run("INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES ('yt', 'YouTube', 'x')");
  await run("INSERT INTO tr_pieces (platform, external_id, title, url, format, tags, target_url, short_code, account, created_at, updated_at) VALUES ('yt', 'bbbbbbbbbb2', 'Results video', 'https://www.youtube.com/watch?v=bbbbbbbbbb2', 'long', '{}', 'https://www.skool.com/jonmac/about', 'yt-2', 'jonmacai', 'x', 'x')");
  const pid = (await db.prepare("SELECT id FROM tr_pieces WHERE external_id = 'bbbbbbbbbb2'").first()).id;
  await run("INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES ('results', 'Results', 'https://www.youtube.com/watch?v=bbbbbbbbbb2', '2026-01-01T00:00:00Z', 0)");
  await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES ('results', ?, 'x')", pid);
  let n = 0;
  const visit = (at, ip) => run(`INSERT INTO optin_visits (at, page, path, v, src, referrer, ip, ua, visitor_id, team, is_bot, is_test, unlocked)
    VALUES (?, 'free', '/free', 'results', NULL, 'www.youtube.com/watch', ?, ?, ?, NULL, 0, 0, 0)`, at, ip, UA, ip.replace(/\D/g, '').padEnd(32, 'a'));
  const lead = (email, at, ip) => run("INSERT INTO skool_leads (slug, email, at, last_at, ip, ua, v) VALUES ('free', ?, ?, ?, ?, ?, 'results')", email, at, at, ip, UA);
  const sale = (email, at, amount) => run("INSERT INTO tr_sales (id, source, kind, amount, currency, email, at, created_at) VALUES (?, 'skool', 'join', ?, 'USD', ?, ?, 'x')", `skool:${++n}`, amount, email, at);
  return { env: { DB: db, SESSION_SECRET: SECRET }, visit, lead, sale };
}
const t = (daysAgo, min = 0) => iso(NOW - daysAgo * D + min * 60e3);
const typeOf = (b, k) => b.types.find((x) => x.type === k) || { sales: 0, revenue: 0, links: [] };
const free = (b) => typeOf(b, 'lead_form').links.find((l) => l.label === 'jonmac.ai/free');

test('fault 1: a sale through a /free sign-up stays on Lead form under Platform and Account filters, Skool never above unfiltered', async () => {
  const { env, visit, lead, sale } = await base();
  await visit(t(3), '24.85.2.1');
  await lead('a@fan.io', t(3, 5), '24.85.2.1');
  await sale('a@fan.io', t(2), 299);
  const all = await getLanding(env, 'range=7d');
  assert.deepEqual([typeOf(all, 'lead_form').sales, typeOf(all, 'lead_form').revenue, typeOf(all, 'skool').sales || 0], [1, 299, 0], 'unfiltered: on Lead form');
  for (const q of ['platform=yt', 'account=yt:jonmacai']) {
    const f = await getLanding(env, `range=7d&${q}`);
    assert.deepEqual([typeOf(f, 'lead_form').sales, typeOf(f, 'lead_form').revenue], [1, 299], `${q}: Lead form keeps its sale`);
    assert.deepEqual([free(f).sales, free(f).revenue], [1, 299], `${q}: on jonmac.ai/free`);
    for (const x of f.types) {
      const u = typeOf(all, x.type);
      assert.ok((x.sales || 0) <= (u.sales || 0) && (x.revenue || 0) <= (u.revenue || 0), `${q}: ${x.type} ${x.sales}/${x.revenue} above unfiltered ${u.sales}/${u.revenue}`);
    }
  }
});

test('fault 2: a range that starts before visit logging counts only sales since then in Click-to-sale and $ per click', async () => {
  const { env, visit, lead, sale } = await base();
  await visit(t(20), '24.85.3.1'); // visit logging began here; the 1 visitor after it
  await lead('old@fan.io', t(25), '24.85.8.1'); await sale('old@fan.io', t(24), 299); // lead + sale before logging
  let d30 = await getLanding(env, 'range=30d');
  assert.deepEqual([free(d30).clicks, free(d30).sales, free(d30).revenue], [1, 1, 299], 'the sales and $ cells keep the whole range');
  assert.deepEqual([free(d30).sale_pct, free(d30).per_click], [0, 0], 'pre-logging $299 sale: not 100% and $299 per click');
  assert.deepEqual([typeOf(d30, 'lead_form').sale_pct, typeOf(d30, 'lead_form').per_click], [0, 0], 'type row too');
  // Lead before logging, sale after it: the sign-up had no logged visit, so it is out of the rates too (as cr_leads).
  await lead('mix@fan.io', t(22), '24.85.8.2'); await sale('mix@fan.io', t(15), 1000);
  // Lead and sale after logging: counted.
  await lead('new@fan.io', t(10), '24.85.3.1'); await sale('new@fan.io', t(9), 100);
  // Today: a visitor, the sign-up and the sale.
  await visit(t(0, -3), '24.85.4.1'); await lead('now@fan.io', t(0, -2), '24.85.4.1'); await sale('now@fan.io', t(0, -1), 50);
  d30 = await getLanding(env, 'range=30d');
  const f = free(d30), lf = typeOf(d30, 'lead_form');
  assert.deepEqual([f.clicks, f.sales, f.revenue, f.sale_pct, f.per_click], [2, 4, 1449, 100, 75], '2 sales / $150 since logging over 2 visitors');
  assert.deepEqual([lf.sales, lf.revenue, lf.sale_pct, lf.per_click], [4, 1449, 100, 75]);
  assert.match(f.note, /Click-to-sale and \$ per click use sales since then only/);
  // Not partial (logging began before the range): every sale in the range counts.
  const td = await getLanding(env, 'range=today');
  assert.deepEqual([free(td).clicks, free(td).sales, free(td).sale_pct, free(td).per_click, typeOf(td, 'lead_form').per_click], [1, 1, 100, 50, 50]);
  const d7 = await getLanding(env, 'range=7d');
  assert.deepEqual([free(d7).clicks, free(d7).sales, free(d7).sale_pct, free(d7).per_click], [1, 1, 100, 50]);
  assert.doesNotMatch(free(d7).note, /since then only/, 'no partial copy on a full range');
  for (const b of [d30, td, d7]) assert.doesNotMatch(JSON.stringify(b) + T.landingView(b, { lpopen: { lead_form: true } }), /NaN|Infinity|undefined/);
});

test('cleanup: the opt-in rule shows once when Lead form is opened; track.js stays ASCII', async () => {
  const { env, visit, lead } = await base();
  await visit(t(20), '24.85.3.1'); await lead('w@fan.io', t(25), '24.85.8.1');
  for (const q of ['range=30d', 'range=7d']) {
    const b = await getLanding(env, q);
    const html = T.landingView(b, { lpopen: { lead_form: true } });
    assert.equal(html.split('unique visitors per page per day').length - 1, 1, `${q}: rule once, not 3 times`);
  }
  assert.match(readFileSync(new URL('../public/d3/js/track.js', import.meta.url), 'utf8'), /^[\x00-\x7f]*$/);
});

test('fault 2 review: a tracked link into /free keeps all its sales in its own rate on a partial range (its clicks cover the whole range)', () => {
  const since = '2026-12-10T00:00:00Z';
  const out = landingTable({
    pieces: [{ id: 7, platform: 'yt', external_id: 'x', short_code: 'yt-7', title: 'Neon', target_url: 'https://jonmac.ai/free?v=neon', clicks: 10 }],
    leads: [{ slug: 'free' }],
    optin: { live: true, since, partial: true, rule: 'rule', visits: { free: 4, waitlist: 0 }, cr_leads: { free: 1, waitlist: 0 } },
    sales: [
      { kind: 'join', amount: 100, at: '2026-12-05T00:00:00Z', via: { click: 1 } }, // before logging, on the link
      { kind: 'join', amount: 299, at: '2026-12-06T00:00:00Z', via: { slug: 'neon', lead_page: 'free', lead_at: '2026-12-05T00:00:00Z' } }, // before logging, /free
      { kind: 'join', amount: 40, at: '2026-12-12T00:00:00Z', via: { slug: 'neon', lead_page: 'free', lead_at: '2026-12-11T00:00:00Z' } }, // since logging, /free
    ],
    clickPiece: new Map([[1, 7]]),
  });
  const t = out.types.find((x) => x.type === 'lead_form');
  const link = t.links.find((l) => l.label === 'jonmac.ai/go/yt-7'), page = t.links.find((l) => l.label === 'jonmac.ai/free');
  assert.deepEqual([link.sales, link.revenue, link.sale_pct, link.per_click], [1, 100, 10, 10], 'link: its whole-range sale over its whole-range clicks');
  assert.deepEqual([page.sales, page.revenue, page.sale_pct, page.per_click], [2, 339, 25, 10], 'page: 1 sale / $40 since logging over 4 visitors');
  assert.deepEqual([t.sales, t.revenue, t.sale_pct, t.per_click], [3, 439, 25, 10], 'type: since-logging sales over page visitors');
});

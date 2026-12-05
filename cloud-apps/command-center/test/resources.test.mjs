// jonmac.ai/resources, /r/<code> per-account links and the main IG reel median on Track (t_4aa9d1b07c5c4708).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { RESOURCE_LINKS, upsertPiece } from '../src/trackv2.js';
import { RESERVED } from '../src/skoolroutes.js';
import GUIDES from '../src/data/guides.gen.js';
import { freeCookie } from '../src/guides.js';
import { signSession, COOKIE } from '../src/auth.js';
import { addDays, dayStartUtc, igReelMedian, ymdOf } from '../src/trackv2_api.js';
import { scorecardCard } from '../public/d3/js/track.js';
import { sqliteD1 } from './sqlited1.mjs';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const SECRET = 'test-session-secret-32-bytes-ok!';
// The two old guide pages sit behind the email gate (src/guides.js): these tests read them as an unlocked visitor.
const UNLOCK = (await freeCookie({ SESSION_SECRET: SECRET })).split(';')[0];
async function visit(env, path, init = {}) {
  const waits = [];
  const gate = /^\/resources\/(viral|addons)/.test(path);
  if (gate) env = { SESSION_SECRET: SECRET, ...env };
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { redirect: 'manual', ...init, headers: { 'User-Agent': UA, ...(gate ? { Cookie: UNLOCK } : {}), ...(init.headers || {}) } }), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const CODES = ['ig', 'tt', 'yts', 'yt', 'ytai'];

test('/resources answers 200 with the live guide (MOTION), no STYLE, the Skool CTA and no em dash', async () => {
  const r = await visit({}, '/resources');
  assert.equal(r.status, 200);
  const h = await r.text();
  assert.match(h, /MOTION/);
  assert.ok(h.includes('href="https://jonmac.ai/motion"'));
  assert.doesNotMatch(h, /jonmac\.ai\/style|>STYLE</);
  assert.ok(h.includes('href="/skool?utm_source=web&amp;utm_medium=resources&amp;utm_campaign=resources"'), 'Skool CTA through the tracked /skool');
  assert.ok(!h.includes('—'));
  assert.ok(GUIDES.some((g) => g.slug === 'motion'), 'MOTION guide is in the bundle');
  assert.equal((await visit({}, '/resources/')).status, 200);
});

// The guide page's HTML turned back into markdown; the two controls (Copy, the Skool button) are checked apart from the text.
const VIRAL_LINK = '<a class="btn" href="/skool?utm_source=instagram&amp;utm_medium=resources&amp;utm_campaign=viral-guide">Join AI Income Lab</a>';
function viralMd(h) {
  assert.ok(h.includes(`<p>Join my community to get my skills, prompts, templates and more</p>\n${VIRAL_LINK}`), 'tracked Skool link after the last line');
  let n = 0;
  return h.replace(/^[^]*<main[^>]*>/, '').replace(VIRAL_LINK, '').replace(/<button[^>]*>Copy<\/button><span role="status"><\/span>/, '')
    .replace(/<h1>/g, '# ').replace(/<h2>/g, '\n## ').replace(/<p>/g, '\n').replace(/<ol>\n/, '\n').replace(/<\/ol>\n/, '')
    .replace(/<li>/g, () => `${++n}. `).replace('<pre>', '\n```\n').replace('</pre>\n', '\n```')
    .replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&amp;/g, '&').trim();
}

test('planted: /resources/viral answers 200 with the VIRAL guide word for word and its tracked Skool link', async () => {
  const guide = readFileSync(new URL('../fixtures/viral-guide.md', import.meta.url), 'utf8').replace(/\r/g, '').trim();
  const r = await visit({}, '/resources/viral');
  assert.equal(r.status, 200);
  const h = await r.text();
  assert.equal(viralMd(h), guide);
  assert.ok(!/—|\$\d|free|\/s\//i.test(h));
  for (const [a, b] of [[' Your numbers can differ a bit depending on how the cuts are detected.', ''], ['6 out of 10', '7 out of 10'], ['<li>Open Claude Code in an empty folder.</li>\n', ''], ['<p>120', '<p>Extra.</p>\n<p>120']]) {
    assert.ok(h.includes(a), a);
    assert.notEqual(viralMd(h.replace(a, b)), guide, a);
  }
  assert.throws(() => viralMd(h.replace(VIRAL_LINK, '')), /tracked Skool link/);
  assert.throws(() => viralMd(h.replace('utm_campaign=viral-guide', '')), /tracked Skool link/);
  assert.equal((await visit({}, '/resources/viral/')).status, 200);
  const head = await visit({}, '/resources/viral', { method: 'HEAD' });
  assert.deepEqual([head.status, await head.text()], [200, '']);
  assert.equal((await visit({}, '/resources/viral', { method: 'POST' })).status, 405);
  assert.equal((await visit({}, '/resources/viralx')).status, 404); // other paths: still the main site's (no APEX here)
});

// The page's own onclick, run against stubs. clipboard: 'ok', 'refuse' (the promise rejects) or 'missing' (no navigator.clipboard).
async function clickCopy(onclick, clipboard) {
  const pre = { textContent: 'PROMPT' };
  const out = { wrote: null, selected: null, unhandled: null };
  const button = { textContent: 'Copy', nextElementSibling: { textContent: '' } };
  // A promise stand-in, because node fails a test on any real unhandled rejection: no reject callback = nobody handled the refusal.
  const refused = { then(ok, no) { if (no) no(new Error('NotAllowedError')); else out.unhandled = 'NotAllowedError'; } };
  const navigator = clipboard === 'missing' ? {} : { clipboard: { writeText: (s) => { if (clipboard === 'refuse') return refused; out.wrote = s; return Promise.resolve(); } } };
  try {
    new Function('navigator', 'document', 'getSelection', onclick).call(button, navigator, { querySelector: (q) => (q === 'pre' ? pre : null) }, () => ({ selectAllChildren: (el) => { out.selected = el === pre; } }));
  } catch (e) { out.unhandled = e.message; }
  await new Promise((r) => setTimeout(r, 20));
  return { ...out, label: button.textContent, hint: button.nextElementSibling.textContent };
}

test('planted: the VIRAL guide Copy button says Copied, or selects the prompt and says how to copy when the browser refuses', async () => {
  const h = await (await visit({}, '/resources/viral')).text();
  const onclick = /<button type="button" onclick="([^"]+)">Copy<\/button><span role="status"><\/span>/.exec(h)[1];
  const hint = 'Press Ctrl+C or Cmd+C, or hold the text and tap Copy';
  assert.deepEqual(await clickCopy(onclick, 'ok'), { wrote: 'PROMPT', selected: null, unhandled: null, label: 'Copied', hint: '' });
  const fallback = { wrote: null, selected: true, unhandled: null, label: 'Copy', hint };
  for (const c of ['refuse', 'missing']) assert.deepEqual(await clickCopy(onclick, c), fallback, c);
  // The old handler: silent on both, so the same check fails on it.
  const old = "navigator.clipboard.writeText(document.querySelector('pre').textContent).then(()=>{this.textContent='Copied'})";
  assert.equal((await clickCopy(old, 'ok')).label, 'Copied');
  for (const c of ['refuse', 'missing']) {
    const r = await clickCopy(old, c);
    assert.notDeepEqual(r, fallback, c);
    assert.ok(r.unhandled && r.hint === '' && r.selected === null, c);
  }
});

test('planted: a click on the VIRAL guide button lands on Skool with its own UTM tags and is one click with the guide as referrer', async () => {
  const db = sqliteD1();
  await upsertPiece(db, { platform: 'web', external_id: 'skool', title: 'jonmac.ai/skool' }); // migration 0050 makes it on live data only
  const h = await (await visit({}, '/resources/viral')).text();
  const href = /class="btn" href="([^"]+)"/.exec(h)[1].replace(/&amp;/g, '&');
  const r = await visit({ DB: db }, href, { headers: { Referer: 'https://jonmac.ai/resources/viral' } });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), 'https://www.skool.com/jonmac/about?utm_source=instagram&utm_medium=resources&utm_campaign=viral-guide');
  const rows = (await db.prepare("SELECT c.referrer, p.external_id FROM tr_clicks c JOIN tr_pieces p ON p.id = c.piece_id").all()).results;
  assert.deepEqual(rows.map((x) => ({ ...x })), [{ referrer: 'jonmac.ai/resources/viral', external_id: 'skool' }]);
});

test('planted: /resources never calls the Skool community free (it is paid), the guides stay free', async () => {
  const paid = /free\s+(skool|community)|AI Income Lab[^<"]*free/i;
  for (const old of ['AI Income Lab, his free Skool community.', "AI Income Lab. It's my free Skool community", "Join AI Income Lab, it's free"]) assert.match(old, paid);
  const h = await (await visit({}, '/resources')).text();
  assert.doesNotMatch(h, paid);
  assert.ok(h.includes('>Join AI Income Lab &rarr;</a>') && h.includes('Free resources from'));
});

test('/resources?src= keeps the source on guide and Skool links (IG -> motionig, TikTok -> motiontt, YouTube -> motion)', async () => {
  const ig = await (await visit({}, '/resources?src=ig')).text();
  assert.ok(ig.includes('href="https://jonmac.ai/motionig"') && ig.includes('utm_source=instagram'));
  const tt = await (await visit({}, '/resources?src=tt')).text();
  assert.ok(tt.includes('href="https://jonmac.ai/motiontt"') && tt.includes('utm_source=tiktok'));
  const yt = await (await visit({}, '/resources?src=ytai')).text();
  assert.ok(yt.includes('href="https://jonmac.ai/motion"') && yt.includes('utm_campaign=ytai'));
  const junk = await (await visit({}, '/resources?src=%3Cscript%3E')).text();
  assert.ok(!junk.includes('"><script') && !/<script>[^(]/.test(junk), 'only the page search script, nothing injected');
});

test('planted: every /r/<code> answers 302 to /resources?src=<code> on this host and logs one click under its own piece', async () => {
  const db = sqliteD1();
  const env = { DB: db };
  for (const code of CODES) {
    const r = await visit(env, `/r/${code}?fbclid=1`);
    assert.equal(r.status, 302, code);
    assert.equal(r.headers.get('Location'), `https://jonmac.ai/resources?src=${code}`);
    const l = RESOURCE_LINKS[code];
    const p = await db.prepare('SELECT id FROM tr_pieces WHERE platform = ? AND external_id = ?').bind(l.platform, l.external_id).first();
    assert.ok(p, `migration 0052 piece for ${code}`);
    assert.equal((await db.prepare('SELECT COUNT(*) n FROM tr_clicks WHERE piece_id = ?').bind(p.id).first()).n, 1, code);
  }
  // A stored target is never followed: the link always goes to /resources on the host it was asked on.
  db.sqlite.prepare("UPDATE tr_pieces SET target_url = 'https://evil.example/' WHERE external_id = 'resources-ig'").run();
  const w = await worker.fetch(new Request('https://preview.workers.dev/r/ig', { redirect: 'manual', headers: { 'User-Agent': UA } }), { DB: db, PREVIEW: '1' }, { waitUntil() {} });
  assert.equal(w.headers.get('Location'), 'https://preview.workers.dev/resources?src=ig');
  // ?qc=1 and bots are not counted; no DB row still redirects (never a dead link).
  await visit(env, '/r/tt?qc=1');
  const tt = await db.prepare("SELECT id FROM tr_pieces WHERE external_id = 'resources-tt'").first();
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM tr_clicks WHERE piece_id = ?').bind(tt.id).first()).n, 1);
  assert.equal((await visit({}, '/r/yt')).status, 302);
  // Not one of ours: passed to the main site (here no APEX binding, so 404), never a redirect.
  assert.equal((await visit(env, '/r/nope')).status, 404);
  assert.equal((await visit(env, '/r/ig', { method: 'POST' })).status, 404);
});

test('planted: routes cover /resources?x and /r/*, and both names are reserved from Skool slugs', () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.ok(cfg.includes('"pattern": "jonmac.ai/resources*"'));
  assert.ok(cfg.includes('"pattern": "jonmac.ai/r/*"'));
  assert.ok(RESERVED.has('resources') && RESERVED.has('r'));
});

async function reel(db, id, postedAt, rows, format = 'short', platform = 'ig', account = 'jonmacbiz') {
  db.sqlite.prepare("INSERT INTO tr_pieces (id, platform, external_id, format, posted_at, account, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, '{}', 'x', 'x')")
    .run(id, platform, `p${id}`, format, postedAt, account);
  for (const [date, views, total] of rows) {
    db.sqlite.prepare("INSERT INTO tr_daily (piece_id, date, views, views_total, updated_at) VALUES (?, ?, ?, ?, 'x')").run(id, date, views, total);
  }
}

test('planted: main IG reel median = median of each reel\'s newest lifetime views, last 30 Vancouver days, reels only', async () => {
  const now = Date.now();
  const today = ymdOf(now);
  const at = (ymd) => new Date(dayStartUtc(ymd) + 12 * 3600e3).toISOString();
  const db = sqliteD1();
  assert.deepEqual(await igReelMedian(db, now), { days: 30, from: addDays(today, -29), to: today, reels: 0, median: null }); // honest no data
  await reel(db, 9001, at(addDays(today, -1)), [[addDays(today, -1), 100, 100], [today, 50, 150]]); // newest total 150, not 100
  await reel(db, 9002, at(addDays(today, -10)), [[today, null, 1000]]);
  await reel(db, 9003, at(addDays(today, -29)), [[today, 400, null], [addDays(today, -1), 200, null]]); // no lifetime: daily sum 600
  await reel(db, 9004, at(addDays(today, -31)), [[today, null, 99999]]); // too old
  await reel(db, 9005, at(today), [[today, null, 99999]], 'post'); // not a reel
  await reel(db, 9006, at(today), [[today, null, 99999]], 'short', 'tt'); // not IG
  await reel(db, 9009, at(today), [[today, null, 99999]], 'short', 'ig', 'jonmacofficial'); // Jon's 2nd Instagram
  await reel(db, 9007, at(today), []); // no views yet: left out
  let m = await igReelMedian(db, now);
  assert.equal(m.reels, 3);
  assert.equal(m.median, 600);
  await reel(db, 9008, at(today), [[today, null, 2000]]);
  m = await igReelMedian(db, now);
  assert.equal(m.median, 800); // even count: mean of 600 and 1000
});

test('Track home returns the IG reel median and per-account resources clicks, and the card draws both (or "no data")', async () => {
  const db = sqliteD1();
  const env = { DB: db, SESSION_SECRET: SECRET };
  await visit(env, '/r/ig');
  await visit(env, '/r/ig');
  await visit(env, '/r/ytai');
  const cookie = `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`;
  const r = await worker.fetch(new Request('https://jonmac.ai/dashboard/api/track2/home?range=7d', { headers: { Cookie: cookie, 'User-Agent': 'node-test' } }), env, { waitUntil() {} });
  const body = await r.json();
  assert.equal(r.status, 200);
  const by = Object.fromEntries(body.resources.map((x) => [x.code, x.clicks]));
  assert.deepEqual(by, { ig: 2, tt: 0, yts: 0, yt: 0, ytai: 1 });
  assert.equal(body.ig_reel_median.median, null);
  const html = scorecardCard(body);
  assert.match(html, /Main IG reel median/);
  assert.match(html, /no data/);
  assert.match(html, /Main IG \/r\/ig/);
  const withData = scorecardCard({ ...body, ig_reel_median: { days: 30, from: '2026-11-02', to: '2026-12-01', reels: 27, median: 1234 } });
  assert.match(withData, /1,234/);
  assert.match(withData, /27 main IG reels/);
  assert.equal(scorecardCard({}), '');
});

test('planted: /resources/addons answers 200 with the five ADDONS links in order, the tracked Skool link and no price', async () => {
  const urls = ['https://github.com/thedotmack/claude-mem', 'https://github.com/vercel-labs/skills', 'https://github.com/microsoft/markitdown',
    'https://github.com/anthropics/claude-plugins-official/tree/main/plugins/claude-code-setup', 'https://github.com/addyosmani/agent-skills'];
  const r = await visit({}, '/resources/addons');
  assert.equal(r.status, 200);
  const h = await r.text();
  assert.match(h, /<h1>5 Claude Code add-ons<\/h1>/);
  assert.deepEqual([...h.matchAll(/class="item" href="([^"]+)"/g)].map((m) => m[1]), urls);
  assert.ok(h.includes('href="/skool?utm_source=instagram&amp;utm_medium=resources&amp;utm_campaign=addons"'));
  assert.ok(!/—|\$\d|free|\/s\//i.test(h));
  assert.equal((await visit({}, '/resources/addons/')).status, 200);
  const head = await visit({}, '/resources/addons', { method: 'HEAD' });
  assert.deepEqual([head.status, await head.text()], [200, '']);
  assert.equal((await visit({}, '/resources/addons', { method: 'POST' })).status, 405);
});

// Callix part links (TDD section 19): TST-F06 UTM builder, TST-F07 smart link, TST-F08 saved links, TST-F09 YouTube auto
// links, TST-F84 DM keyword link (the link part), ING-INT-CLICKS / ING-INT-MF copy jobs, the links API, and the existing
// /go and word links resolving exactly as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import './dnsstub.mjs';
import worker from '../src/worker.js';
import { makeEnv, call } from './traffic-harness.mjs';
import { createLink, autoLinks, keywordLink, clearLinkCache, META_UTM_TEMPLATE, vanityProblem } from '../src/traffic/links.js';
import { intClicks, intMf } from '../src/traffic/linkjobs.js';
import { runTrafficCron } from '../src/traffic/jobs.js';
import { upsertPiece, createLink as trackLink } from '../src/trackv2.js';

const BROWSER = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const PREVIEW = 'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)';
const apex = { async fetch() { return new Response('apex', { status: 404 }); } };

async function setup() {
  clearLinkCache();
  const { db, env } = await makeEnv();
  env.APEX = apex;
  return { db, env };
}
async function go(env, path, ua = BROWSER) {
  const waits = [];
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { headers: { 'User-Agent': ua }, redirect: 'manual' }), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const n = async (db, sql, ...a) => (await db.prepare(sql).bind(...a).first()).n;

test('TST-F06: UTM link to https://jonmac.ai/free?a=1 with Medium None keeps a=1, adds source/campaign/content, no utm_medium', async () => {
  const { env } = await setup();
  const r = await call(env, 'POST', '/traffic/api/links', { as: 'jon', xcc: true, body: { type: 'utm', destination: 'https://jonmac.ai/free?a=1', source: 'facebook', medium: 'None', campaign: 'dec-launch', content: 'video-1' } });
  assert.equal(r.status, 201);
  const u = new URL(r.body.url);
  assert.equal(u.origin + u.pathname, 'https://jonmac.ai/free');
  assert.equal(u.searchParams.get('a'), '1');
  assert.equal(u.searchParams.get('utm_source'), 'facebook');
  assert.equal(u.searchParams.get('utm_campaign'), 'dec-launch');
  assert.equal(u.searchParams.get('utm_content'), 'video-1');
  assert.equal(u.searchParams.has('utm_medium'), false);
  // the Meta ads URL-parameter string resolves every ad click to campaign, ad set and ad (JC-05)
  const m = await call(env, 'GET', '/traffic/api/links/meta-template', { as: 'jon' });
  assert.equal(m.body.meta_url_params, META_UTM_TEMPLATE);
  for (const t of ['{{campaign.name}}', '{{adset.name}}', '{{ad.name}}', '{{campaign.id}}', '{{adset.id}}', '{{ad.id}}']) assert.ok(META_UTM_TEMPLATE.includes(t), t);
});

test('TST-F07: GET /l/<code> from a browser and a link-preview bot: 302 with ?cx=, one clean click and one bot click', async () => {
  const { db, env } = await setup();
  const { link } = await createLink(db, { type: 'smart', destination: 'https://jonmac.ai/free', source: 'instagram', medium: 'social', campaign: 'bio' });
  for (const ua of [BROWSER, PREVIEW]) {
    const r = await go(env, `/l/${link.code}?fbclid=abc`, ua);
    assert.equal(r.status, 302);
    const to = new URL(r.headers.get('Location'));
    assert.equal(to.origin + to.pathname, 'https://jonmac.ai/free');
    assert.equal(to.searchParams.get('cx'), link.cx);
    assert.equal(to.searchParams.get('utm_source'), 'instagram');
    assert.equal(to.searchParams.get('fbclid'), 'abc');
  }
  assert.equal(await n(db, 'SELECT COUNT(*) n FROM tt_clicks WHERE link_id = ? AND is_bot = 0 AND team = 0', link.id), 1);
  assert.equal(await n(db, 'SELECT COUNT(*) n FROM tt_clicks WHERE link_id = ? AND is_bot = 1', link.id), 1);
  // an unknown code goes to the fallback and is no click
  const miss = await go(env, '/l/ZZZZZZZ');
  assert.equal(miss.status, 302);
  assert.equal(await n(db, 'SELECT COUNT(*) n FROM tt_clicks'), 2);
  // codes and destinations never change after creation
  const p = await call(env, 'PATCH', `/traffic/api/links/${link.id}`, { as: 'jon', xcc: true, body: { name: 'Bio', destination: 'https://evil.example/', code: 'AAAAAAA' } });
  assert.ok(p.status === 200 || p.status === 400, `PATCH status ${p.status}`);
  const after = await db.prepare('SELECT code, destination_url FROM tt_links WHERE id = ?').bind(link.id).first();
  assert.equal(after.code, link.code);
  assert.equal(after.destination_url, link.destination_url);
});

test('TST-F08: 500 links incl. legacy /go and word links: total 500, 10 per page, search narrows, chips; legacy routes still redirect', async () => {
  const { db, env } = await setup();
  const piece = await upsertPiece(db, { platform: 'youtube', external_id: 'vid-f08', title: 'F08 video' });
  const { code } = await trackLink(db, piece.id, 'https://www.skool.com/jonmac/about');
  await db.prepare("INSERT INTO skool_words (word, title, youtube_url, created_at) VALUES ('gemini', 'g', NULL, '2026-11-30T00:00:00Z')").run();
  const at = '2026-12-10T00:00:00.000Z';
  await db.prepare('INSERT INTO tr_clicks (at, piece_id, platform, ua) VALUES (?, ?, ?, ?)').bind(at, piece.id, 'youtube', BROWSER).run();
  await db.prepare('INSERT INTO skool_clicks (slug, at, ua) VALUES (?, ?, ?)').bind('gemini', at, BROWSER).run();
  await intClicks(db, {});
  assert.equal(await n(db, "SELECT COUNT(*) n FROM tt_links WHERE kind = 'legacy'"), 2);
  const t0 = Date.parse('2026-12-01T00:00:00Z');
  const stmts = [];
  for (let i = 0; i < 498; i++) {
    stmts.push(db.prepare("INSERT INTO tt_links (id, ws, kind, host, code, cx, destination_url, utm_source, utm_campaign, made_by, created_at) VALUES (?, 'jonmac', 'smart', 'jonmac.ai', ?, ?, ?, ?, ?, 'manual', ?)")
      .bind(`L${String(i).padStart(4, '0')}`, `c${String(i).padStart(6, '0')}`, `x${String(i).padStart(6, '0')}`, 'https://jonmac.ai/free', i % 2 ? 'youtube' : 'facebook', `camp-${i}`, t0 + i));
  }
  await db.batch(stmts);
  const page = await call(env, 'GET', '/traffic/api/links?limit=10', { as: 'jon' });
  assert.equal(page.status, 200);
  assert.equal(page.body.total, 500);
  assert.equal(page.body.links.length, 10);
  const next = await call(env, 'GET', '/traffic/api/links?limit=10&cursor=10', { as: 'jon' });
  assert.notEqual(next.body.links[0].id, page.body.links[0].id);
  const s = await call(env, 'GET', '/traffic/api/links?q=camp-42&limit=10', { as: 'jon' });
  assert.ok(s.body.total >= 1 && s.body.total < 500);
  assert.ok(s.body.links.every((l) => l.utm_campaign.startsWith('camp-42')));
  const smart = s.body.links[0];
  assert.equal(smart.chips[0], 'Smart');
  assert.ok(smart.chips.some((c) => c.startsWith('source: ')));
  const legacy = (await call(env, 'GET', '/traffic/api/links?q=gemini', { as: 'jon' })).body.links.find((l) => l.kind === 'legacy');
  assert.equal(legacy.chips[0], 'Legacy');
  assert.equal(legacy.url, 'https://jonmac.ai/gemini');
  assert.equal(legacy.clicks, 1);
  // legacy routes still redirect as before
  const g = await go(env, `/go/${code}`);
  assert.equal(g.status, 302);
  assert.equal(new URL(g.headers.get('Location')).origin + new URL(g.headers.get('Location')).pathname, 'https://www.skool.com/jonmac/about');
  const w = await go(env, '/gemini');
  assert.equal(w.status, 302);
  assert.ok(new URL(w.headers.get('Location')).hostname.endsWith('skool.com'));
});

test('existing /go/<code> and word link /gemini resolve exactly as before (no /l/ or vanity shadowing)', async () => {
  const { db, env } = await setup();
  const piece = await upsertPiece(db, { platform: 'youtube', external_id: 'U-QdgZM8RaA', title: 'Gemini' });
  const { code } = await trackLink(db, piece.id, 'https://www.skool.com/jonmac/about');
  await db.prepare("INSERT INTO skool_words (word, title, youtube_url, created_at) VALUES ('gemini', 'google-ai-pro-is-suddenly-too-good-to-ignore', NULL, '2026-11-30T00:00:00Z')").run();
  const before = [await go(env, `/go/${code}`), await go(env, '/gemini')].map((r) => [r.status, r.headers.get('Location')]);
  // a smart link with a vanity path that would clash with the word is refused; a free path does not change the word link
  assert.match(await vanityProblem(db, 'gemini-deal'), /clash/);
  assert.match(await vanityProblem(db, 'go/x'), /reserved/);
  await assert.rejects(createLink(db, { type: 'smart', destination: 'https://jonmac.ai/free', path: 'gemini' }), /clash/);
  await createLink(db, { type: 'smart', destination: 'https://jonmac.ai/free', path: 'zzvanity' });
  clearLinkCache();
  const after = [await go(env, `/go/${code}`), await go(env, '/gemini')].map((r) => [r.status, r.headers.get('Location')]);
  assert.deepEqual(after, before);
  assert.equal(before[0][0], 302);
  assert.equal(before[1][0], 302);
  assert.equal(await n(db, 'SELECT COUNT(*) n FROM tt_clicks'), 0); // old links still write only their old tables
});

test('TST-F09: 3 new YouTube videos make 3 desc links (youtube / organic / yt-desc); a rerun makes none and keeps code and destination', async () => {
  const { db, env } = await setup();
  for (const id of ['a1', 'a2', 'a3']) await upsertPiece(db, { platform: 'youtube', external_id: id, title: `Video ${id}` });
  await db.prepare("INSERT OR REPLACE INTO tt_settings (ws, key, value, updated_at) VALUES ('jonmac', 'yt_default_destination', 'https://jonmac.ai/free', ?)").bind(Date.now()).run();
  const r1 = await call(env, 'POST', '/traffic/api/jobs/ING-YT-LINKS/run', { as: 'qc' });
  assert.equal(r1.status, 200, JSON.stringify(r1.body).slice(0, 200));
  const rows = (await db.prepare("SELECT * FROM tt_links WHERE made_by = 'youtube_auto' ORDER BY piece_id").all()).results;
  assert.equal(rows.length, 3);
  for (const l of rows) {
    assert.deepEqual([l.utm_source, l.utm_medium, l.utm_content, l.placement, l.kind], ['youtube', 'organic', 'yt-desc', 'desc', 'smart']);
  }
  await call(env, 'POST', '/traffic/api/jobs/ING-YT-LINKS/run', { as: 'qc' });
  const pieces = (await db.prepare("SELECT id, title, posted_at, target_url FROM tr_pieces WHERE platform = 'yt'").all()).results;
  assert.equal(pieces.length, 3); // planted: tr_pieces stores YouTube as 'yt'; the old job filter (platform = 'youtube') made 0 links
  assert.equal((await autoLinks(db, pieces, { defaultDestination: 'https://other.example/' })).length, 0);
  // planted: a second create for the same piece and placement is refused by UNIQUE (ws, piece_id, placement)
  await assert.rejects(createLink(db, { type: 'smart', destination: 'https://other.example/', piece_id: rows[0].piece_id, placement: 'desc' }), /already has a link/);
  const again = (await db.prepare("SELECT id, code, destination_url FROM tt_links WHERE made_by = 'youtube_auto' ORDER BY piece_id").all()).results;
  assert.deepEqual(again, rows.map((l) => ({ id: l.id, code: l.code, destination_url: l.destination_url })));
});

test('TST-F84 (link part): a DM keyword gives one instagram / dm smart link, reused on the next ask', async () => {
  const { db, env } = await setup();
  const a = await keywordLink(db, 'V3', 'https://jonmac.ai/free');
  assert.deepEqual([a.link.utm_source, a.link.utm_medium, a.link.keyword, a.link.placement], ['instagram', 'dm', 'v3', 'dm']);
  const b = await keywordLink(db, 'v3', 'https://jonmac.ai/free');
  assert.equal(b.link.id, a.link.id);
  assert.equal(b.url, `https://jonmac.ai/l/${a.link.code}`);
  const r = await go(env, `/l/${a.link.code}`);
  assert.equal(r.status, 302);
  assert.equal(await n(db, "SELECT COUNT(*) n FROM tt_clicks WHERE link_id = ? AND placement = 'dm'", a.link.id), 1);
  await assert.rejects(keywordLink(db, 'bad word!', 'https://jonmac.ai/free'), /Keyword/);
});

test('ING-INT-CLICKS: copies tr_clicks and skool_clicks once; a rerun adds nothing; dry_run writes nothing; team and bot flags kept', async () => {
  const { db } = await setup();
  const piece = await upsertPiece(db, { platform: 'youtube', external_id: 'ic1', title: 'IC' });
  await trackLink(db, piece.id, 'https://www.skool.com/jonmac/about');
  const at = '2026-12-10T00:00:00.000Z';
  await db.prepare('INSERT INTO tr_clicks (at, piece_id, platform, ua, team) VALUES (?, ?, ?, ?, 1)').bind(at, piece.id, 'youtube', BROWSER).run();
  await db.prepare('INSERT INTO tr_clicks (at, piece_id, platform, ua) VALUES (?, ?, ?, ?)').bind(at, piece.id, 'youtube', BROWSER).run();
  await db.prepare('INSERT INTO skool_clicks (slug, at, ua, is_bot, bot_reason) VALUES (?, ?, ?, 1, ?)').bind('ig', at, PREVIEW, 'bot_ua').run();
  const dry = await intClicks(db, {}, { dryRun: true });
  assert.equal(dry.read, 3);
  assert.equal(await n(db, 'SELECT COUNT(*) n FROM tt_clicks'), 0);
  assert.equal(await n(db, 'SELECT COUNT(*) n FROM tt_links'), 0);
  assert.deepEqual(dry.cursor, { tr_clicks: 0, skool_clicks: 0 });
  const r1 = await intClicks(db, {});
  assert.equal(r1.items, 3);
  assert.equal(await n(db, 'SELECT COUNT(*) n FROM tt_clicks WHERE team = 1'), 1);
  assert.equal(await n(db, 'SELECT COUNT(*) n FROM tt_clicks WHERE is_bot = 1'), 1);
  assert.equal(await n(db, "SELECT COUNT(*) n FROM tt_links WHERE legacy_kind = 'bio' AND path = 'ig'"), 1);
  const r2 = await intClicks(db, {}); // cursor reset: the same rows again
  assert.equal(r2.items, 0);
  assert.equal(await n(db, 'SELECT COUNT(*) n FROM tt_clicks'), 3);
  assert.equal((await intClicks(db, r1.cursor)).read, 0);
});

test('ING-INT-MF: mf_visits page rows become one session per session id (absolute values), cursor from 0, rerun adds nothing', async () => {
  const { db } = await setup();
  const ins = 'INSERT INTO mf_visits (at, kind, host, path, query, utm_source, fbclid, source, visitor_id, session_id, team, is_bot) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)';
  await db.prepare(ins).bind('2026-12-15T18:00:00.000Z', 'page', 'macframes.io', '/', 'utm_source=facebook', 'facebook', 'fb1', 'site', 'v1', 's1', 0, 0).run();
  await db.prepare(ins).bind('2026-12-15T18:05:00.000Z', 'page', 'macframes.io', '/pricing', null, null, null, 'site', 'v1', 's1', 0, 0).run();
  await db.prepare(ins).bind('2026-12-15T19:00:00.000Z', 'page', 'macframes.io', '/', null, null, null, 'site', 'v2', 's2', 0, 1).run();
  await db.prepare(ins).bind('2026-12-15T19:01:00.000Z', 'click', 'macframes.io', '/', null, null, null, 'site', 'v2', 's2', 0, 1).run();
  const dry = await intMf(db, {}, { dryRun: true });
  assert.equal(dry.items, 2);
  assert.equal(await n(db, 'SELECT COUNT(*) n FROM tt_sessions'), 0);
  const r1 = await intMf(db, {});
  assert.equal(r1.cursor.mf_visits, 4);
  const s1 = await db.prepare("SELECT * FROM tt_sessions WHERE id = 'mf_s1'").first();
  assert.deepEqual([s1.hits, s1.utm_source, s1.click_id_kind, s1.click_id, s1.landing_path, s1.origin], [2, 'facebook', 'fbclid', 'fb1', '/', 'mf']);
  assert.equal((await db.prepare("SELECT is_bot FROM tt_sessions WHERE id = 'mf_s2'").first()).is_bot, 1);
  assert.equal(await n(db, 'SELECT COUNT(*) n FROM tt_visitors'), 2);
  await intMf(db, {});
  assert.equal(await n(db, 'SELECT COUNT(*) n FROM tt_sessions'), 2);
  assert.equal(await n(db, 'SELECT COUNT(*) n FROM tt_visitors'), 2);
  assert.equal((await db.prepare("SELECT hits FROM tt_sessions WHERE id = 'mf_s1'").first()).hits, 2);
});

test('link jobs are OFF by default: the cron runs nothing until jobs_enabled and the per-job switch are on', async () => {
  const { db, env } = await setup();
  await db.prepare('INSERT INTO tr_clicks (at, piece_id, platform) VALUES (?, 1, ?)').bind('2026-12-10T00:00:00.000Z', 'youtube').run();
  assert.deepEqual(await runTrafficCron(env, null, '*/10 * * * *'), []);
  assert.equal(await n(db, 'SELECT COUNT(*) n FROM tt_clicks'), 0);
});

test('links API: 400 on bad input, 404 on a missing link, writes need X-CC with a session, archive hides the link', async () => {
  const { env } = await setup();
  const bad = await call(env, 'POST', '/traffic/api/links', { as: 'jon', xcc: true, body: { type: 'utm', destination: 'ftp://x', source: 's' } });
  assert.equal(bad.status, 400);
  const med = await call(env, 'POST', '/traffic/api/links', { as: 'jon', xcc: true, body: { type: 'utm', destination: 'https://jonmac.ai/', source: 's', medium: 'carrier-pigeon' } });
  assert.equal(med.status, 400);
  const noXcc = await call(env, 'POST', '/traffic/api/links', { as: 'jon', body: { type: 'utm', destination: 'https://jonmac.ai/', source: 's' } });
  assert.ok(noXcc.status === 401 || noXcc.status === 403, `no X-CC got ${noXcc.status}`);
  const anon = await call(env, 'GET', '/traffic/api/links');
  assert.ok(anon.status === 401 || anon.status === 403);
  assert.equal((await call(env, 'PATCH', '/traffic/api/links/nope', { as: 'jon', xcc: true, body: { name: 'x' } })).status, 404);
  assert.equal((await call(env, 'DELETE', '/traffic/api/links/nope', { as: 'jon', xcc: true })).status, 404);
  const ok = await call(env, 'POST', '/api/tt/links', { as: 'ana', body: { type: 'smart', destination: 'https://jonmac.ai/free', source: 'x' } });
  assert.equal(ok.status, 201);
  assert.match(ok.body.url, /^https:\/\/jonmac\.ai\/l\/[A-Za-z0-9]{7}$/);
  assert.equal((await call(env, 'DELETE', `/traffic/api/links/${ok.body.link.id}`, { as: 'jon', xcc: true })).status, 200);
  assert.equal((await call(env, 'GET', '/traffic/api/links', { as: 'jon' })).body.total, 0);
});

// Planted (review b4007bcc): worker.js sends the code-seed short links, social bio links and widened slug routes on before
// the vanity fallback (prefix match), so a vanity path under one of them would never fire.
test('planted: vanity paths under built-in short, social or widened slug routes are refused', async () => {
  const { db } = await makeEnv();
  for (const p of ['neonx-deal', 'igreels/offer', 'macframes-sale', 'watchigai2', 'youtube-promo']) assert.match(await vanityProblem(db, p), /clash|reserved/, p);
  assert.equal(await vanityProblem(db, 'spring-offer'), null);
});

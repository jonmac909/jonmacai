// Track filters on every tab (card t_2fc16a7e94424c35, QC 12-13 fault 2): Platform and Channel/account must filter the
// Short links, Leads, Insights, Competitors and macframes.io tabs, not show "do not apply" over unchanged numbers.
// Planted fixture: two YouTube channels (jon-mac owns /alink, jonmacai owns /blink), one Instagram account. Old code
// ignores ?platform= and ?account= on these reads, so every filtered read returns the whole business and fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import * as T from '../public/d3/js/track.js';
import { sqliteD1 } from './sqlited1.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const D = 864e5;
const NOW = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Vancouver', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(NOW));

async function get(env, path) {
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(NOW / 1000) + 3600)}` });
  const url = path.startsWith('/') ? `https://jonmac.ai${path}` : `https://jonmac.ai/dashboard/api/track2/${path}`;
  const r = await worker.fetch(new Request(url, { headers: h }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json().catch(() => null) };
}

async function seed() {
  const db = sqliteD1();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  for (const [c, n] of [['yt', 'YouTube'], ['ig', 'Instagram'], ['web', 'Web']]) await run('INSERT OR IGNORE INTO tr_platforms (code, name, created_at) VALUES (?, ?, ?)', c, n, 'x');
  const P = {};
  const piece = async (key, platform, ext, title, account, code) => {
    await run("INSERT INTO tr_pieces (platform, external_id, title, url, format, tags, target_url, short_code, account, created_at, updated_at) VALUES (?, ?, ?, ?, ?, '{}', ?, ?, ?, 'x', 'x')",
      platform, ext, title, platform === 'yt' ? `https://www.youtube.com/watch?v=${ext}` : `https://example.com/${ext}`, platform === 'yt' ? 'long' : 'short', 'https://www.skool.com/jonmac/about', code, account);
    P[key] = (await db.prepare('SELECT id FROM tr_pieces WHERE platform = ? AND external_id = ?').bind(platform, ext).first()).id;
  };
  await piece('a', 'yt', 'aaaaaaaaaa1', 'Video on Jon Mac', 'jon-mac', 'yt-1');
  await piece('b', 'yt', 'bbbbbbbbbb2', 'Video on Jon Mac AI', 'jonmacai', 'yt-2');
  await piece('c', 'ig', 'reel000001', 'A reel', 'jonmacbiz', 'ig-3');
  for (const [slug, k, vid] of [['alink', 'a', 'aaaaaaaaaa1'], ['blink', 'b', 'bbbbbbbbbb2']]) {
    await run('INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES (?, ?, ?, ?, 0)', slug, `Link ${slug}`, `https://www.youtube.com/watch?v=${vid}`, '2026-12-01T00:00:00Z');
    await run("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) VALUES (?, ?, 'x')", slug, P[k]);
  }
  // Leads: one on /alink, one on /free that came with v=blink, one on /free with no word (All only).
  await run('INSERT INTO skool_leads (slug, email, at) VALUES (?, ?, ?)', 'alink', 'one@gmail.com', iso(NOW - 3 * D));
  await run('INSERT INTO skool_leads (slug, email, at, v) VALUES (?, ?, ?, ?)', 'free', 'two@gmail.com', iso(NOW - 3 * D), 'blink');
  await run('INSERT INTO skool_leads (slug, email, at) VALUES (?, ?, ?)', 'free', 'three@gmail.com', iso(NOW - 3 * D));
  // Sales: one per lead's email (the third has no link: not tied to a video, All only).
  for (const [i, em] of ['one@gmail.com', 'two@gmail.com', 'three@gmail.com'].entries()) await run('INSERT INTO skool_sales (id, email, name, at, amount, created_at) VALUES (?, ?, ?, ?, ?, ?)', `s${i}`, em, `Buyer ${i}`, iso(NOW - 2 * D), 39, 'x');
  // Insights: by piece, by platform only, trends with and without a platform.
  for (const [kind, text, pid, plat] of [['works', 'A works', P.a, null], ['fails', 'C fails', P.c, null], ['works', 'YouTube works', null, 'yt'], ['trend', 'YouTube trend', null, 'yt'], ['trend', 'Any trend', null, null]]) {
    await run('INSERT INTO tr_insights (date, kind, text, piece_id, platform, created_at) VALUES (?, ?, ?, ?, ?, ?)', today, kind, text, pid, plat, 'x');
  }
  for (const n of ['feed_ig', 'youtube_feed', 'skool']) await run("INSERT INTO tr_collectors (name, status, last_run_at, last_ok_at, updated_at) VALUES (?, 'live', ?, ?, 'x')", n, iso(NOW), iso(NOW));
  // Competitors: one watched on YouTube, one on Instagram, each with an outlier.
  for (const [name, plat] of [['Jay', 'yt'], ['Nick', 'ig']]) {
    await run("INSERT INTO tr_competitors (name, channel_url, platform, active, created_at) VALUES (?, ?, ?, 1, 'x')", name, `https://example.com/${name}`, plat);
    const cid = (await db.prepare('SELECT id FROM tr_competitors WHERE name = ?').bind(name).first()).id;
    await run('INSERT INTO tr_outliers (competitor_id, external_id, title, views, median_views, ratio, found_at) VALUES (?, ?, ?, 900, 100, 9, ?)', cid, `x-${name}`, `${name} hit`, iso(NOW - D));
  }
  // macframes.io: a visit from /alink's word, one from /blink's, one from Instagram with no word, one direct. A lead from the first.
  for (const [i, word, source] of [[1, 'alink', 'youtube'], [2, 'blink', 'youtube'], [3, null, 'instagram'], [4, null, 'direct']]) {
    await run("INSERT INTO mf_visits (at, kind, path, source, visitor_id, session_id, new_visitor, new_session, is_bot, team, is_test, word) VALUES (?, 'page', '/', ?, ?, ?, 1, 1, 0, 0, 0, ?)", iso(NOW - 2 * D + i * 1000), source, `v${i}`, `s${i}`, word);
  }
  await run('INSERT INTO mf_lead_touch (lead_id, created_at, visitor_id, session_id, first_word) VALUES (?, ?, ?, ?, ?)', 'L1', iso(NOW - 2 * D + 5000), 'v1', 's1', 'alink');
  return { env: { DB: db, SESSION_SECRET: SECRET } };
}
const FILTERS = ['', 'platform=yt', 'account=yt:jon-mac', 'account=yt:jonmacai', 'platform=ig'];
const each = (env, path) => Promise.all(FILTERS.map((q) => get(env, q ? `${path}${path.includes('?') ? '&' : '?'}${q}` : path)));

test('Short links and Leads: Platform and Account filter the rows, sales and totals; All is unchanged', async () => {
  const { env } = await seed();
  const [all, yt, jm, ai, ig] = await each(env, '/track/api/data');
  for (const r of [all, yt, jm, ai, ig]) assert.equal(r.status, 200);
  const slugs = (r) => r.body.rows.map((x) => x.slug).filter((s) => s === 'alink' || s === 'blink').sort();
  assert.deepEqual(slugs(all), ['alink', 'blink']);
  assert.equal(all.body.sales.length, 3, 'All: every sale');
  assert.equal(all.body.unattributed, 1);
  assert.equal(all.body.scope, undefined, 'no filter, no scope');
  assert.deepEqual(slugs(yt), ['alink', 'blink']);
  assert.ok(yt.body.rows.length < all.body.rows.length && yt.body.rows.every((x) => x.group === 'youtube'), 'YouTube: its links only (old code: every link)');
  assert.deepEqual([yt.body.sales.length, yt.body.unattributed], [2, 0], 'YouTube: the two linked sales');
  assert.deepEqual([jm.body.rows.map((x) => x.slug), jm.body.sales.map((s) => s.slug)], [['alink'], ['alink']], 'Jon Mac channel');
  assert.deepEqual([ai.body.rows.map((x) => x.slug), ai.body.sales.map((s) => s.slug)], [['blink'], ['blink']], 'Jon Mac AI channel');
  assert.ok(ig.body.rows.length > 0 && ig.body.rows.every((x) => x.group === 'instagram') && ig.body.sales.length === 0, 'Instagram: its bio links, no sales');
  const L = await each(env, '/track/api/leads');
  assert.deepEqual(L.map((r) => r.body.total), [3, 2, 1, 1, 0], 'leads: All 3, YouTube 2, each channel 1 (the /free lead by its v= word), Instagram 0');
  assert.deepEqual(L[3].body.rows.map((r) => r.email), ['two@gmail.com']);
  assert.equal((await get(env, '/track/api/leads?account=jon-mac')).status, 400, 'a bad account is refused');
});

test('Insights and Competitors follow the filters; what has no account is named', async () => {
  const { env } = await seed();
  const I = await each(env, 'insights?range=7d');
  const texts = (r) => r.body.insights.map((x) => x.text).sort();
  assert.equal(I[0].body.insights.length, 5, 'All: every note');
  assert.deepEqual(texts(I[1]), ['A works', 'YouTube trend', 'YouTube works'], 'YouTube: by piece and by platform');
  assert.deepEqual(texts(I[2]), ['A works'], 'Jon Mac channel: its piece only');
  assert.deepEqual(texts(I[4]), ['C fails'], 'Instagram');
  assert.ok(I[1].body.scope.not_applicable.includes('daily_doc'), 'the daily doc is named as not split');
  const C = await each(env, 'collectors');
  assert.deepEqual(C.map((r) => r.body.collectors.map((c) => c.name).join(',')), ['feed_ig,skool,youtube_feed', 'youtube_feed', '', '', 'feed_ig']);
  const K = await each(env, 'competitors');
  assert.deepEqual(K.map((r) => r.body.competitors.map((c) => c.name).join(',')), ['Jay,Nick', 'Jay', 'Jay', 'Jay', 'Nick'], 'by the platform they are watched on');
  assert.deepEqual(K[2].body.scope.not_applicable, ['competitor_account'], 'an account filter says competitors have no account');
  const O = await each(env, 'outliers?range=7d');
  assert.deepEqual(O.map((r) => r.body.outliers.length), [2, 1, 1, 1, 1]);
  assert.deepEqual(O.map((r) => r.body.trends.length), [2, 1, 0, 0, 0], 'trend notes: by platform; no account');
});

test('macframes.io: visits, leads and word rows by word -> piece, else by source platform', async () => {
  const { env } = await seed();
  const M = await each(env, 'macframes?range=30d');
  for (const r of M) assert.equal(r.status, 200);
  assert.deepEqual(M.map((r) => [r.body.totals.visits, r.body.totals.leads]), [[4, 1], [2, 1], [1, 1], [1, 0], [1, 0]], 'All 4 / YouTube 2 / jon-mac 1 + lead / jonmacai 1 / Instagram 1 (source, no word)');
  assert.deepEqual(M[3].body.by_word.map((w) => w.word), ['blink'], 'word rows by their piece');
  assert.equal(M[0].body.scope, null);
  assert.equal((await get(env, 'macframes?range=30d&account=ig:jonmacbiz')).body.totals.visits, 0, 'an account with no video word: no visits');
  // Review fix: one visitor lands on /alink, later on /blink, then sends the form: the lead counts under one channel only.
  const run = (sql, ...b) => env.DB.prepare(sql).bind(...b).run();
  for (const [s, word, t] of [['s5', 'alink', 10000], ['s6', 'blink', 20000]]) await run("INSERT INTO mf_visits (at, kind, path, source, visitor_id, session_id, new_visitor, new_session, is_bot, team, is_test, word) VALUES (?, 'page', '/', 'youtube', 'v5', ?, 0, 1, 0, 0, 0, ?)", iso(NOW - 2 * D + t), s, word);
  await run('INSERT INTO mf_lead_touch (lead_id, created_at, visitor_id, session_id) VALUES (?, ?, ?, ?)', 'L2', iso(NOW - 2 * D + 30000), 'v5', 's6');
  const [, yt, jm, ai] = (await each(env, 'macframes?range=30d')).map((r) => r.body.totals.leads);
  assert.deepEqual([yt, jm, ai], [2, 1, 1], 'the second lead counts under /blink (its own visit) only; channels add up to YouTube');
  const h = new Headers({ 'User-Agent': 'node-test', Cookie: `${COOKIE}=${await signSession(SECRET, Math.floor(NOW / 1000) + 3600)}` });
  // Form replies: L1 by its first word (/alink, jon-mac), B2 by its utm_source (Instagram, platform only).
  for (const [id, src] of [['L1', 'youtube'], ['B2', 'instagram']]) await run("INSERT INTO b2b_leads (id, created_at, updated_at, stage, email, app_page, utm_source) VALUES (?, ?, ?, 'Applied', ?, '/', ?)", id, iso(NOW - D), iso(NOW - D), `${id}@gmail.com`, src);
  const R = await each(env, 'macframes/replies?range=30d');
  assert.deepEqual(R.map((r) => r.body.rows.map((x) => x.lead_id).sort().join(',')), ['B2,L1', 'L1', 'L1', '', 'B2'], 'replies: All / YouTube / jon-mac / jonmacai / Instagram');
  const csv = async (q) => (await (await worker.fetch(new Request(`https://jonmac.ai/dashboard/api/track2/macframes/replies.csv?range=30d${q}`, { headers: h }), env, { waitUntil() {} })).text()).trim().split('\n').length - 1;
  assert.deepEqual([await csv(''), await csv('&platform=ig'), await csv('&account=yt:jonmacai')], [2, 1, 0], 'the replies CSV takes the filter too');
});

test('Short links and Leads counts for bot-token checks (track2/links/totals) match the tabs', async () => {
  const { env } = await seed();
  const [all, yt, jm, ai, ig] = (await each(env, 'links/totals')).map((r) => r.body);
  assert.deepEqual([all.sales, yt.sales, jm.sales, ai.sales, ig.sales], [3, 2, 1, 1, 0]);
  assert.deepEqual([all.lead_people, yt.lead_people, jm.lead_people, ai.lead_people, ig.lead_people], [3, 2, 1, 1, 0]);
  assert.ok(jm.links === 1 && ai.links === 1 && yt.links < all.links, 'links per channel');
  assert.ok(!JSON.stringify(all).includes('@'), 'counts only, no emails');
});

test('Track page: every tab reads with the filters and says what counts under All only', () => {
  const tk = T.tkState({});
  const r = T.trackRoute('#track/links?acct=yt:jon-mac');
  assert.equal(T.trackPaths(r, tk).main, '/track/api/data?account=yt%3Ajon-mac');
  assert.equal(T.trackPaths(T.trackRoute('#track/leads?plat=yt'), tk).main, '/track/api/leads?platform=yt');
  assert.equal(T.trackPaths(T.trackRoute('#track/insights?plat=ig'), tk).collectors, '/track2/collectors?platform=ig');
  assert.equal(T.trackPaths(T.trackRoute('#track/competitors?plat=ig'), tk).outliers, '/track2/outliers?platform=ig');
  assert.match(T.trackPaths(T.trackRoute('#track/macframes?plat=yt'), tk).replies, /&platform=yt$/);
  assert.equal(T.trackPaths(T.trackRoute('#track/links'), tk).main, '/track/api/data', 'All: the same read as before');
  const lists = { ok: true, platforms: [{ code: 'yt', name: 'YouTube' }], accounts: [{ value: 'yt:jon-mac', platform: 'yt', account: 'jon-mac' }] };
  for (const v of ['links', 'leads', 'insights', 'competitors', 'macframes']) {
    const html = T.renderTrack({ main: {}, filters: lists }, T.trackRoute(`#track/${v}?acct=yt:jon-mac`), { tk });
    assert.ok(!/do not apply/.test(html), `${v}: the filters apply`);
    assert.match(html, /tkfnote/, `${v}: one line on what counts under All only`);
  }
  assert.match(T.renderTrack({ main: {} }, r, { tk }), /href="#track\?acct=yt%3Ajon-mac">All platforms/, 'the crumb keeps the filter');
  const ins = T.renderTrack({ main: { doc: { date: today, text: 'WHOLE BUSINESS DOC' } } }, T.trackRoute('#track/insights?plat=yt'), { tk });
  assert.ok(!ins.includes('WHOLE BUSINESS DOC') && /clear the filters to read it/.test(ins), 'the unsplit doc is not shown as filtered');
  assert.match(T.renderTrack({ main: {} }, T.trackRoute('#track/competitors?acct=yt:jon-mac'), { tk }), /does not store which of our accounts/);
});

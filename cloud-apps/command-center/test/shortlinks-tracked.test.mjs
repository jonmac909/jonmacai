// Every jonmac.ai short link is a tracked link (t_ed1892c74ff14862, src/shortlinks.js, migration 0050):
// /gemini counts on yt-200 and still goes to Skool's about page; registration refuses a link it cannot track;
// the Track health check names any untracked link. Planted faults first, then the fixed state.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { signSession, COOKIE } from '../src/auth.js';
import { createLink, upsertPiece } from '../src/trackv2.js';
import { untrackedLinks } from '../src/trackv2_api.js';
import { ensureTracked, tiedPiece } from '../src/shortlinks.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const TOKEN = 'test-link-register-token';
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
const M0050 = readFileSync(new URL('../migrations/0050_track_all_short_links.sql', import.meta.url), 'utf8');
const M0051 = readFileSync(new URL('../migrations/0051_track_ig2_link.sql', import.meta.url), 'utf8'); // /ig2, landed on main first
const M0055 = readFileSync(new URL('../migrations/0055_track_ig_account_links.sql', import.meta.url), 'utf8'); // the four extra Instagram accounts
const M0057 = readFileSync(new URL('../migrations/0057_track_igreels_link.sql', import.meta.url), 'utf8'); // /igreels, @jonmacreels
const M0063 = readFileSync(new URL('../migrations/0063_track_watchigai_link.sql', import.meta.url), 'utf8'); // /watchigai, @jonmac.ai (account-only word watch)
const GEMINI_TO = 'https://www.skool.com/jonmac/about?utm_source=youtube&utm_medium=video&utm_campaign=gemini'; // as live 12-01
const apex = { async fetch() { return new Response('apex', { status: 404 }); } };

async function go(env, path, { method = 'GET', body, jon, bearer } = {}) {
  const h = new Headers({ 'User-Agent': UA });
  if (jon) { h.set('Cookie', `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`); h.set('X-CC', '1'); }
  if (bearer) h.set('Authorization', `Bearer ${bearer}`);
  if (body !== undefined) h.set('Content-Type', 'application/json');
  const waits = [];
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' }), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const api = async (env, path) => (await go(env, `/dashboard/api/track2${path}`, { jon: true })).json();
const health = async (env) => (await api(env, '/insights')).health;

// The live shape: the gemini video piece (yt-200) and the registered word gemini.
async function live() {
  const db = sqliteD1();
  const piece = await upsertPiece(db, { platform: 'youtube', external_id: 'U-QdgZM8RaA', title: 'Google AI Pro vs Ultra: Which One Is Actually Worth It?' });
  await createLink(db, piece.id, 'https://www.skool.com/jonmac/about');
  await db.prepare('INSERT INTO skool_words (word, title, youtube_url, created_at) VALUES (?, ?, ?, ?)').bind('gemini', 'google-ai-pro-is-suddenly-too-good-to-ignore', null, '2026-11-30T00:00:00Z').run();
  return { db, piece, env: { DB: db, SESSION_SECRET: SECRET, LINK_REGISTER_TOKEN: TOKEN, APEX: apex } };
}

test('planted: before migration 0050, /gemini is untracked (no Track click on yt-200) and the health check names it', async () => {
  const { env, piece } = await live();
  const r = await go(env, '/gemini');
  assert.equal(r.status, 302);
  assert.equal((await api(env, `/pieces/${piece.id}?range=all`)).funnel.clicks, 0);
  const h = await health(env);
  assert.ok(h.untracked_slugs.includes('gemini'));
  assert.ok(h.untracked_slugs.includes('skool')); // /skool has no piece yet
  assert.ok(h.untracked_links >= 6 + 6 + 6); // neon, google and gemini variants, social bio links
});

test('/gemini logs a Track click for yt-200 and 302s to https://www.skool.com/jonmac/about exactly as before (migration 0050)', async () => {
  const { db, env, piece } = await live();
  db.sqlite.exec(M0050);
  assert.equal((await tiedPiece(db, 'gemini', 'yt')).id, piece.id);
  assert.equal(piece.short_code, null); // upsertPiece row before createLink; the stored row has it
  assert.equal((await db.prepare('SELECT short_code FROM tr_pieces WHERE id = ?').bind(piece.id).first()).short_code, `yt-${piece.id}`);
  const r = await go(env, '/gemini');
  assert.equal(r.status, 302);
  const to = new URL(r.headers.get('Location'));
  assert.equal(to.origin + to.pathname, 'https://www.skool.com/jonmac/about');
  assert.equal(to.href, GEMINI_TO);
  assert.equal((await db.prepare("SELECT COUNT(*) n FROM skool_clicks WHERE slug = 'gemini'").first()).n, 1);
  const view = await api(env, `/pieces/${piece.id}?range=all`);
  assert.equal(view.funnel.clicks, 1); // the click counts on yt-200 in Track
  const yt = await api(env, '/platforms/yt?range=all');
  assert.equal(yt.pieces.find((p) => p.id === piece.id).clicks, 1);
  assert.equal((await go(env, '/gemini?qc=1')).headers.get('Location'), GEMINI_TO); // QC check: same place, not counted
  assert.equal((await api(env, `/pieces/${piece.id}?range=all`)).funnel.clicks, 1);
});

test('migration 0050 ties every built-in and registered link, /skool logs a Track click, and running it twice changes nothing', async () => {
  const { db, env } = await live();
  db.sqlite.exec(M0050); db.sqlite.exec(M0051); db.sqlite.exec(M0055); db.sqlite.exec(M0057); db.sqlite.exec(M0063);
  const count = async () => (await db.prepare('SELECT (SELECT COUNT(*) FROM tr_pieces) p, (SELECT COUNT(*) FROM tr_slug_pieces) s').first());
  const once = await count();
  db.sqlite.exec(M0050); db.sqlite.exec(M0051); db.sqlite.exec(M0055); db.sqlite.exec(M0057); db.sqlite.exec(M0063);
  assert.deepEqual(await count(), once);
  assert.deepEqual(await untrackedLinks(db), []);
  assert.equal((await health(env)).untracked_links, 0);
  const neonx = await tiedPiece(db, 'neonx', 'x');
  assert.equal(neonx.external_id, 'link:neonx');
  assert.equal(neonx.title, 'jonmac.ai/neonx');
  const r = await go(env, '/skool');
  assert.equal(r.headers.get('Location'), 'https://www.skool.com/jonmac/about?utm_source=jonmacai&utm_medium=website&utm_campaign=skool'); // unchanged
  const sk = await db.prepare("SELECT id FROM tr_pieces WHERE platform = 'web' AND external_id = 'skool'").first();
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM tr_clicks WHERE piece_id = ?').bind(sk.id).first()).n, 1);
  assert.match(r.headers.get('Set-Cookie') || '', /jm_vid=[0-9a-f]{32}/);
});

test('/skool without its piece (before 0050) still forwards to the same place, just untracked', async () => {
  const db = sqliteD1();
  const r = await go({ DB: db }, '/skool?utm_source=ig');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), 'https://www.skool.com/jonmac/about?utm_source=ig&utm_medium=website&utm_campaign=skool');
  assert.equal((await db.prepare('SELECT COUNT(*) n FROM tr_clicks').first()).n, 0);
});

test('planted: a link written with no tie is flagged by the health check the same day; tying it clears the flag', async () => {
  const { db, env } = await live();
  db.sqlite.exec(M0050); db.sqlite.exec(M0055); db.sqlite.exec(M0057); db.sqlite.exec(M0063);
  await db.prepare('INSERT INTO skool_links (slug, title, youtube_url, created_at, capture) VALUES (?, ?, ?, ?, 1)').bind('sneaky', 'Untracked video', null, new Date().toISOString()).run();
  let h = await health(env);
  assert.equal(h.untracked_links, 1);
  assert.deepEqual(h.untracked_slugs, ['sneaky']);
  assert.equal(h.untracked_check, null);
  await ensureTracked(db, { slug: 'sneaky', code: 'yt', title: 'Untracked video' });
  h = await health(env);
  assert.equal(h.untracked_links, 0);
});

test('planted: registration refuses a word or link it cannot track; with tracking, all its links are tied', async () => {
  // Fault: the tie table is missing, so nothing can be tracked. Both registration paths refuse and write nothing.
  const bad = await live();
  bad.db.sqlite.exec('DROP TABLE tr_slug_pieces');
  const w = await go(bad.env, '/track/api/words', { method: 'POST', bearer: TOKEN, body: { word: 'astra', title: 'Astra video', youtube_url: 'https://youtu.be/AAAAAAAAAAA' } });
  assert.equal(w.status, 500);
  assert.match((await w.json()).error, /Not made: .*Track piece/);
  assert.equal((await bad.db.prepare("SELECT COUNT(*) n FROM skool_words WHERE word = 'astra'").first()).n, 0);
  const l = await go(bad.env, '/track/api/links', { method: 'POST', jon: true, body: { slug: 'new-video', title: 'New video', youtube_url: 'https://youtu.be/BBBBBBBBBBB' } });
  assert.equal(l.status, 500);
  assert.equal((await bad.db.prepare("SELECT COUNT(*) n FROM skool_links WHERE slug = 'new-video'").first()).n, 0);
  // Fixed: the same calls succeed and every new link is tied on its own platform.
  const { db, env } = await live();
  const w2 = await go(env, '/track/api/words', { method: 'POST', bearer: TOKEN, body: { word: 'astra', title: 'Astra video', youtube_url: 'https://youtu.be/AAAAAAAAAAA' } });
  assert.equal(w2.status, 201);
  assert.equal((await tiedPiece(db, 'astra', 'yt')).external_id, 'AAAAAAAAAAA'); // the video's own piece
  for (const [slug, code] of [['astrax', 'x'], ['astrali', 'li'], ['astrafb', 'fb'], ['astraig', 'ig'], ['astratt', 'tt']]) {
    assert.equal((await tiedPiece(db, slug, code))?.external_id, `link:${slug}`);
  }
  const l2 = await go(env, '/track/api/links', { method: 'POST', jon: true, body: { slug: 'new-video', title: 'New video', youtube_url: 'https://youtu.be/BBBBBBBBBBB' } });
  assert.equal(l2.status, 201);
  assert.equal((await tiedPiece(db, 'new-video', 'yt')).external_id, 'BBBBBBBBBBB');
  // A slug already tied on another platform is a clear 409, not a 500.
  await db.prepare("INSERT INTO tr_slug_pieces (slug, piece_id, created_at) SELECT 'tied-elsewhere', id, 'x' FROM tr_pieces WHERE external_id = 'link:astrax'").run();
  const l3 = await go(env, '/track/api/links', { method: 'POST', jon: true, body: { slug: 'tied-elsewhere', title: 'Other' } });
  assert.equal(l3.status, 409);
  assert.match((await l3.json()).error, /another platform/);
  const untracked = await untrackedLinks(db);
  for (const s of ['astra', 'astrax', 'astrali', 'astrafb', 'astraig', 'astratt', 'new-video']) assert.ok(!untracked.includes(s), s);
});

test('a real post that names a link wins over the link-named piece (IG caption), so tying never hides a reel', async () => {
  const { db, env } = await live();
  db.sqlite.exec(M0050);
  await db.prepare("INSERT INTO skool_words (word, title, youtube_url, created_at) VALUES ('motion', 'Motion reel', NULL, 'x')").run();
  await ensureTracked(db, { slug: 'motionig', code: 'ig' });
  const reel = await upsertPiece(db, { platform: 'instagram', external_id: '999', title: 'Grab it at jonmac.ai/motionig' });
  assert.equal((await go(env, '/motionig')).status, 302);
  const ig = await api(env, '/platforms/ig?range=all');
  assert.equal(ig.pieces.find((p) => p.id === reel.id).clicks, 1);
  assert.equal(ig.pieces.find((p) => p.title === 'jonmac.ai/motionig').clicks, 0);
});

// A DB that fails the queries matching `bad`: 'read' = the query rejects, 'sync' = prepare itself throws.
const failing = (db, bad, how = 'read') => Object.assign(Object.create(db), { prepare(sql) {
  if (!bad.test(sql)) return db.prepare(sql);
  if (how === 'sync') throw new Error('D1 down (planted)');
  const fail = async () => { throw new Error('D1 down (planted)'); };
  const st = { bind: () => st, first: fail, all: fail, run: fail, raw: fail };
  return st;
} });

test('planted: a real GET /gemini still 302s to Skool when the skool_words read fails (was a 404)', async () => {
  const { db } = await live();
  db.sqlite.exec(M0050);
  const env = { DB: failing(db, /FROM skool_words|FROM skool_links/), APEX: apex };
  const r = await go(env, '/gemini');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), GEMINI_TO);
  assert.equal((await go(env, '/gemini', { method: 'HEAD' })).status, 302);
});

test('planted: a real GET /gemini still 302s when click logging throws (sync and async)', async () => {
  for (const how of ['sync', 'read']) {
    const { db } = await live();
    db.sqlite.exec(M0050);
    const env = { DB: failing(db, /INSERT INTO (skool_clicks|tr_clicks)/, how), APEX: apex };
    const r = await go(env, '/gemini');
    assert.equal(r.status, 302, how);
    assert.equal(r.headers.get('Location'), GEMINI_TO, how);
  }
});

// 0051 (/ig2) landed on main before 0050: either order, with or without a real reel, ends with /ig and /ig2 both tracked,
// one Instagram link piece per account, nothing flagged, and a re-run changes nothing.
test('0050 and 0051 in either order: /ig and /ig2 both tracked, one IG row per account, nothing untracked', async () => {
  for (const order of [[M0050, M0051, M0055, M0057, M0063], [M0051, M0050, M0055, M0057, M0063]]) for (const reel of [false, true]) {
    const how = `${order[0] === M0050 ? '0050 then 0051' : '0051 then 0050'}${reel ? ', with a real reel' : ''}`;
    const { db, env } = await live();
    if (reel) await db.prepare("INSERT INTO tr_pieces (platform, external_id, title, url, tags, created_at, updated_at) VALUES ('ig', '18120333755327632', 'A reel', 'https://www.instagram.com/reel/x/', '{}', 'x', 'x')").run();
    for (const m of order) db.sqlite.exec(m);
    const snap = async () => (await db.prepare("SELECT s.slug, p.external_id FROM tr_slug_pieces s JOIN tr_pieces p ON p.id = s.piece_id WHERE s.slug IN ('ig', 'ig2') ORDER BY s.slug").all()).results.map((t) => [t.slug, t.external_id]);
    assert.deepEqual(await snap(), [['ig', 'link:ig'], ['ig2', 'link:ig2']], how);
    const n = (await db.prepare("SELECT COUNT(*) n FROM tr_pieces WHERE platform = 'ig' AND external_id IN ('link:ig', 'link:ig2')").first()).n;
    assert.equal(n, 2, `${how}: one piece per account`);
    const count = async () => (await db.prepare('SELECT (SELECT COUNT(*) FROM tr_pieces) p, (SELECT COUNT(*) FROM tr_slug_pieces) s').first());
    const once = await count();
    for (const m of order) db.sqlite.exec(m);
    assert.deepEqual(await count(), once, `${how}: re-run changes nothing`);
    assert.deepEqual(await untrackedLinks(db), [], how);
    assert.equal((await health(env)).untracked_links, 0, how);
    const plat = await api(env, '/platforms/ig?range=7d');
    const titles = plat.pieces.map((p) => p.title);
    assert.equal(titles.filter((t) => t.startsWith('@jonmacbiz')).length, 1, `${how}: one @jonmacbiz row`);
    assert.equal(titles.filter((t) => t.startsWith('@jonmacofficial')).length, 1, `${how}: one @jonmacofficial row`);
  }
});

test('planted: without 0050 or 0051 the health check flags /ig2; the guard never refuses or re-ties /ig2 once tied', async () => {
  const { db, env } = await live();
  assert.ok((await health(env)).untracked_slugs.includes('ig2'));
  db.sqlite.exec(M0050); db.sqlite.exec(M0051);
  const before = await tiedPiece(db, 'ig2', 'ig');
  const again = await ensureTracked(db, { slug: 'ig2', code: 'ig', title: 'ig2' });
  assert.equal(again.id, before.id);
});

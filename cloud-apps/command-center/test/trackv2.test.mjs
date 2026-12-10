import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { attributeSale, createLink, pieceByCode, upsertPiece } from '../src/trackv2.js';
import { untrackedLinks } from '../src/trackv2_api.js';
import { readFileSync } from 'node:fs';
import { RESERVED } from '../src/skoolroutes.js';
import { sqliteD1 } from './sqlited1.mjs';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
async function visit(env, path, headers = {}) {
  const waits = [];
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { redirect: 'manual', headers: { 'User-Agent': UA, ...headers } }), env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
async function withLink() {
  const db = sqliteD1();
  const piece = await upsertPiece(db, { platform: 'youtube', external_id: 'abcdefghijk', title: 'My video', tags: { topic: 'ai' } });
  const link = await createLink(db, piece.id, 'https://www.skool.com/jonmac/about?ref=1');
  return { db, env: { DB: db }, piece, link };
}

test('upsertPiece makes a new platform row the first time and keeps one piece per external id', async () => {
  const db = sqliteD1();
  const a = await upsertPiece(db, { platform: 'Bluesky', external_id: 'p1', title: 'One' });
  const b = await upsertPiece(db, { platform: 'bluesky', external_id: 'p1', title: 'One edited' });
  assert.equal(a.id, b.id);
  assert.equal(b.title, 'One edited');
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM tr_platforms WHERE code = 'bluesky'").first()).n, 1);
  const { code } = await createLink(db, a.id, 'https://jonmac.ai/skool');
  assert.equal(code, `bluesky-${a.id}`);
  assert.equal((await pieceByCode(db, code)).id, a.id);
  await assert.rejects(createLink(db, a.id, 'javascript:alert(1)'));
  await assert.rejects(createLink(db, a.id, 'http://evil.example/'));
});

test('/go/<code> redirects 302 with UTM tags, logs the click and sets the jm_vid cookie', async () => {
  const { db, env, piece, link } = await withLink();
  assert.equal(link.path, `/go/yt-${piece.id}`);
  const r = await visit(env, link.path, { Referer: 'https://www.youtube.com/watch?v=abcdefghijk' });
  assert.equal(r.status, 302);
  const to = new URL(r.headers.get('Location'));
  assert.equal(to.origin + to.pathname, 'https://www.skool.com/jonmac/plans');
  assert.equal(to.searchParams.get('ref'), '1');
  assert.equal(to.searchParams.get('utm_source'), 'yt');
  assert.equal(to.searchParams.get('utm_medium'), 'social');
  assert.equal(to.searchParams.get('utm_campaign'), String(piece.id));
  const cookie = r.headers.get('Set-Cookie') || '';
  const vid = /jm_vid=([0-9a-f]{32})/.exec(cookie)?.[1];
  assert.ok(vid, cookie);
  for (const part of ['Max-Age=31536000', 'Domain=.jonmac.ai', 'Secure', 'SameSite=Lax']) assert.ok(cookie.includes(part), part);
  const rows = (await db.prepare('SELECT * FROM tr_clicks').all()).results;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].piece_id, piece.id);
  assert.equal(rows[0].platform, 'yt');
  assert.equal(rows[0].visitor_id, vid);
  assert.equal(rows[0].referrer, 'www.youtube.com/watch');
  // A returning visitor keeps their id and gets no new cookie.
  const r2 = await visit(env, link.path, { Cookie: `jm_vid=${vid}` });
  assert.equal(r2.status, 302);
  assert.equal(r2.headers.get('Set-Cookie'), null);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks WHERE visitor_id = ?').bind(vid).first()).n, 2);
});

test('/go bots and ?qc=1 still redirect but are not logged', async () => {
  const { db, env, link } = await withLink();
  const bot = await visit(env, link.path, { 'User-Agent': 'facebookexternalhit/1.1' });
  assert.equal(bot.status, 302);
  assert.equal((await visit(env, `${link.path}?qc=1`)).status, 302);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks').first()).n, 0);
});

test('/go open-redirect attempts and unknown links answer 404 and never redirect', async () => {
  const { db, env, piece } = await withLink();
  db.sqlite.exec(`INSERT INTO tr_pieces (platform, external_id, short_code, target_url, created_at, updated_at)
    VALUES ('ig', 'bad', 'ig-999', 'javascript:alert(1)', 'x', 'x')`); // a bad stored target is refused too
  for (const p of ['/go/yt-424242', '/go/https://evil.example', '/go//evil.example', `/go/yt-${piece.id}?to=https://evil.example`.replace(`yt-${piece.id}`, 'zz-1'),
    '/go/ig-999', '/go/', '/go/yt-0', '/go/yt-1/https://evil.example']) {
    const r = await visit(env, p);
    assert.equal(r.status, 404, p);
    assert.equal(r.headers.get('Location'), null, p);
  }
  // A real link ignores any target in the query string.
  const ok = await visit(env, `/go/yt-${piece.id}?to=https://evil.example&url=https://evil.example`);
  assert.equal(new URL(ok.headers.get('Location')).hostname, 'www.skool.com');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks').first()).n, 1);
});

const SALE_AT = '2026-11-29T18:00:00Z';
const daysBefore = (d) => new Date(Date.parse(SALE_AT) - d * 864e5).toISOString();

test('attribution: last click by visitor id within 30 days wins; a 31-day-old click is ignored', () => {
  const clicks = [
    { id: 1, at: daysBefore(31), piece_id: 10, visitor_id: 'v1' },
    { id: 2, at: daysBefore(20), piece_id: 11, visitor_id: 'v1' },
    { id: 3, at: daysBefore(2), piece_id: 12, visitor_id: 'v1' },
    { id: 4, at: daysBefore(1), piece_id: 13, visitor_id: 'v2' },
    { id: 5, at: '2026-11-30T00:00:00Z', piece_id: 14, visitor_id: 'v1' }, // after the sale
  ];
  assert.deepEqual(attributeSale({ at: SALE_AT, visitor_id: 'v1' }, clicks), { piece_id: 12, click_id: 3, by: 'visitor', source: null, flagged: false });
  const old = attributeSale({ at: SALE_AT, visitor_id: 'v1' }, [clicks[0]]);
  assert.equal(old.piece_id, null);
  assert.equal(old.source, 'No source');
});

test('attribution falls back to email, then IG handle', () => {
  const clicks = [
    { id: 1, at: daysBefore(5), piece_id: 20, visitor_id: 'a', email: 'Jo@Example.com' },
    { id: 2, at: daysBefore(3), piece_id: 21, visitor_id: 'b', ig_handle: 'jo_ig' },
  ];
  assert.equal(attributeSale({ at: SALE_AT, visitor_id: 'zzz', email: 'jo@example.com', ig_handle: '@JO_IG' }, clicks).by, 'email');
  const ig = attributeSale({ at: SALE_AT, email: 'other@example.com', ig_handle: '@JO_IG' }, clicks);
  assert.equal(ig.by, 'ig');
  assert.equal(ig.piece_id, 21);
});

test('attribution: an unmatched sale is "No source" and flagged', () => {
  const r = attributeSale({ at: SALE_AT, visitor_id: 'nobody', email: 'x@example.com' }, [{ id: 1, at: daysBefore(1), piece_id: 1, visitor_id: 'v1' }]);
  assert.deepEqual(r, { piece_id: null, click_id: null, by: null, source: 'No source', flagged: true });
  assert.equal(attributeSale({ at: SALE_AT }, []).flagged, true);
});

test('/hq redirects 302 to the AgentHQ DFY checkout as stored, logs the click and sets the jm_vid cookie (migration 0048)', async () => {
  const db = sqliteD1();
  const piece = await db.prepare("SELECT * FROM tr_pieces WHERE platform = 'web' AND external_id = 'hq'").first();
  assert.equal(piece?.title, 'AgentHQ DFY checkout');
  assert.equal(piece.short_code, `web-${piece.id}`);
  const r = await visit({ DB: db }, '/hq');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), 'https://commas.com/checkout/Jo162cXE9TkXDM');
  const vid = /jm_vid=([0-9a-f]{32})/.exec(r.headers.get('Set-Cookie') || '')?.[1];
  assert.ok(vid);
  const rows = (await db.prepare('SELECT * FROM tr_clicks').all()).results;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].piece_id, piece.id);
  assert.equal(rows[0].platform, 'web');
  assert.equal(rows[0].visitor_id, vid);
  // /go/web-<id> still adds UTM tags as before.
  const go = new URL((await visit({ DB: db }, `/go/web-${piece.id}`)).headers.get('Location'));
  assert.equal(go.searchParams.get('utm_source'), 'web');
});

test('planted: the hq* route keeps /hq?query, passes every other path under /hq to the main site untouched, and reserves hq', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.equal(cfg.split('"pattern": "jonmac.ai/hq').length - 1, 1);
  assert.ok(cfg.includes('"pattern": "jonmac.ai/hq*"')); // an exact route misses /hq?fbclid=1
  assert.ok(RESERVED.has('hq'));
  const db = sqliteD1(), seen = [];
  const APEX = { fetch: async (req) => { seen.push(new URL(req.url).pathname + new URL(req.url).search); return new Response('site', { status: 418 }); } };
  for (const p of ['/hq?fbclid=1', '/hq?utm_source=x&utm_medium=y']) {
    const r = await visit({ DB: db, APEX }, p);
    assert.equal(r.status, 302, p);
    assert.equal(r.headers.get('Location'), 'https://commas.com/checkout/Jo162cXE9TkXDM');
  }
  const others = ['/hqfoo', '/hqfoo?a=1', '/hq/', '/hq/x', '/HQ', '/hq.txt'];
  for (const p of others) assert.equal((await visit({ DB: db, APEX }, p)).status, 418, p);
  assert.deepEqual(seen, others);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks').first()).n, 2);
});

test('planted: /hq answers 404 when the stored target is not commas.com', async () => {
  const db = sqliteD1();
  for (const bad of ['https://evil.example/checkout/Jo162cXE9TkXDM', 'https://commas.com.evil.example/x', 'https://www.commas.com/checkout/x']) {
    db.sqlite.prepare("UPDATE tr_pieces SET target_url = ? WHERE platform = 'web' AND external_id = 'hq'").run(bad);
    assert.equal((await visit({ DB: db }, '/hq')).status, 404, bad);
  }
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks').first()).n, 0);
});

test('planted: /agenthq redirects 302 to the AgentHQ checkout and counts on its own piece, never on /hq (migration 0054, re-runnable)', async () => {
  const db = sqliteD1();
  const read = async () => (await db.prepare("SELECT * FROM tr_pieces WHERE platform = 'web' ORDER BY id").all()).results;
  const before = await read();
  db.sqlite.exec(readFileSync(new URL('../migrations/0054_track_agenthq_link.sql', import.meta.url), 'utf8'));
  assert.deepEqual(await read(), before);
  const piece = before.find((p) => p.external_id === 'agenthq');
  assert.deepEqual([piece?.title, piece?.url, piece?.short_code], ['AgentHQ DFY checkout (/agenthq)', 'https://jonmac.ai/agenthq', `web-${piece?.id}`]);
  const r = await visit({ DB: db }, '/agenthq');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), 'https://commas.com/checkout/Jo162cXE9TkXDM');
  const vid = /jm_vid=([0-9a-f]{32})/.exec(r.headers.get('Set-Cookie') || '')?.[1];
  assert.ok(vid);
  const rows = (await db.prepare('SELECT * FROM tr_clicks').all()).results;
  assert.deepEqual(rows.map((c) => [c.piece_id, c.platform, c.visitor_id]), [[piece.id, 'web', vid]]);
  await visit({ DB: db }, '/agenthq?qc=1');
  await visit({ DB: db }, '/agenthq', { 'User-Agent': 'curl/8.4.0' });
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks').first()).n, 1);
  assert.ok(!(await untrackedLinks(db)).includes('agenthq'));
  db.sqlite.prepare("UPDATE tr_pieces SET target_url = NULL WHERE external_id = 'agenthq'").run();
  assert.ok((await untrackedLinks(db)).includes('agenthq')); // the health check names it when it breaks
});

test('planted: the agenthq* route keeps /agenthq?query, passes every other path under it to the main site, reserves agenthq, commas.com only', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.equal(cfg.split('"pattern": "jonmac.ai/agenthq').length - 1, 1);
  assert.ok(cfg.includes('"pattern": "jonmac.ai/agenthq*"'));
  assert.ok(RESERVED.has('agenthq'));
  const db = sqliteD1(), seen = [];
  const APEX = { fetch: async (req) => { seen.push(new URL(req.url).pathname + new URL(req.url).search); return new Response('site', { status: 418 }); } };
  const r = await visit({ DB: db, APEX }, '/agenthq?fbclid=1');
  assert.equal(r.headers.get('Location'), 'https://commas.com/checkout/Jo162cXE9TkXDM');
  const others = ['/agenthqfoo', '/agenthqfoo?a=1', '/agenthq/', '/agenthq/x', '/AgentHQ', '/agenthq.txt'];
  for (const p of others) assert.equal((await visit({ DB: db, APEX }, p)).status, 418, p);
  assert.deepEqual(seen, others);
  for (const bad of ['https://evil.example/checkout/Jo162cXE9TkXDM', 'https://commas.com.evil.example/x', 'https://www.commas.com/checkout/x']) {
    db.sqlite.prepare("UPDATE tr_pieces SET target_url = ? WHERE platform = 'web' AND external_id = 'agenthq'").run(bad);
    assert.equal((await visit({ DB: db }, '/agenthq')).status, 404, bad);
  }
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks').first()).n, 1);
});

test('planted: /chat redirects 302 to the WhatsApp chat exactly as stored and counts on its own piece, never on /hq (migration 0056, re-runnable)', async () => {
  const db = sqliteD1();
  const read = async () => (await db.prepare("SELECT * FROM tr_pieces WHERE platform = 'web' ORDER BY id").all()).results;
  const before = await read();
  db.sqlite.exec(readFileSync(new URL('../migrations/0056_track_chat_link.sql', import.meta.url), 'utf8'));
  assert.deepEqual(await read(), before);
  const piece = before.find((p) => p.external_id === 'chat');
  assert.deepEqual([piece?.title, piece?.url, piece?.short_code], ['WhatsApp chat, Skool DM link (/chat)', 'https://jonmac.ai/chat', `web-${piece?.id}`]);
  const r = await visit({ DB: db }, '/chat');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), 'https://wa.me/message/WGO3T6NOHCTHM1');
  const vid = /jm_vid=([0-9a-f]{32})/.exec(r.headers.get('Set-Cookie') || '')?.[1];
  assert.ok(vid);
  const rows = (await db.prepare('SELECT * FROM tr_clicks').all()).results;
  assert.deepEqual(rows.map((c) => [c.piece_id, c.platform, c.visitor_id]), [[piece.id, 'web', vid]]);
  await visit({ DB: db }, '/chat?qc=1');
  await visit({ DB: db }, '/chat', { 'User-Agent': 'WhatsApp/2.24.20.89 A' }); // link preview
  await visit({ DB: db }, '/chat', { 'User-Agent': 'curl/8.4.0' });
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks').first()).n, 1);
  assert.ok(!(await untrackedLinks(db)).includes('chat'));
  db.sqlite.prepare("UPDATE tr_pieces SET target_url = NULL WHERE external_id = 'chat'").run();
  assert.ok((await untrackedLinks(db)).includes('chat')); // the health check names it when it breaks
});

test('planted: the chat* route keeps /chat?query, passes every other path under it to the main site, reserves chat, wa.me only', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.equal(cfg.split('"pattern": "jonmac.ai/chat*"').length - 1, 1); // exactly one chat* route; word routes like chatgpt* are separate
  assert.ok(cfg.includes('"pattern": "jonmac.ai/chat*"'));
  assert.ok(RESERVED.has('chat'));
  const db = sqliteD1(), seen = [];
  const APEX = { fetch: async (req) => { seen.push(new URL(req.url).pathname + new URL(req.url).search); return new Response('site', { status: 418 }); } };
  const r = await visit({ DB: db, APEX }, '/chat?utm_source=skool');
  assert.equal(r.headers.get('Location'), 'https://wa.me/message/WGO3T6NOHCTHM1');
  const others = ['/chatgpt', '/chatgpt?a=1', '/chat-foo', '/chat/', '/chat/x', '/Chat', '/chat.txt'];
  for (const p of others) assert.equal((await visit({ DB: db, APEX }, p)).status, 418, p);
  assert.deepEqual(seen, others);
  for (const bad of ['https://evil.example/message/WGO3T6NOHCTHM1', 'https://wa.me.evil.example/x', 'https://api.whatsapp.com/message/x']) {
    db.sqlite.prepare("UPDATE tr_pieces SET target_url = ? WHERE platform = 'web' AND external_id = 'chat'").run(bad);
    assert.equal((await visit({ DB: db }, '/chat')).status, 404, bad);
  }
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks').first()).n, 1);
});

test('planted: /threads redirects 302 to Skool as stored, logs one click, sets jm_vid, exact path only, Skool host only (migration 0049)', async () => {
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.ok(cfg.includes('"pattern": "jonmac.ai/threads*"')); // an exact route misses /threads?fbclid=1
  assert.ok(RESERVED.has('threads'));
  const db = sqliteD1();
  const piece = await db.prepare("SELECT * FROM tr_pieces WHERE platform = 'th' AND external_id = 'bio'").first();
  assert.equal(piece?.title, 'Threads bio');
  assert.equal((await db.prepare("SELECT name FROM tr_platforms WHERE code = 'th'").first())?.name, 'Threads');
  const r = await visit({ DB: db }, '/threads');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('Location'), 'https://www.skool.com/jonmac');
  const vid = /jm_vid=([0-9a-f]{32})/.exec(r.headers.get('Set-Cookie') || '')?.[1];
  assert.ok(vid);
  const rows = (await db.prepare('SELECT * FROM tr_clicks').all()).results;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].piece_id, piece.id);
  assert.equal(rows[0].platform, 'th');
  assert.equal(rows[0].visitor_id, vid);
  const fb = await visit({ DB: db }, '/threads?fbclid=abc');
  assert.equal(fb.status, 302);
  assert.equal(fb.headers.get('Location'), 'https://www.skool.com/jonmac');
  // Same as /hq: no APEX, so every other path under the route is a 404; with APEX it goes to the main site untouched.
  for (const p of ['/threadsx', '/threads/', '/threads/x', '/THREADS']) assert.equal((await visit({ DB: db }, p)).status, 404, p);
  const seen = [];
  const APEX = { fetch: async (req) => { seen.push(new URL(req.url).pathname); return new Response('site', { status: 418 }); } };
  for (const p of ['/threadsx', '/threads/']) assert.equal((await visit({ DB: db, APEX }, p)).status, 418, p);
  assert.deepEqual(seen, ['/threadsx', '/threads/']);
  for (const bad of ['https://evil.example/jonmac', 'https://www.skool.com.evil.example/jonmac', 'http://www.skool.com/jonmac', 'https://app.skool.com/jonmac']) {
    db.sqlite.prepare("UPDATE tr_pieces SET target_url = ? WHERE platform = 'th' AND external_id = 'bio'").run(bad);
    assert.equal((await visit({ DB: db }, '/threads')).status, 404, bad);
  }
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM tr_clicks').first()).n, 2);
});

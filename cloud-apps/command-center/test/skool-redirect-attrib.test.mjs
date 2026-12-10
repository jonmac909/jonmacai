// Per-buyer Skool attribution (Jon 2026-12-06): a word link (jonmac.ai/neon) and a /go/ link set the same 1-year jm_vid cookie,
// log Cloudflare's city, and an optional ?ig=<handle> ties the visitor to an IG handle. ig never goes on to Skool; no email gate.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { createLink, upsertPiece } from '../src/trackv2.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148';
async function visit(env, path, { method = 'GET', headers = {}, cf = { city: 'Austin', country: 'US' } } = {}) {
  const req = new Request(`https://jonmac.ai${path}`, { method, redirect: 'manual', headers: { 'User-Agent': UA, ...headers } });
  Object.defineProperty(req, 'cf', { value: cf }); // what Cloudflare adds to every request
  const waits = [];
  const r = await worker.fetch(req, env, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const vidOf = (r) => /jm_vid=([0-9a-f]{32})/.exec(r.headers.get('Set-Cookie') || '')?.[1];
const rows = async (db, sql) => (await db.prepare(sql).all()).results;
// The database as it is before migration 0059: no visitor_id/city on skool_clicks, no city on tr_clicks.
function oldDb() {
  const db = sqliteD1();
  db.sqlite.exec('DROP INDEX skool_clicks_vid; ALTER TABLE skool_clicks DROP COLUMN visitor_id; ALTER TABLE skool_clicks DROP COLUMN city; ALTER TABLE tr_clicks DROP COLUMN city;');
  return db;
}

test('word link: sets jm_vid, logs visitor and city, saves ?ig= and never forwards it', async () => {
  const db = sqliteD1();
  const r = await visit({ DB: db }, '/neon?ig=@Fan_IG');
  assert.equal(r.status, 302);
  const to = new URL(r.headers.get('Location'));
  assert.equal(to.origin + to.pathname, 'https://www.skool.com/jonmac/about');
  assert.deepEqual(Object.fromEntries(to.searchParams), { utm_source: 'youtube', utm_medium: 'video', utm_campaign: 'neon' }); // no ig
  const cookie = r.headers.get('Set-Cookie') || '';
  const vid = vidOf(r);
  assert.ok(vid, cookie);
  for (const part of ['Max-Age=31536000', 'Domain=.jonmac.ai', 'Path=/', 'Secure', 'HttpOnly', 'SameSite=Lax']) assert.ok(cookie.includes(part), part);
  const c = await rows(db, 'SELECT slug, visitor_id, city, country FROM skool_clicks');
  assert.deepEqual(c, [{ slug: 'neon', visitor_id: vid, city: 'Austin', country: 'US' }]);
  assert.deepEqual(await rows(db, 'SELECT visitor_id, ig_handle, email FROM tr_visitors'), [{ visitor_id: vid, ig_handle: 'fan_ig', email: null }]);

  // Returning visitor: same id, no new cookie; an instagram.com link also works and replaces the handle.
  const r2 = await visit({ DB: db }, '/neonig?ig=https://www.instagram.com/Other.Fan/', { headers: { Cookie: `jm_vid=${vid}` } });
  assert.equal(r2.headers.get('Set-Cookie'), null);
  assert.ok(!r2.headers.get('Location').includes('ig='));
  assert.equal((await rows(db, "SELECT visitor_id FROM skool_clicks WHERE slug = 'neonig'"))[0].visitor_id, vid);
  assert.deepEqual(await rows(db, 'SELECT ig_handle FROM tr_visitors'), [{ ig_handle: 'other.fan' }]);
});

test('word link: bad ?ig=, HEAD, ?qc and bots log nothing extra; a bio link still gets the cookie', async () => {
  const db = sqliteD1();
  await visit({ DB: db }, '/neon?ig=' + encodeURIComponent('<script>x</script>'));
  assert.equal((await rows(db, 'SELECT * FROM tr_visitors')).length, 0);
  const h = await visit({ DB: db }, '/neon?ig=fan', { method: 'HEAD' });
  assert.ok(vidOf(h), 'HEAD sets the cookie too');
  await visit({ DB: db }, '/neon?qc=1&ig=fan');
  await visit({ DB: db }, '/neon?ig=fan', { headers: { 'User-Agent': 'Googlebot/2.1' } });
  assert.equal((await rows(db, 'SELECT * FROM skool_clicks')).length, 1);
  assert.equal((await rows(db, 'SELECT * FROM tr_visitors')).length, 0);
  const bio = await visit({ DB: db }, '/ig', { cf: {} });
  assert.ok(vidOf(bio));
  assert.equal((await rows(db, "SELECT city FROM skool_clicks WHERE slug = 'ig'"))[0].city, null); // no cf.city: NULL
});

test('word link before migration 0059: the click is still logged with the old columns', async () => {
  const db = oldDb();
  const r = await visit({ DB: db }, '/neon');
  assert.equal(r.status, 302);
  assert.ok(vidOf(r));
  assert.deepEqual(await rows(db, 'SELECT slug, country FROM skool_clicks'), [{ slug: 'neon', country: 'US' }]);
});

async function withLink(db) {
  const piece = await upsertPiece(db, { platform: 'youtube', external_id: 'abcdefghijk', title: 'My video' });
  const link = await createLink(db, piece.id, 'https://www.skool.com/jonmac/about?ref=1');
  return { piece, link };
}

test('/go/: sets jm_vid, logs city, saves ?ig= and never forwards it', async () => {
  const db = sqliteD1();
  const { piece, link } = await withLink(db);
  const r = await visit({ DB: db }, `${link.path}?ig=@Fan_IG`);
  assert.equal(r.status, 302);
  const to = new URL(r.headers.get('Location'));
  assert.equal(to.searchParams.get('ig'), null);
  assert.equal(to.searchParams.get('utm_campaign'), String(piece.id));
  const vid = vidOf(r);
  assert.ok(vid);
  assert.deepEqual(await rows(db, 'SELECT piece_id, visitor_id, city, country FROM tr_clicks'), [{ piece_id: piece.id, visitor_id: vid, city: 'Austin', country: 'US' }]);
  assert.deepEqual(await rows(db, 'SELECT visitor_id, ig_handle FROM tr_visitors'), [{ visitor_id: vid, ig_handle: 'fan_ig' }]);
});

test('/go/ before migration 0059: the click is still logged without city', async () => {
  const db = oldDb();
  const { piece, link } = await withLink(db);
  const r = await visit({ DB: db }, link.path);
  assert.equal(r.status, 302);
  assert.deepEqual(await rows(db, 'SELECT piece_id, visitor_id FROM tr_clicks'), [{ piece_id: piece.id, visitor_id: vidOf(r) }]);
});

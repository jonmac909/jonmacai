// Callix / traffic P0 feature tests (TDD 19.4): TST-F22, F72, F73, F78 to F83.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEnv, call, read } from './traffic-harness.mjs';
import { ROLE_REFUSAL } from '../src/traffic/auth.js';
import { MAIN_NAV, SETTINGS_NAV, pageFor } from '../public/traffic/js/pages.js';
import { navHtml, headHtml, footHtml, topHtml, viewAsHtml, laterHtml, accountHtml, LOADING, LATER } from '../public/traffic/js/shell.js';
import { relTime } from '../public/traffic/js/format.js';
import { dayLocal } from '../src/traffic/time.js';
import { RESERVED } from '../src/skoolroutes.js';

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13]);

test('TST-F22: member M is refused with the video text, admin A succeeds', async () => {
  const { env } = await makeEnv();
  const m = await call(env, 'POST', '/traffic/api/view-as', { as: 'ana', body: { ws: 'demo' } });
  assert.equal(m.status, 403);
  assert.equal(m.body.error, ROLE_REFUSAL);
  assert.equal(m.body.code, 'role');
  const a = await call(env, 'POST', '/traffic/api/view-as', { as: 'qc', body: { ws: 'demo' } });
  assert.equal(a.status, 200);
  assert.equal(a.body.view_as.ws, 'demo');
});

test('TST-F72: Settings has its own sidebar with "← Back" to Dashboard and every item', () => {
  const page = pageFor('/traffic/settings');
  assert.equal(page.id, 'settings/account');
  const html = navHtml(page, true);
  assert.match(html, /href="\/traffic\/dashboard"[^>]*class="back".*← Back/);
  for (const p of SETTINGS_NAV) assert.ok(html.includes(`>${p.label}<`), p.label);
  assert.ok(html.indexOf('Account settings') < html.indexOf('Knowledge base'));
  assert.ok(html.lastIndexOf('Admin') > html.indexOf('Developers'), 'Admin at the bottom');
  assert.ok(!html.includes('>Dashboard<'), 'main nav replaced');
  assert.match(html, /aria-current="page"[^>]*>.*Account settings/);
});

test('TST-F73: name and image save; image in R2; General, Notetaker and Workspace tabs present', async () => {
  const { env } = await makeEnv();
  const noHeader = await call(env, 'PATCH', '/traffic/api/me', { as: 'jon', body: { first_name: 'Jon', last_name: 'Mac' } });
  assert.equal(noHeader.status, 403);
  const saved = await call(env, 'PATCH', '/traffic/api/me', { as: 'jon', xcc: true, body: { first_name: 'Jonathan', last_name: 'Mac' } });
  assert.equal(saved.status, 200);
  assert.equal(saved.body.name, 'Jonathan Mac');
  assert.equal((await call(env, 'GET', '/traffic/api/me', { as: 'jon' })).body.first_name, 'Jonathan');
  assert.equal((await call(env, 'PATCH', '/traffic/api/me', { as: 'jon', xcc: true, body: { first_name: '' } })).status, 400);
  const bad = await call(env, 'POST', '/traffic/api/me/image', { as: 'jon', xcc: true, body: PNG, headers: { 'Content-Type': 'image/gif' } });
  assert.equal(bad.status, 415);
  const img = await call(env, 'POST', '/traffic/api/me/image', { as: 'jon', xcc: true, body: PNG, headers: { 'Content-Type': 'image/png' } });
  assert.equal(img.status, 200);
  assert.deepEqual([...env.UPLOADS.store.get('profiles/jon').body], [...PNG]);
  const me = (await call(env, 'GET', '/traffic/api/me', { as: 'jon' })).body;
  assert.equal(me.image_url, '/traffic/api/me/image');
  const back = await call(env, 'GET', '/traffic/api/me/image', { as: 'jon' });
  assert.equal(back.status, 200);
  const html = accountHtml(me);
  assert.match(html, /Settings \/ Account settings/);
  for (const t of ['Profile', 'General', 'Notetaker', 'Workspace']) assert.ok(html.includes(`>${t}</button>`), t);
  assert.match(html, /Change image/);
  assert.match(html, /<button[^>]*disabled[^>]*>Create password</);
  assert.match(accountHtml(me, 'Notetaker'), /Not built yet/);
});

test('TST-F78: Jon views as demo (orange bar, only demo scope); member M refused', async () => {
  const { env } = await makeEnv();
  const set = await call(env, 'POST', '/traffic/api/view-as', { as: 'jon', xcc: true, body: { ws: 'demo' } });
  assert.equal(set.status, 200);
  const cookie = set.headers.get('Set-Cookie').split(';')[0];
  assert.match(cookie, /^__Host-tt_view=/);
  const me = (await call(env, 'GET', '/traffic/api/me', { as: 'jon', cookie })).body;
  assert.equal(me.ws, 'demo');
  assert.equal(me.role_here, 'member');
  assert.deepEqual(me.view_as, { ws: 'demo', name: 'Demo' });
  const bar = viewAsHtml(me);
  assert.match(bar, /Viewing as <b>Demo<\/b>/);
  assert.match(bar, /× Stop Viewing/);
  assert.equal(viewAsHtml({ ...me, view_as: null }), '');
  // the claim is bound to its actor: M carrying Jon's cookie stays in jonmac
  const m = (await call(env, 'GET', '/traffic/api/me', { as: 'ana', cookie })).body;
  assert.equal(m.ws, 'jonmac');
  assert.equal(m.view_as, null);
  // a tampered cookie is ignored
  const forged = cookie.replace('demo', 'other');
  assert.equal((await call(env, 'GET', '/traffic/api/me', { as: 'jon', cookie: forged })).body.ws, 'jonmac');
  const stop = await call(env, 'DELETE', '/traffic/api/view-as', { as: 'jon', xcc: true, cookie });
  assert.match(stop.headers.get('Set-Cookie'), /Max-Age=0/);
});

test('TST-F79: switching account changes the data scope; collapse state is kept', async () => {
  const { env, db } = await makeEnv();
  await db.prepare("INSERT INTO tt_members (ws, id, kind, name, role, created_at) VALUES ('demo', 'jon', 'human', 'Jon Mac', 'owner', 1)").run();
  const list = (await call(env, 'GET', '/traffic/api/workspaces', { as: 'jon' })).body;
  assert.deepEqual(list.workspaces.map((w) => w.id).sort(), ['demo', 'jonmac']);
  assert.deepEqual(list.viewable.map((w) => w.id), ['other']);
  const me = (await call(env, 'GET', '/traffic/api/me', { as: 'jon', headers: { 'X-TT-WS': 'demo' } })).body;
  assert.equal(me.ws, 'demo');
  assert.equal(me.ws_name, 'Demo');
  assert.equal((await call(env, 'GET', '/traffic/api/me', { as: 'jon', headers: { 'X-TT-WS': 'other' } })).status, 403);
  const menu = headHtml({ ...me, ws: 'jonmac', can_view_as: true }, list, true);
  assert.match(menu, /data-ws="demo"/);
  assert.match(menu, /View as.*data-view="other"/);
  assert.ok(!headHtml(me, list, false).includes('tt-menu'));
  const app = read('public/traffic/js/app.js');
  assert.match(app, /localStorage\.setItem\(COLLAPSE_KEY/);
  assert.match(app, /localStorage\.getItem\(COLLAPSE_KEY\) === '1'/);
  assert.match(app, /'X-TT-WS'/);
});

test('TST-F80: each main nav item opens its page; Ads shows its placeholder', async () => {
  const { env } = await makeEnv();
  assert.deepEqual(MAIN_NAV.map((p) => p.label), ['New chat', 'Dashboard', 'Reports', 'Deal Analysis', 'CRM', 'Avatars', 'Tracking', 'Ads', 'Settings']);
  for (const p of MAIN_NAV) {
    const target = p.target || p.id;
    const page = pageFor(`/traffic/${target}`);
    assert.equal(page.id, target);
    const cur = p.id === 'settings' ? 'Account settings' : p.label; // Settings opens its own sidebar (F72)
    assert.match(navHtml(page), new RegExp(`aria-current="page"[^>]*>.*?${cur}<`));
    const res = await call(env, 'GET', `/traffic/${target}`, { as: 'jon' });
    assert.equal(res.status, 200, target);
    assert.match(res.body, /\/traffic\/js\/app\.js/);
  }
  assert.match(laterHtml(pageFor('/traffic/ads')), new RegExp(`Ads is ${LATER}`));
  assert.equal(pageFor('/traffic/').id, 'dashboard');
  const out = await call(env, 'GET', '/traffic/ads');
  assert.equal(out.status, 302);
  assert.match(out.headers.get('Location'), /\/dash\/$/);
  assert.equal((await call(env, 'GET', '/traffic')).status, 308);
  assert.equal((await call(env, 'GET', '/traffic/js/app.js')).status, 200);
});

test('TST-F81: the sidebar footer affiliate card renders from settings', async () => {
  const none = await makeEnv();
  const me0 = (await call(none.env, 'GET', '/traffic/api/me', { as: 'jon' })).body;
  assert.equal(me0.affiliate, null);
  assert.equal(footHtml(me0), '');
  const { env } = await makeEnv({ affiliate: { url: 'https://example.com/aff', subtitle: 'Earn 30%' } });
  const me = (await call(env, 'GET', '/traffic/api/me', { as: 'jon' })).body;
  const html = footHtml(me);
  assert.match(html, /href="https:\/\/example\.com\/aff"/);
  assert.match(html, /Affiliate program/);
  assert.match(html, /Earn 30%/);
});

test('TST-F82: the top bar has a Docs link to its target', async () => {
  const { env } = await makeEnv();
  const me = (await call(env, 'GET', '/traffic/api/me', { as: 'jon' })).body;
  assert.equal(me.docs_url, '/traffic/docs');
  const html = topHtml(pageFor('/traffic/reports'), me);
  assert.match(html, /<a class="docs" href="\/traffic\/docs"[^>]*>Docs<\/a>/);
  assert.match(html, /<span>Reports<\/span>/);
  assert.equal(pageFor('/traffic/docs').id, 'docs');
  assert.equal((await call(env, 'GET', '/traffic/docs', { as: 'jon' })).status, 200);
});

test('TST-F83: "Edited 1d ago", "Analyzed 2d ago" from Vancouver now; loading state first; Journey map after /me', () => {
  const now = Date.parse('2026-12-17T20:00:00Z');
  assert.equal(dayLocal(now), '2026-12-17');
  assert.equal(`Edited ${relTime(now - 864e5, now)}`, 'Edited 1d ago');
  assert.equal(`Analyzed ${relTime(now - 2 * 864e5, now)}`, 'Analyzed 2d ago');
  assert.equal(relTime(now - 2000, now), 'just now');
  assert.equal(relTime(now - 3 * 3600e3, now), '3h ago');
  const app = read('public/traffic/js/app.js');
  assert.match(app, /if \(!state\.me\) \{ main\.innerHTML = `<p class="tt-later">\$\{LOADING\}/);
  assert.ok(app.indexOf('render();\nloadMe();') > 0, 'renders the loading state before /me answers');
  assert.equal(LOADING, 'Loading...');
  const settings = pageFor('/traffic/settings/account');
  assert.ok(!navHtml(settings, false).includes('Journey map'));
  assert.ok(navHtml(settings, true).includes('Journey map'));
});

test('TST-F22 planted: /traffic is a reserved slug and a signed-in route, so no word link can take it', async () => {
  // Old code: RESERVED lacked 'traffic', so the wrangler route check failed and a word link could claim /traffic.
  assert.ok(RESERVED.has('traffic'));
  const { readFileSync } = await import('node:fs');
  const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  assert.match(cfg, /"pattern":\s*"jonmac\.ai\/traffic\/\*"/);
});

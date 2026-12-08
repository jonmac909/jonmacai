// Track v2 contract: the UI's API constants (public/d3/js/track.js) run against the real worker router (src/trackv2_api.js)
// on a seeded in-memory D1. Every read the UI makes must answer 200 with the shape the UI draws; every write the UI sends
// must land. Planted fault: the old /track/platform path answers 404 and the checker fails on it.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sha256Hex } from '../src/bots.js';
import { signSession, COOKIE } from '../src/auth.js';
import { addDays, dayStartUtc, ymdOf } from '../src/trackv2_api.js';
import { API, API_BASE, trackLoad, renderTrack, trackClick, trackSubmit, trackInput } from '../public/d3/js/track.js';
import { sqliteD1 } from './sqlited1.mjs';

const SECRET = 'test-session-secret-32-bytes-ok!';
const BOT = `ccb_${'developer'.padEnd(43, 'x')}`;
const today = ymdOf(Date.now());
const isoAt = (ymd, h = 12) => new Date(dayStartUtc(ymd) + h * 3600e3).toISOString();

async function fetchAs(env, method, path, body, auth = 'jon') {
  const h = new Headers({ 'User-Agent': 'node-test', 'X-CC': '1' });
  if (auth === 'jon') h.set('Cookie', `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`);
  else h.set('Authorization', `Bearer ${BOT}`);
  if (body !== undefined) h.set('Content-Type', 'application/json');
  const r = await worker.fetch(new Request(`https://jonmac.ai${path}`, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env, { waitUntil() {} });
  return { status: r.status, body: await r.json() };
}

async function seeded() {
  const db = sqliteD1();
  await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(BOT), 'developer', 'x').run();
  const env = { DB: db, SESSION_SECRET: SECRET };
  const post = async (b) => (await fetchAs(env, 'POST', `${API_BASE}/track2/pieces`, b, 'bot')).body;
  const a = await post({ platform: 'youtube', external_id: 'vidA', title: 'A video', format: 'long', posted_at: isoAt(addDays(today, -3)), tags: { topic: 'ai', hook: 'question' } });
  const b = await post({ platform: 'youtube', external_id: 'vidB', title: 'B video', format: 'short', tags: { topic: 'money' } });
  await db.prepare('INSERT INTO tr_daily (piece_id, date, views, impressions, ctr, avd, clicks, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)').bind(a.piece.id, addDays(today, -1), 1000, 10000, 4.5, 185, 'x').run();
  await db.prepare('INSERT INTO tr_daily (piece_id, date, views, impressions, ctr, avd, clicks, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?)').bind(b.piece.id, addDays(today, -1), 500, 0, null, null, 'x').run();
  await db.prepare('INSERT INTO tr_clicks (at, piece_id, platform, visitor_id) VALUES (?, ?, ?, ?)').bind(isoAt(addDays(today, -1)), a.piece.id, 'yt', 'b'.repeat(32)).run();
  await db.prepare('INSERT INTO tr_sales (id, source, kind, amount, currency, matched_piece, at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind('skool:1', 'skool', 'join', 49, 'USD', a.piece.id, isoAt(addDays(today, -1)), 'x').run();
  const comp = (await fetchAs(env, 'POST', `${API_BASE}${API.competitors}`, { name: 'Jay', platform: 'yt', channel_url: 'https://www.youtube.com/@jay' })).body.competitor;
  await db.prepare('INSERT INTO tr_outliers (competitor_id, external_id, title, url, views, median_views, ratio, found_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(comp.id, 'o1', 'Big outlier', 'https://youtu.be/o1', 90000, 10000, 9, isoAt(today, 1)).run();
  const note = (kind, text) => db.prepare('INSERT INTO tr_insights (date, kind, text, created_at) VALUES (?, ?, ?, ?)').bind(today, kind, text, 'x').run();
  await note('works', 'Question hooks win');
  await note('fails', 'Long intros lose');
  await note('trend', 'Everyone is doing agents');
  await db.prepare('INSERT INTO tr_collectors (name, status, reason, last_ok_at, updated_at) VALUES (?, ?, ?, ?, ?)').bind('youtube', 'live', null, isoAt(today, 2), 'x').run();
  await db.prepare('INSERT INTO tr_collectors (name, status, reason, last_error, updated_at) VALUES (?, ?, ?, ?, ?)').bind('meta', 'blocked', 'Needs Jon to connect Instagram', null, 'x').run();
  return { env, db, a, b, comp };
}

// The UI's getJson, backed by the real router. A non-200 answer is a contract break and throws.
const realGet = (env, seen = []) => async (path) => {
  const r = await fetchAs(env, 'GET', path);
  seen.push(`${r.status} ${path}`);
  if (r.status !== 200) throw new Error(`${path} answered ${r.status}`);
  return { body: r.body };
};
const realSend = (env, log) => async (method, path, body) => {
  const r = await fetchAs(env, method, `${API_BASE}${path}`, body);
  log.push(`${method} ${path} ${r.status}`);
  return { ok: r.status === 200 && r.body.ok !== false, error: r.body.error || '' };
};
const noop = () => {};
const tick = () => new Promise((r) => setTimeout(r, 0));

test('every UI read hits a real route with the shape the UI draws', async () => {
  const { env, a } = await seeded();
  const tk = { range: '30d', from: '', to: '', sort: '', dir: 'desc', ftag: '', fformat: '', fposted: '', comp: { name: '', platform: 'yt', channel_url: '' }, tags: null, msg: '' };
  const load = async (route, t = tk) => {
    const seen = [];
    const d = await trackLoad(route, t, realGet(env, seen));
    for (const [slot, v] of Object.entries(d)) assert.ok(!v?.failed, `${route.view} ${slot} failed: ${v?.error} (${seen.join(', ')})`);
    return d;
  };
  const home = await load({ view: 'home' });
  assert.equal(home.main.totals.views, 1500);
  const yt = home.main.platforms.find((p) => p.code === 'yt');
  assert.equal(yt.trend.length, 7);
  assert.match(renderTrack(home, { view: 'home' }, { tk }), /1,500/);

  const plat = await load({ view: 'platform', id: 'yt' }, { ...tk, ftag: 'topic:ai', fformat: 'long' });
  assert.deepEqual(plat.main.pieces.map((p) => p.title), ['A video'], 'tag and format filters reach the server');
  assert.equal(plat.main.pieces[0].ctr, 4.5);
  const ph = renderTrack(plat, { view: 'platform', id: 'yt' }, { tk });
  assert.match(ph, /YouTube/); assert.match(ph, /4\.5%/); assert.match(ph, /3:05/);

  const custom = await load({ view: 'piece', id: String(a.piece.id) }, { ...tk, range: 'custom', from: addDays(today, -5), to: today });
  assert.equal(custom.main.range, 'custom');
  assert.equal(custom.main.funnel.joins, 1);
  assert.equal(custom.main.daily.length, 6);
  const pv = renderTrack(custom, { view: 'piece', id: String(a.piece.id) }, { tk });
  assert.match(pv, /\/go\/yt-/, 'the tracking link shows');

  const ins = await load({ view: 'insights' });
  assert.deepEqual(ins.collectors.collectors.map((c) => [c.name, c.status]), [['meta', 'blocked'], ['youtube', 'live']]);
  assert.ok(ins.collectors.collectors[1].last_run);
  assert.deepEqual(ins.outliers.trends.map((t) => t.text), ['Everyone is doing agents']);
  const ih = renderTrack(ins, { view: 'insights' }, { tk });
  for (const s of ['Question hooks win', 'Not working', 'Everyone is doing agents', 'Big outlier', 'Needs Jon to connect Instagram']) assert.ok(ih.includes(s), s);

  const comp = await load({ view: 'competitors' });
  assert.deepEqual(comp.main.competitors.map((c) => c.name), ['Jay']);
});

test('every UI write lands on a real route: tags, add, blank channel link refused, remove', async () => {
  const { env, db, a, comp } = await seeded();
  const ui = {};
  const log = [];
  const send = realSend(env, log);
  let last = Promise.resolve();
  const sent = async () => { await last; await tick(); }; // wait for the real route, not a fixed number of ticks
  const io = { send: (...a) => (last = send(...a)), reload: noop, render: noop, go: noop, copy: async () => {} };
  trackInput({ target: { dataset: { tktag: 'cta' }, value: 'join', closest: () => null, matches: (s) => s === '[data-tktag]' } }, ui, a.piece);
  const form = { dataset: { tktagform: String(a.piece.id) }, matches: (s) => s === '[data-tktagform]', elements: { topic: { value: 'ai' }, cta: { value: 'join' } } };
  trackSubmit({ target: form, preventDefault() {} }, ui, io); await sent();
  assert.equal(ui.tk.msg, 'Saved', log.join(', '));
  assert.deepEqual(JSON.parse((await db.prepare('SELECT tags FROM tr_pieces WHERE id = ?').bind(a.piece.id).first()).tags), { topic: 'ai', hook: 'question', format: 'long', cta: 'join' }, 'typed cta plus the stored tags');

  const compForm = { dataset: {}, matches: (s) => s === '[data-tkcompform]' };
  ui.tk.comp = { name: 'Nick', platform: 'yt', channel_url: '' };
  trackSubmit({ target: compForm, preventDefault() {} }, ui, io); await sent();
  assert.equal(ui.tk.msg, 'Could not add: Channel link is required (https://...)', 'blank channel link: the API says why, the UI shows it');
  ui.tk.comp = { name: 'Nick', platform: 'yt', channel_url: 'https://www.youtube.com/@nick' };
  trackSubmit({ target: compForm, preventDefault() {} }, ui, io); await sent();
  assert.equal(ui.tk.msg, 'Added Nick');

  const del = { dataset: { tkdel: String(comp.id) }, closest: (s) => (s === '[data-tkdel]' ? del : null) };
  trackClick({ target: del }, ui, io); await sent();
  assert.equal(log.at(-1), `DELETE ${API.competitor(comp.id)} 200`);
  assert.equal((await db.prepare('SELECT active FROM tr_competitors WHERE id = ?').bind(comp.id).first()).active, 0);
});

test('planted fault: a wrong path answers 404 and the contract check fails on it', async () => {
  const { env } = await seeded();
  const wrong = { ...API, platform: (code) => `/track/platform/${code}` }; // the pre-fix UI path
  await assert.rejects(realGet(env)(`${API_BASE}${wrong.platform('yt')}?range=7d`), /answered 404/);
  await assert.rejects(realGet(env)(`${API_BASE}/track2/platform/yt?range=7d`), /answered 404/);
  const d = await trackLoad({ view: 'home' }, { range: '7d' }, async (p) => realGet(env)(p.replace('/track2/home', '/track2/homes')));
  assert.equal(d.failed, true, 'trackLoad marks the view failed');
});

// t_b186ff189c6741d1: sales with no platform land on "Other / no source", so the tiles add up to the totals.
test('home: tiles sum to totals via Other / no source; wired flags; short-link numbers for the range', async () => {
  const { env, db } = await seeded();
  await db.prepare("INSERT INTO tr_skool_members (member_id, name, status, ltv_cents, updated_at, joined_from) VALUES ('g1', 'G', 'active', 0, 'x', 'external:google.com')").run();
  await db.prepare('INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind('skool:g1:join:1', 'skool', 'join', 25, 'USD', isoAt(addDays(today, -1)), 'x').run();
  await db.prepare('INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').bind('skool:zz:join:1', 'skool', 'join', 10, 'USD', isoAt(addDays(today, -1)), 'x').run();
  const b = (await fetchAs(env, 'GET', `${API_BASE}/track2/home?range=7d`)).body;
  const other = b.platforms.find((p) => p.code === 'other');
  assert.equal(other.name, 'Other / no source');
  assert.equal(other.joins, 2);
  for (const k of ['joins', 'revenue', 'clicks']) assert.equal(b.platforms.reduce((n, p) => n + p[k], 0), b.totals[k], k);
  assert.deepEqual(b.wired, { upsells: false, leads: true });
  assert.deepEqual(Object.keys(b.links).sort(), ['clicks', 'count', 'leads', 'since', 'unique_clicks']);
  const ins = (await fetchAs(env, 'GET', `${API_BASE}/track2/insights?range=7d`)).body;
  assert.match(ins.health.lead_capture, /off since 11-25/);
});

// t_b186ff189c6741d1 click fallback (11-30): Skool's Direct / Google / discovery name no platform, so the tile takes the
// platform of /track's 24 h last-click estimate. Planted faults: a Direct sale with an IG click 2 h before it left in Other;
// a YouTube sale with an IG click must stay YouTube (Skool wins).
test('home: click fallback credits a Direct sale to IG; Skool YouTube beats an IG click; panel and totals still match', async () => {
  const { env, db } = await seeded();
  const at = isoAt(addDays(today, -1)), before = new Date(Date.parse(at) - 2 * 3600e3).toISOString();
  const member = (id, jf) => db.prepare("INSERT INTO tr_skool_members (member_id, name, status, ltv_cents, updated_at, joined_from) VALUES (?, 'M', 'active', 0, 'x', ?)").bind(id, jf).run();
  const sale = (id, amt) => db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES (?, 'skool', 'join', ?, 'USD', ?, 'x')").bind(id, amt, at).run();
  const tiles = async () => { const b = (await fetchAs(env, 'GET', `${API_BASE}/track2/home?range=7d`)).body; const t = (c) => b.platforms.find((p) => p.code === c) || { joins: 0, revenue: 0 }; return { b, t }; };
  await member('d1', 'direct:'); await sale('skool:d1:join:1', 9);
  await member('y1', 'external:youtube.com'); await sale('skool:y1:join:1', 39);
  let { b, t } = await tiles();
  assert.deepEqual([t('other').joins, t('other').revenue], [1, 9], 'no click yet: the Direct sale is Other / no source');
  const yt0 = [t('yt').joins, t('yt').revenue], ig0 = [t('ig').joins, t('ig').revenue];
  await db.prepare('INSERT INTO skool_clicks (slug, at) VALUES (?, ?)').bind('ig', before).run();
  await db.prepare('INSERT INTO skool_clicks (slug, at) VALUES (?, ?)').bind('ig', new Date(Date.parse(at) - 30 * 3600e3).toISOString()).run(); // over 24 h: ignored
  ({ b, t } = await tiles());
  assert.deepEqual([t('ig').joins, t('ig').revenue], [ig0[0] + 1, ig0[1] + 9], 'Direct sale credited to IG by the last click');
  assert.equal(t('other').joins, 0, 'fault: Direct sale left in Other');
  assert.deepEqual([t('yt').joins, t('yt').revenue], yt0, 'Skool says YouTube: YouTube keeps its sale, the IG click does not take it');
  assert.ok(yt0[0] >= 1 && yt0[1] >= 39);
  assert.equal(b.totals.no_source, 0);
  for (const k of ['joins', 'revenue', 'clicks']) assert.equal(b.platforms.reduce((n, p) => n + p[k], 0), b.totals[k], k);
  const html = renderTrack({ main: b }, { view: 'home' }, {});
  assert.equal((html.match(/<span class="mut">No source<\/span><b>(\d+)<\/b>/) || [])[1], String(t('other').joins), 'panel No source = Other tile');
  // A team-IP click is filtered exactly as /track filters it: the sale falls back to Other.
  await db.prepare('DELETE FROM skool_clicks').run();
  await db.prepare('INSERT INTO skool_clicks (slug, at, ip) VALUES (?, ?, ?)').bind('ig', before, '216.232.165.114').run();
  ({ b, t } = await tiles());
  assert.deepEqual([t('other').joins, t('ig').joins], [1, ig0[0]], 'team-IP click never credits a sale');
});

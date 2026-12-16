// macframes.io visit tracking (card t_12cd15251a88451a, src/mftrack.js, migrations/0074_mf_tracking.sql).
// Every visit and step answerable from Track: server-side page views (source, campaign, click ids, country, Kelowna time,
// device), beacon events, the lead's first/last touch, and the Track macframes.io section. First party, no raw IP.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const M = await import('../src/mftrack.js').catch(() => ({}));
const T = await import('../public/d3/js/track.js');

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
const DESKTOP = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36';
const KELOWNA = { country: 'CA', region: 'British Columbia', city: 'Kelowna', timezone: 'America/Vancouver' };
const IP = '203.0.113.77';

async function call(href, { db = sqliteD1(), headers = {}, cf = KELOWNA, method = 'GET', body } = {}) {
  const req = new Request(href, { method, redirect: 'manual', headers: { 'User-Agent': IPHONE, 'CF-Connecting-IP': IP, ...headers }, body });
  Object.defineProperty(req, 'cf', { value: cf });
  const waits = [];
  const r = await worker.fetch(req, { DB: db }, { waitUntil: (p) => waits.push(p) });
  await Promise.allSettled(waits);
  return r;
}
const cookiesOf = (r) => (r.headers.getSetCookie?.() || []).map((c) => c.split(';')[0]).join('; ');
const rows = (db, sql, ...a) => db.sqlite.prepare(sql).all(...a).map((x) => ({ ...x }));

test('source label: utm beats referrer, then click ids, then referrer; none = direct', () => {
  assert.equal(typeof M.sourceLabel, 'function', 'src/mftrack.js sourceLabel');
  assert.equal(M.sourceLabel({ utm_source: 'youtube', referrer_host: 'l.instagram.com' }), 'youtube');
  assert.equal(M.sourceLabel({ utm_source: 'IG' }), 'instagram');
  assert.equal(M.sourceLabel({ utm_source: 'qc' }), 'qc', 'an unknown utm_source is kept as typed (lower case)');
  assert.equal(M.sourceLabel({ fbclid: 'abc' }), 'facebook');
  assert.equal(M.sourceLabel({ fbclid: 'abc', referrer_host: 'l.instagram.com' }), 'instagram', 'Instagram adds fbclid too');
  assert.equal(M.sourceLabel({ gclid: 'g' }), 'google');
  assert.equal(M.sourceLabel({ ttclid: 't' }), 'tiktok');
  assert.equal(M.sourceLabel({ referrer_host: 'l.instagram.com' }), 'instagram');
  assert.equal(M.sourceLabel({ referrer_host: 'www.google.ca' }), 'google');
  assert.equal(M.sourceLabel({ referrer_host: 't.co' }), 'x');
  assert.equal(M.sourceLabel({ referrer_host: 'www.skool.com' }), 'skool');
  assert.equal(M.sourceLabel({ referrer_host: 'm.youtube.com' }), 'youtube');
  assert.equal(M.sourceLabel({ referrer_host: 'wa.me' }), 'whatsapp');
  assert.equal(M.sourceLabel({ utm_medium: 'email' }), 'email');
  assert.equal(M.sourceLabel({ referrer_host: 'example.org' }), 'other');
  assert.equal(M.sourceLabel({ referrer_host: 'macframes.io' }), 'direct', 'own pages are no outside source');
  assert.equal(M.sourceLabel({}), 'direct');
});

test('a macframes.io page view is stored: query, utm, click ids, referrer, source, country, UTC time, device, cookies', async () => {
  const db = sqliteD1();
  const before = Date.now();
  const r = await call('https://macframes.io/?utm_source=ig&utm_medium=reel&utm_campaign=c1&utm_content=v2&utm_term=t&fbclid=F1&lead=l_1&ref=bob', { db, headers: { Referer: 'https://l.instagram.com/' } });
  assert.equal(r.status, 200);
  const ck = cookiesOf(r);
  assert.match(ck, /mf_vid=[0-9a-f]{32}/); assert.match(ck, /mf_sid=[0-9a-f]{32}/);
  const sc = r.headers.getSetCookie().join('\n');
  assert.match(sc, /mf_vid=[^;]+;[^\n]*Max-Age=31536000/i); assert.match(sc, /mf_sid=[^;]+;[^\n]*Max-Age=1800/i);
  assert.doesNotMatch(sc, /Domain=/i, 'host-only cookies');
  const html = await r.text();
  assert.match(html, /\/api\/mf\/e/, 'the page carries the event beacon');
  const v = rows(db, 'SELECT * FROM mf_visits');
  assert.equal(v.length, 1);
  const x = v[0];
  assert.equal(x.host, 'macframes.io'); assert.equal(x.path, '/'); assert.match(x.query, /utm_campaign=c1/);
  assert.deepEqual([x.utm_source, x.utm_medium, x.utm_campaign, x.utm_content, x.utm_term, x.fbclid, x.lead, x.ref], ['ig', 'reel', 'c1', 'v2', 't', 'F1', 'l_1', 'bob']);
  assert.equal(x.referrer_host, 'l.instagram.com');
  assert.equal(x.source, 'instagram');
  assert.deepEqual([x.country, x.region, x.city, x.timezone], ['CA', 'British Columbia', 'Kelowna', 'America/Vancouver']);
  assert.match(x.at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/); assert.ok(Date.parse(x.at) >= before - 1000);
  assert.deepEqual([x.device, x.os, x.browser], ['phone', 'iOS', 'Safari']);
  assert.equal(x.new_visitor, 1); assert.equal(x.new_session, 1); assert.equal(x.is_bot, 0); assert.equal(x.team, 0);
  assert.equal(x.visitor_id, /mf_vid=([0-9a-f]{32})/.exec(ck)[1]);
  // the same browser again: same visitor and session, a return page view
  const r2 = await call('https://macframes.io/spec', { db, headers: { Cookie: ck, 'User-Agent': DESKTOP } });
  assert.equal(r2.status, 200);
  const y = rows(db, 'SELECT * FROM mf_visits ORDER BY id')[1];
  assert.equal(y.visitor_id, x.visitor_id); assert.equal(y.session_id, x.session_id);
  assert.equal(y.new_visitor, 0); assert.equal(y.new_session, 0); assert.equal(y.device, 'desktop'); assert.equal(y.browser, 'Chrome'); assert.equal(y.os, 'Windows');
  // no session cookie (30 min gone): a new session of a returning visitor
  const r3 = await call('https://macframes.io/', { db, headers: { Cookie: ck.split('; ').filter((c) => c.startsWith('mf_vid')).join('') } });
  const z = rows(db, 'SELECT * FROM mf_visits ORDER BY id')[2];
  assert.equal(r3.status, 200); assert.equal(z.visitor_id, x.visitor_id); assert.notEqual(z.session_id, x.session_id); assert.equal(z.new_visitor, 0); assert.equal(z.new_session, 1);
});

test('jonmac.ai/apply 301 hop is logged as a redirect row; /booked logs a booked_view event', async () => {
  const db = sqliteD1();
  const r = await call('https://jonmac.ai/apply?utm_source=youtube&utm_campaign=v9', { db });
  assert.equal(r.status, 301);
  assert.equal(r.headers.get('Location'), 'https://macframes.io/?utm_source=youtube&utm_campaign=v9');
  const v = rows(db, 'SELECT kind, host, path, source, utm_campaign FROM mf_visits');
  assert.deepEqual(v, [{ kind: 'redirect', host: 'jonmac.ai', path: '/apply', source: 'youtube', utm_campaign: 'v9' }]);
  const b = await call('https://macframes.io/prep?booked=1&lead=l_0123456789abcdef', { db }); // /booked is a 302 here since 2026-12-16
  assert.equal(b.status, 200);
  assert.equal(rows(db, "SELECT COUNT(*) AS n FROM mf_events WHERE name = 'booked_view'")[0].n, 1);
  assert.equal((await call('https://macframes.io/booked?lead=l_0123456789abcdef', { db })).status, 302);
  assert.equal(rows(db, "SELECT COUNT(*) AS n FROM mf_visits WHERE path LIKE '/booked%'")[0].n, 0, 'the /booked hop is not logged');
});

test('bots and team visits are stored flagged; the QC-bot user agent is a bot', async () => {
  const db = sqliteD1();
  await call('https://macframes.io/?utm_source=qc', { db, headers: { 'User-Agent': 'OpenBot-QC-bot' } });
  await call('https://macframes.io/', { db, headers: { 'User-Agent': DESKTOP, 'CF-Connecting-IP': '216.232.165.114' } }); // TEAM_IPS
  await call('https://macframes.io/?team=1', { db, headers: { 'User-Agent': DESKTOP } });
  await call('https://macframes.io/', { db, headers: { 'User-Agent': DESKTOP }, cf: { ...KELOWNA, botManagement: { verifiedBot: true, score: 1 } } });
  const v = rows(db, 'SELECT is_bot, bot_reason, team FROM mf_visits ORDER BY id');
  assert.equal(v[0].is_bot, 1); assert.equal(v[0].bot_reason, 'bot_ua');
  assert.equal(v[1].team, 1); assert.equal(v[1].is_bot, 0);
  assert.equal(v[2].team, 1, '?team=1 marks this browser as team');
  assert.equal(v[3].is_bot, 1); assert.equal(v[3].bot_reason, 'cf_bot');
});

test('team=1 sets a team cookie on macframes.io; later visits from that browser are team', async () => {
  const db = sqliteD1();
  const r = await call('https://macframes.io/?team=1', { db, headers: { 'User-Agent': DESKTOP } });
  assert.match(r.headers.getSetCookie().join('\n'), /mf_team=1;[^\n]*Max-Age=31536000/);
  await call('https://macframes.io/', { db, headers: { 'User-Agent': DESKTOP, Cookie: cookiesOf(r) } });
  assert.deepEqual(rows(db, 'SELECT team FROM mf_visits ORDER BY id').map((x) => x.team), [1, 1]);
});

test('raw IP is never stored in any macframes tracking table', async () => {
  const db = sqliteD1();
  const r = await call('https://macframes.io/?utm_source=x', { db });
  const ck = cookiesOf(r);
  await call('https://macframes.io/api/mf/e', { db, method: 'POST', headers: { Cookie: ck, 'Content-Type': 'text/plain', Origin: 'https://macframes.io' }, body: JSON.stringify({ n: 'vsl_play', v: 'hero', p: '/' }) });
  const dump = JSON.stringify(['mf_visits', 'mf_events', 'mf_lead_touch', 'mf_log_errors'].map((t) => rows(db, `SELECT * FROM ${t}`)));
  assert.ok(rows(db, 'SELECT * FROM mf_visits').length === 1);
  assert.ok(!dump.includes(IP), 'raw IP stored');
  const cols = rows(db, "SELECT name FROM pragma_table_info('mf_visits')").map((c) => c.name);
  assert.ok(!cols.some((c) => /^ip$|ip_addr/.test(c)));
});

test('a logging failure never breaks the page: 200, the page, the error counted', async () => {
  const real = sqliteD1();
  const db = { ...real, prepare: (sql) => { if (/INSERT INTO mf_visits/.test(sql)) throw new Error('D1 down'); return real.prepare(sql); } };
  const r = await call('https://macframes.io/?utm_source=ig', { db });
  assert.equal(r.status, 200);
  assert.match(await r.text(), /id="qualify"/);
  assert.equal(rows(real, 'SELECT SUM(n) AS n FROM mf_log_errors')[0].n, 1);
  // no database at all: still the page
  const req = new Request('https://macframes.io/', { headers: { 'User-Agent': IPHONE } });
  const r2 = await worker.fetch(req, { DB: { prepare() { throw new Error('gone'); } } }, { waitUntil() {} });
  assert.equal(r2.status, 200);
});

test('event beacon: stores a known event with the cookie ids, rejects junk, rate-limits per visitor', async () => {
  const db = sqliteD1();
  const ck = cookiesOf(await call('https://macframes.io/', { db }));
  const post = (body, h = {}) => { const headers = { Cookie: ck, 'Content-Type': 'text/plain', Origin: 'https://macframes.io', ...h }; if (!headers.Origin) delete headers.Origin; return call('https://macframes.io/api/mf/e', { db, method: 'POST', headers, body }); };
  assert.equal((await post(JSON.stringify({ n: 'vsl_play', v: 'hero', p: '/' }))).status, 204);
  const e = rows(db, 'SELECT * FROM mf_events');
  assert.equal(e.length, 1);
  const vis = rows(db, 'SELECT visitor_id, session_id FROM mf_visits')[0];
  assert.deepEqual([e[0].name, e[0].value, e[0].path, e[0].visitor_id, e[0].session_id], ['vsl_play', 'hero', '/', vis.visitor_id, vis.session_id]);
  assert.equal((await post('not json')).status, 400);
  assert.equal((await post(JSON.stringify({ n: 'drop table' }))).status, 400);
  assert.equal((await post(JSON.stringify({ n: 'vsl_play', v: 'x'.repeat(5000) }))).status, 413);
  assert.equal((await post(JSON.stringify({ n: 'form_start' }), { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await call('https://macframes.io/api/mf/e', { db })).status, 405);
  assert.equal((await call('https://macframes.io/api/mf/e', { db, method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: 'https://macframes.io' }, body: JSON.stringify({ n: 'form_start' }) })).status, 400, 'no visitor cookie');
  assert.equal((await post(JSON.stringify({ n: 'form_start' }), { Origin: '' })).status, 403, 'no Origin: not our page');
  // a made-up visitor id (never given a page) stores nothing, so fresh random cookies cannot dodge the per-visitor limit
  assert.equal((await post(JSON.stringify({ n: 'form_start' }), { Cookie: `mf_vid=${'ab'.repeat(16)}` })).status, 400);
  assert.equal(rows(db, "SELECT COUNT(*) AS n FROM mf_events WHERE name = 'form_start'")[0].n, 0);
  // session cookie gone (30 min away): the event joins the visitor's latest session
  assert.equal((await post(JSON.stringify({ n: 'form_submit' }), { Cookie: ck.split('; ').filter((c) => c.startsWith('mf_vid')).join('') })).status, 204);
  assert.equal(rows(db, "SELECT session_id FROM mf_events WHERE name = 'form_submit'")[0].session_id, vis.session_id);
  // once-per-session events are stored once
  await post(JSON.stringify({ n: 'vsl_play', v: 'hero', p: '/' }));
  assert.equal(rows(db, "SELECT COUNT(*) AS n FROM mf_events WHERE name = 'vsl_play'")[0].n, 1);
  // rate limit: at most EVENT_MAX per visitor per window
  for (let i = 0; i < M.EVENT_MAX + 5; i++) await post(JSON.stringify({ n: 'out_other', v: `h${i}.com` }));
  assert.equal(rows(db, 'SELECT COUNT(*) AS n FROM mf_events')[0].n, M.EVENT_MAX);
  assert.equal(rows(db, "SELECT COUNT(*) AS n FROM mf_events WHERE name NOT IN ('vsl_play','out_other','form_submit')")[0].n, 0, 'no junk stored');
});

test('page events: the main video is "hero" only on the main page; /booked videos are "booked"', async () => {
  const P = await import('../src/b2b_pages.js');
  const run = (path, inVsl) => { let label = null; const vd = { muted: false, volume: 1, closest: () => inVsl, addEventListener: (t, fn) => { if (t === 'play') fn(); } };
    const g = { location: { pathname: path, hostname: 'macframes.io' }, navigator: { sendBeacon: (_, b) => { b.text().then((t) => { label = label || JSON.parse(t).v; }); return true; } }, Blob,
      document: { querySelectorAll: () => [vd], getElementById: () => null, addEventListener() {} }, window: {} };
    new Function('location', 'navigator', 'document', 'window', 'Blob', P.TRACK_JS)(g.location, g.navigator, g.document, g.window, Blob);
    return new Promise((r) => setTimeout(() => r(label), 20)); };
  assert.equal(await run('/', true), 'hero');
  assert.equal(await run('/booked', true), 'booked');
  assert.equal(await run('/', false), 'other');
});

test('a new lead gets its first-touch and last-touch source, utm set, click ids, landing, country and visitor id', async () => {
  const db = sqliteD1();
  const r1 = await call('https://macframes.io/?utm_source=youtube&utm_medium=video&utm_campaign=vid1', { db, headers: { Referer: 'https://www.youtube.com/' } });
  const vid = /mf_vid=[0-9a-f]{32}/.exec(cookiesOf(r1))[0];
  // a later session from a Facebook ad
  db.sqlite.exec("UPDATE mf_visits SET at = '2026-12-01T10:00:00.000Z'");
  const r2 = await call('https://macframes.io/?utm_source=facebook&utm_campaign=ad7&fbclid=FB9', { db, headers: { Cookie: vid } });
  const sid = /mf_sid=[0-9a-f]{32}/.exec(cookiesOf(r2))[0];
  const body = { step: 'start', first_name: 'Dana', last_name: 'Test', email: 'dana@example.com', phone: '+15550100123', social_url: 'youtube.com/@dana', revenue: 'est_yes', sms_consent: false, utm_source: 'facebook', utm_campaign: 'ad7', landing: '/?utm_source=facebook' };
  const a = await call('https://macframes.io/api/b2b/apply', { db, method: 'POST', headers: { Cookie: `${vid}; ${sid}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await a.json();
  assert.equal(j.ok, true);
  const t = rows(db, 'SELECT * FROM mf_lead_touch')[0];
  assert.ok(t, 'touch row');
  assert.equal(t.lead_id, j.lead_id);
  assert.equal(t.visitor_id, vid.split('=')[1]);
  assert.deepEqual([t.first_source, t.first_utm_source, t.first_utm_medium, t.first_utm_campaign, t.first_referrer_host], ['youtube', 'youtube', 'video', 'vid1', 'www.youtube.com']);
  assert.deepEqual([t.last_source, t.last_utm_campaign, t.last_fbclid], ['facebook', 'ad7', 'FB9']);
  assert.equal(t.first_landing, '/?utm_source=youtube&utm_medium=video&utm_campaign=vid1');
  assert.deepEqual([t.country, t.city], ['CA', 'Kelowna']);
  assert.equal(t.visits, 2);
  assert.equal(rows(db, "SELECT COUNT(*) AS n FROM mf_events WHERE name = 'lead'")[0].n, 1, 'lead event for the funnel');
  // the lead row itself is as before
  assert.equal(rows(db, 'SELECT source FROM b2b_leads')[0].source, 'facebook');
});

// Fixed fixture: 3 human sessions (2 visitors), 1 bot, 1 team. Times in UTC; Kelowna (America/Vancouver) is UTC-7 here:
// BC's permanent daylight time in the runtime's time zone data (Node's ICU, 2026).
const FIX = {
  visits: [
    { id: 1, at: '2026-12-10T20:30:00.000Z', kind: 'page', path: '/', source: 'instagram', utm_campaign: 'reel1', country: 'CA', city: 'Kelowna', device: 'phone', browser: 'Safari', os: 'iOS', visitor_id: 'a', session_id: 's1', new_visitor: 1, new_session: 1, is_bot: 0, team: 0, is_test: 0 },
    { id: 2, at: '2026-12-10T20:35:00.000Z', kind: 'page', path: '/spec', source: 'direct', country: 'CA', city: 'Kelowna', device: 'phone', visitor_id: 'a', session_id: 's1', new_visitor: 0, new_session: 0, is_bot: 0, team: 0, is_test: 0 },
    { id: 3, at: '2026-12-11T03:00:00.000Z', kind: 'page', path: '/', source: 'youtube', utm_campaign: 'v1', country: 'US', city: 'Austin', device: 'desktop', visitor_id: 'b', session_id: 's2', new_visitor: 1, new_session: 1, is_bot: 0, team: 0, is_test: 0 },
    { id: 4, at: '2026-12-11T18:00:00.000Z', kind: 'page', path: '/', source: 'instagram', utm_campaign: 'reel1', country: 'CA', city: 'Kelowna', device: 'phone', visitor_id: 'a', session_id: 's3', new_visitor: 0, new_session: 1, is_bot: 0, team: 0, is_test: 0 },
    { id: 5, at: '2026-12-11T18:01:00.000Z', kind: 'page', path: '/booked', source: 'direct', country: 'CA', device: 'phone', visitor_id: 'a', session_id: 's3', new_visitor: 0, new_session: 0, is_bot: 0, team: 0, is_test: 0 },
    { id: 6, at: '2026-12-11T18:02:00.000Z', kind: 'page', path: '/', source: 'qc', country: 'CA', device: 'desktop', visitor_id: 'bot', session_id: 's4', new_visitor: 1, new_session: 1, is_bot: 1, team: 0, is_test: 0 },
    { id: 7, at: '2026-12-11T18:03:00.000Z', kind: 'page', path: '/', source: 'direct', country: 'CA', device: 'desktop', visitor_id: 'jon', session_id: 's5', new_visitor: 1, new_session: 1, is_bot: 0, team: 1, is_test: 0 },
    { id: 8, at: '2026-12-11T18:04:00.000Z', kind: 'redirect', path: '/apply', source: 'youtube', is_bot: 0, team: 0, is_test: 0 },
  ],
  events: [
    { at: '2026-12-10T20:31:00.000Z', name: 'vsl_play', value: 'hero', visitor_id: 'a', session_id: 's1' },
    { at: '2026-12-10T20:33:00.000Z', name: 'vsl_50', value: 'hero', visitor_id: 'a', session_id: 's1' },
    { at: '2026-12-10T20:34:00.000Z', name: 'form_start', visitor_id: 'a', session_id: 's1' },
    { at: '2026-12-11T03:01:00.000Z', name: 'vsl_play', value: 'hero', visitor_id: 'b', session_id: 's2' },
    { at: '2026-12-11T18:02:00.000Z', name: 'vsl_play', value: 'hero', visitor_id: 'bot', session_id: 's4', is_bot: 1 },
  ],
  leads: [{ lead_id: 'l_a', visitor_id: 'a', created_at: '2026-12-11T18:00:30.000Z', booked_at: null, is_test: 0 }],
  // Booked = a real Cal.com booking (signed webhook -> b2b_bookings), not the /booked page view (test/mf-booked.test.mjs).
  bookings: [{ lead_id: 'l_a', uid: 'bk_a', chain_uid: 'bk_a', status: 'booked', booked_at: '2026-12-11T18:01:30.000Z', is_test: 0 }],
};

test('Track aggregation on a fixed fixture: visits, visitors, sources, countries, Kelowna hour/weekday, funnel, recent', () => {
  assert.equal(typeof M.mfAggregate, 'function');
  const d = M.mfAggregate(FIX, { from: '2026-12-10', to: '2026-12-11' });
  assert.equal(d.totals.visits, 3, 'sessions, bot + team + redirect excluded');
  assert.equal(d.totals.visitors, 2);
  assert.equal(d.totals.pageviews, 5);
  assert.equal(d.totals.new_visitors, 2);
  assert.equal(d.totals.leads, 1);
  assert.equal(d.totals.booked, 1);
  assert.equal(d.excluded.bots, 1); assert.equal(d.excluded.team, 1);
  assert.deepEqual(d.daily.map((x) => [x.date, x.visits, x.visitors]), [['2026-12-10', 2, 2], ['2026-12-11', 1, 1]], 'Kelowna days (03:00Z Dec 11 is 20:00 Dec 10)');
  assert.deepEqual(d.by_source.map((x) => [x.key, x.visits, x.leads]), [['instagram', 2, 1], ['youtube', 1, 0]]);
  assert.deepEqual(d.by_campaign.map((x) => [x.key, x.visits]), [['reel1', 2], ['v1', 1]]);
  assert.deepEqual(d.by_country.map((x) => [x.key, x.visits]), [['CA', 2], ['US', 1]]);
  assert.deepEqual(d.by_device.map((x) => [x.key, x.visits]), [['phone', 2], ['desktop', 1]]);
  assert.equal(d.by_hour.length, 24);
  assert.equal(d.by_hour[13], 1); assert.equal(d.by_hour[20], 1); assert.equal(d.by_hour[11], 1); // 20:30Z=13:30, 03:00Z=20:00, 18:00Z=11:00
  assert.deepEqual(d.by_weekday.map((x) => x.visits), [0, 0, 0, 2, 1, 0, 0], 'Mon..Sun: Dec 10 2026 is a Thursday');
  assert.deepEqual(d.funnel.map((s) => [s.key, s.n]), [['visitors', 2], ['vsl_play', 2], ['vsl_50', 1], ['form_start', 1], ['lead', 1], ['booked', 1]]);
  assert.equal(d.funnel[1].rate, 100); assert.equal(d.funnel[2].rate, 50); assert.equal(d.funnel[5].of_first, 50);
  assert.equal(d.recent.length, 3);
  assert.equal(d.recent[0].session_id, 's3'); assert.equal(d.recent[0].lead, true); assert.deepEqual(d.recent[0].pages, ['/', '/booked']);
  assert.equal(d.recent[0].time, '2026-12-11 11:00');
  assert.deepEqual(d.recent[2].events, ['vsl_play', 'vsl_50', 'form_start']);
  // filters: source, and bots/team back in
  assert.equal(M.mfAggregate(FIX, { from: '2026-12-10', to: '2026-12-11', source: 'youtube' }).totals.visits, 1);
  const all = M.mfAggregate(FIX, { from: '2026-12-10', to: '2026-12-11', bots: true, team: true });
  assert.equal(all.totals.visits, 5); assert.equal(all.totals.visitors, 4);
});

test('Track API /dashboard/api/track2/macframes needs a sign-in', async () => {
  const r = await call('https://jonmac.ai/dashboard/api/track2/macframes?range=30d', { headers: { 'User-Agent': DESKTOP } });
  assert.equal(r.status, 401);
});

test('Track page: #track/macframes route, its read, and the section with plain labels', () => {
  assert.deepEqual(T.trackRoute('#track/macframes'), { view: 'macframes' });
  const tk = { ...T.tkState({}), range: '30d' }; // the page's range (QC 12-13)
  assert.match(T.trackPaths({ view: 'macframes' }, tk).main, /^\/track2\/macframes\?range=30d/);
  const d = M.mfAggregate ? M.mfAggregate(FIX, { from: '2026-12-10', to: '2026-12-11' }) : {};
  const html = T.renderTrack({ main: { ok: true, ...d } }, { view: 'macframes' }, {});
  for (const s of ['macframes.io', 'Visits', 'Unique visitors', 'By source', 'By campaign', 'By country', 'Hour of day (Kelowna)', 'Day of week', 'By device', 'Funnel', 'Played the video', 'Watched half', 'Started the form', 'Became a lead', 'Booked a call', 'Recent visits', 'instagram', 'Kelowna']) assert.ok(html.includes(s), s);
  assert.match(html, /data-mfsource/); assert.match(html, /data-mfbots/);
  assert.equal(T.emDashes(html), 0);
  assert.match(T.renderTrack({ main: {} }, { view: 'home' }, {}), /href="#track\/macframes"/, 'a tab on every Track view');
});

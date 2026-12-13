// Dashboard 3 Track page v2 (public/d3/js/track.js, spec t_b186ff189c6741d1 "Page layout"): routes, reads, every view
// drawn from mocked answers, ranking, filters, the controls, and the no em dash rule over the new UI files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  API, API_BASE, SEED, trackRoute, trackPaths, trackKey, trackLoad, renderTrack, rankPieces, filterPieces, tagsOf,
  trackClick, trackChange, trackInput, trackSubmit, tkState, emDashes, sparkline, rpm, dur, pct, crPct, noSourceSales,
} from '../public/d3/js/track.js';

const NOW = Date.parse('2026-11-29T18:00:00Z');
const HOME = { ok: true, totals: { views: 12500, clicks: 340, joins: 12, upsells: 3, revenue: 1234.5 }, platforms: [
  { platform: 'yt', views: 10000, clicks: 300, joins: 10, upsells: 2, revenue: 1000, pieces: 4, trend: [1, 3, 2, 5, 4, 6, 8] },
  { platform: 'ig', views: 2500, clicks: 40, joins: 2, upsells: 1, revenue: 234.5, trend: [{ date: '2026-11-23', views: 3 }, { date: '2026-11-24', views: 9 }] },
  { platform: 'pin', name: 'Pinterest', views: 7 },
] };
const PIECES = [
  { id: 1, title: 'Low views <b>big money</b>', posted_at: '2026-11-27T15:00:00Z', tags: { topic: 'ai', format: 'long' }, format: 'long', views: 100, ctr: 4.67, avd: 125, clicks: 5, joins: 2, upsells: 1, revenue: 500, thumbnail: 'https://i.ytimg.com/a.jpg' },
  { id: 2, title: 'Many clicks', posted_at: '2026-11-10T15:00:00Z', tags: { topic: 'money', format: 'short' }, format: 'short', views: 9000, clicks: 200, revenue: 500 },
  { id: 3, title: 'Most views', posted_at: '2026-11-28T15:00:00Z', tags: ['loose'], format: 'long', views: 20000, clicks: 200, revenue: 500, thumbnail: 'javascript:alert(1)' },
  { id: 4, title: 'Nothing', posted_at: '2026-09-01T15:00:00Z', tags: {}, views: 0, clicks: 0, revenue: 0 },
];
const PLATFORM = { ok: true, platform: 'yt', totals: { views: 29100, clicks: 405, joins: 2, upsells: 1, revenue: 1500 }, pieces: PIECES };
const PIECE = { ok: true, piece: { id: 1, platform: 'yt', title: 'Low views', posted_at: '2026-11-27T15:00:00Z', url: 'https://youtu.be/x', short_code: 'yt-1', tags: { topic: 'ai', hook: 'question' } },
  funnel: { views: 100, ctr: 4.67, avd: 125, clicks: 5, joins: 2, upsells: 1, revenue: 500 },
  daily: [{ date: '2026-11-27', views: 60, clicks: 3 }, { date: '2026-11-28', views: 40, clicks: 2, revenue: 500 }] };
const INSIGHTS = { ok: true, date: '2026-11-29', insights: [{ kind: 'works', text: 'Question hooks got 2x clicks' }, { kind: 'not', text: 'Long intros lose viewers' }, 'Plain string insight'], health: [{ severity: 'high', text: 'Sale with no source' }, { text: 'Link with 0 clicks after 48h' }] };
const OUTLIERS = { ok: true, outliers: [{ creator: 'Jay', title: 'Big one', url: 'https://youtube.com/watch?v=1', views: 90000, ratio: 4.25, posted_at: '2026-11-25T12:00:00Z' }], trends: ['Short tutorials are up'] };
const COLLECTORS = { ok: true, collectors: [{ name: 'YouTube', status: 'live', last_run: '2026-11-29T14:00:00Z' }, { name: 'TikTok', status: 'blocked', reason: 'Needs a TikTok app key' }] };
const COMPETITORS = { ok: true, competitors: [{ id: 7, name: 'Jay', platform: 'yt', channel_url: 'https://youtube.com/@jay' }, { id: 8, name: 'Nick', platform: 'ig', channel_url: '' }] };

const fakeGet = (answers, seen = []) => async (path) => {
  seen.push(path);
  const key = Object.keys(answers).find((k) => path.startsWith(`${API_BASE}${k}`));
  if (!key) throw new Error(`${path} answered 404`);
  return answers[key] === 401 ? { signedOut: true } : { body: answers[key] };
};
// A stand-in element: closest/matches answer for its own data-* attributes (and 'a' when it is a link).
const el = (attrs = {}, extra = {}) => {
  const sels = Object.keys(attrs).map((k) => `[data-${k}]`);
  const node = { dataset: attrs, value: '', disabled: false, isConnected: true, textContent: '', ...extra };
  node.closest = (sel) => (sels.includes(sel) || (sel === 'a' && extra.a) ? node : null);
  node.matches = (sel) => sels.includes(sel);
  return node;
};
const io = () => {
  const log = [];
  return { log, render: () => log.push('render'), reload: () => log.push('reload'), go: (h) => log.push(`go:${h}`), copy: async (t) => { log.push(`copy:${t}`); },
    send: async (m, p, b) => { log.push(`${m} ${p} ${JSON.stringify(b)}`); return { ok: true }; } };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

test('Track routes: home, platform, piece, insights, competitors', () => {
  assert.deepEqual(trackRoute('#track'), { view: 'home' });
  assert.deepEqual(trackRoute('#/Track/'), { view: 'home' });
  assert.deepEqual(trackRoute('#track/yt'), { view: 'platform', id: 'yt' });
  assert.deepEqual(trackRoute('#track/YouTube'), { view: 'platform', id: 'yt' });
  assert.deepEqual(trackRoute('#track/pin'), { view: 'platform', id: 'pin' }, 'a platform only the data has');
  assert.deepEqual(trackRoute('#track/piece/42'), { view: 'piece', id: '42' });
  assert.deepEqual(trackRoute('#track/insights'), { view: 'insights' });
  assert.deepEqual(trackRoute('#track/competitors'), { view: 'competitors' });
  for (const h of ['#track/piece/', '#track/piece/<x>', '#track/peter-collins', '#track/%E0%A4%A', '#factory', '', null]) assert.deepEqual(trackRoute(h), { view: 'home' }, String(h));
});

test('Track reads: one constants block, the range on every metrics read, filters on the platform read', async () => {
  const tk = tkState({});
  assert.equal(tk.range, '7d', '7 days is the default');
  assert.deepEqual(trackPaths({ view: 'home' }, tk), { main: '/track2/home?range=7d', skool: '/track/api/data', audit: '/track2/audit?range=7d', mrr: '/track2/mrr', recent: '/track2/sales/recent?range=7d' });
  assert.deepEqual(trackPaths({ view: 'platform', id: 'yt' }, { ...tk, range: '30d', ftag: 'topic:ai', fformat: 'long', sort: 'views' }), { main: '/track2/platforms/yt?range=30d&tag=topic%3Aai&format=long' });
  assert.deepEqual(trackPaths({ view: 'piece', id: '9' }, { ...tk, range: 'custom', from: '2026-11-01', to: '2026-11-20' }), { main: '/track2/pieces/9?range=custom&from=2026-11-01&to=2026-11-20', skool: '/track/api/data' });
  assert.deepEqual(trackPaths({ view: 'piece', id: '9' }, { ...tk, range: 'custom', from: '', to: '' }), { main: '/track2/pieces/9?range=7d', skool: '/track/api/data' }, 'custom without both dates reads 7 days');
  assert.deepEqual(trackPaths({ view: 'insights' }, tk), { main: API.insights, outliers: API.outliers, collectors: API.collectors });
  assert.deepEqual(trackPaths({ view: 'competitors' }, tk), { main: API.competitors, outliers: API.outliers });
  assert.equal(trackKey({ view: 'platform', id: 'yt' }, { ...tk, sort: 'views' }), trackKey({ view: 'platform', id: 'yt' }, tk), 'sorting does not re-read');
  assert.equal(API.pieceTags(5), '/track2/pieces/5/tags');
  const seen = [];
  const d = await trackLoad({ view: 'insights' }, tk, fakeGet({ '/track2/insights': INSIGHTS, '/track2/outliers': OUTLIERS }, seen));
  assert.deepEqual(seen.sort(), ['/dashboard/api/track2/collectors', '/dashboard/api/track2/filters', '/dashboard/api/track2/insights', '/dashboard/api/track2/outliers']);
  assert.equal(d.failed, undefined);
  assert.equal(d.collectors.failed, true, 'a failed side read stays in its own slot');
  assert.equal((await trackLoad({ view: 'home' }, tk, fakeGet({}))).failed, true);
  assert.equal((await trackLoad({ view: 'home' }, tk, fakeGet({ '/track2/home': { ok: false, error: 'x' } }))).failed, true);
  assert.equal((await trackLoad({ view: 'home' }, tk, fakeGet({ '/track2/home': 401 }))).signedOut, true);
});

test('Rank: revenue, then clicks, then views; a column sort comes first; filters by tag, format and post date', () => {
  assert.deepEqual(rankPieces(PIECES).map((p) => p.id), [3, 2, 1, 4], 'revenue ties, then clicks ties, then views');
  assert.deepEqual(rankPieces(PIECES, 'views', 'desc').map((p) => p.id), [3, 2, 1, 4]);
  assert.deepEqual(rankPieces(PIECES, 'views', 'asc').map((p) => p.id), [4, 1, 2, 3]);
  assert.deepEqual(rankPieces(PIECES, 'title', 'asc').map((p) => p.id), [1, 2, 3, 4]);
  assert.deepEqual(rankPieces(PIECES, 'rpm', 'desc').map((p) => p.id), [1, 2, 3, 4]);
  assert.deepEqual(filterPieces(PIECES, { ftag: 'topic:ai' }, NOW).map((p) => p.id), [1]);
  assert.deepEqual(filterPieces(PIECES, { ftag: 'loose' }, NOW).map((p) => p.id), [3]);
  assert.deepEqual(filterPieces(PIECES, { fformat: 'long' }, NOW).map((p) => p.id), [1, 3]);
  assert.deepEqual(filterPieces(PIECES, { fposted: '7' }, NOW).map((p) => p.id), [1, 3]);
  assert.deepEqual(tagsOf({ cta: 'join', topic: 'ai', x: '' }), [{ key: 'topic', value: 'ai' }, { key: 'cta', value: 'join' }]);
  assert.equal(rpm(500, 100), '$5,000');
  assert.equal(rpm(1, 3), 'n/a'); // 3 views: too few for Rev / 1K
  assert.equal(rpm(5, 0), 'n/a');
  assert.equal(dur(125), '2:05');
  assert.equal(pct(4.67), '4.7%');
  assert.match(sparkline([1, 2, 3]), /<polyline points="0,21 60,11 120,2">/);
  assert.match(sparkline([]), /No trend yet/);
});

test('Home: totals row, one tile per platform (the 7, plus any in the data) with a trend, a tile opens its platform', () => {
  const html = renderTrack({ main: HOME }, trackRoute('#track'), {});
  assert.match(html, /<h1>Track<\/h1>/);
  assert.match(html, /<span class="mut">Views<\/span><b>12,500<\/b>[\s\S]*<span class="mut">Revenue<\/span><b>\$1,234\.50<\/b>/);
  for (const [c, name] of [['yt', 'YouTube'], ['ig', 'Instagram'], ['tt', 'TikTok'], ['li', 'LinkedIn'], ['fb', 'Facebook'], ['x', 'X'], ['th', 'Threads'], ['pin', 'Pinterest']]) {
    assert.match(html, new RegExp(`data-tkgo="track/${c}" aria-label="Open ${name}"`), name);
  }
  assert.equal((html.match(/class="tkspark"/g) || []).length, 2, 'a trend line where there are days');
  assert.match(html, /4 pieces/);
  assert.equal((html.match(/aria-pressed="true"/g) || []).length, 1);
  assert.match(html, /data-tkrange="7d" aria-pressed="true">7 days</);
  for (const l of ['30 days', '90 days', 'All time', 'Custom']) assert.match(html, new RegExp(`>${l}</button>`));
  const none = renderTrack({ main: {} }, { view: 'home' }, {});
  assert.match(none, /No posts tracked\. Why: see Insights\./, 'a platform with no pieces says so');
  assert.doesNotMatch(none, /<b>0<\/b> views/, 'planted: an untracked platform never shows 0 views');
  assert.match(renderTrack(null, { view: 'home' }, {}), /Loading Track/);
  assert.match(renderTrack({ failed: true }, { view: 'home' }, {}), /Could not load Track\. It tries again when you open this page\./);
  assert.match(renderTrack({ main: {} }, { view: 'home' }, { tk: { ...tkState({}), range: 'custom' } }), /data-tkfrom[\s\S]*data-tkto[\s\S]*data-tkapply>Apply/);
});

test('Platform: KPI cards, sortable table with YouTube CTR and AVD, filters, safe thumbnails, escaped titles', () => {
  const html = renderTrack({ main: PLATFORM }, trackRoute('#track/yt'), {}, NOW);
  assert.match(html, /<a href="#track">All platforms<\/a> \/ YouTube/);
  assert.match(html, /<b>29,100<\/b>/);
  for (const k of ['title', 'posted', 'views', 'ctr', 'avd', 'clicks', 'joins', 'cr', 'upsells', 'revenue', 'rpm']) assert.match(html, new RegExp(`data-tksort="${k}"`), k);
  assert.match(html, />Tags<\/th>/);
  assert.match(html, /<td class="r">4\.7%<\/td><td class="r">2:05<\/td>/);
  assert.match(html, /<td class="r">\$5,000<\/td><\/tr>/, 'revenue per 1,000 views');
  const at = (id) => html.indexOf(`data-tkgo="track/piece/${id}"`);
  assert.ok(at(3) < at(2) && at(2) < at(1) && at(1) < at(4), 'ranked rows');
  assert.match(html, /Low views &lt;b&gt;big money&lt;\/b&gt;/);
  assert.doesNotMatch(html, /<b>big money<\/b>|javascript:|undefined|NaN/);
  assert.match(html, /<img class="tkthumb" src="https:\/\/i\.ytimg\.com\/a\.jpg"/);
  assert.match(html, /<select data-tkftag><option value="" selected>All tags<\/option><option value="topic:ai">Topic: ai<\/option>/);
  assert.match(html, /<select data-tkfposted>[\s\S]*Last 7 days/);
  assert.match(html, /<select data-tkfformat>[\s\S]*<option value="carousel">Carousel<\/option>/);
  assert.match(html, /4 of 4/);
  const ig = renderTrack({ main: { ...PLATFORM, platform: 'ig' } }, trackRoute('#track/ig'), {}, NOW);
  assert.doesNotMatch(ig, /data-tksort="ctr"|data-tksort="avd"/, 'CTR and AVD are YouTube only');
  assert.match(renderTrack({ main: { pieces: [] } }, trackRoute('#track/tt'), {}, NOW), /No data yet/);
  assert.match(renderTrack({ main: PLATFORM }, trackRoute('#track/yt'), { tk: { ...tkState({}), fformat: 'carousel' } }, NOW), /No pieces match these filters/);
  const sorted = renderTrack({ main: PLATFORM }, trackRoute('#track/yt'), { tk: { ...tkState({}), sort: 'views', dir: 'asc' } }, NOW);
  assert.match(sorted, /aria-sort="ascending"><button type="button" class="tksort" data-tksort="views">Views &#9650;/);
});

test('Piece: funnel, day by day chart, tracking link with Copy, editable tags', () => {
  const html = renderTrack({ main: PIECE }, trackRoute('#track/piece/1'), {}, NOW);
  const funnel = html.slice(html.indexOf('class="tkfunnel"'));
  let at = -1;
  for (const [l, v] of [['Views', '100'], ['CTR', '4.7%'], ['AVD', '2:05'], ['Total Clicks', '5'], ['Sales', '2'], ['Sales CR C→S', '40.0%'], ['Upsells', 'not connected'], ['Revenue', '$500']]) {
    const i = funnel.indexOf(`<span class="mut">${l}</span><b>${v}</b>`);
    assert.ok(i > at, `${l} in order`); at = i;
  }
  assert.equal((html.match(/class="tkbar"/g) || []).length, 2);
  assert.match(html, /title="2026-11-28: 40 views, 2 clicks, \$500"/);
  assert.match(html, /<code>https:\/\/jonmac\.ai\/go\/yt-1<\/code><button type="button" class="btn sm" data-tkcopy="https:\/\/jonmac\.ai\/go\/yt-1">Copy<\/button>/);
  assert.match(html, /data-tktagform="1"/);
  assert.match(html, /<input name="topic" data-tktag="topic" value="ai"/);
  assert.match(html, /<input name="hook" data-tktag="hook" value="question"/);
  assert.match(html, /<input name="cta" data-tktag="cta" value=""/);
  assert.match(html, /<a href="#track\/yt">YouTube<\/a>/);
  const bare = renderTrack({ main: { piece: { id: 2, platform: 'ig' } } }, trackRoute('#track/piece/2'), {});
  assert.match(bare, /No daily numbers yet/);
  assert.match(bare, /No tracking link yet/);
  assert.doesNotMatch(bare, />CTR<|>AVD</);
});

test('Insights: daily insights, tracking health, outliers and trends, collectors live or blocked with the reason', () => {
  const html = renderTrack({ main: INSIGHTS, outliers: OUTLIERS, collectors: COLLECTORS }, trackRoute('#track/insights'), {});
  assert.match(html, /<span class="pill ok">Works<\/span> Question hooks got 2x clicks/);
  assert.match(html, /<span class="pill bad">Not working<\/span> Long intros lose viewers/);
  assert.match(html, /<li>Plain string insight<\/li>/);
  assert.match(html, /<span class="pill bad">Fix<\/span> Sale with no source/);
  assert.match(html, /<span class="pill warn">Check<\/span> Link with 0 clicks after 48h/);
  assert.match(html, /<b>Jay<\/b> <a href="https:\/\/youtube\.com\/watch\?v=1"[^>]*>Big one<\/a> <span class="mut">90,000 views, 4\.3x the median, Nov 25, 2026<\/span>/);
  assert.match(html, /<li>Short tutorials are up<\/li>/);
  assert.match(html, /<span class="pill ok">Live<\/span> <b>YouTube<\/b>/);
  assert.match(html, /<span class="pill bad">Blocked<\/span> <b>TikTok<\/b> <span class="mut">Needs a TikTok app key<\/span>/);
  assert.doesNotMatch(html, /data-tkrange/, 'no date range on Insights');
  const none = renderTrack({ main: {}, outliers: {}, collectors: { failed: true } }, trackRoute('#track/insights'), {});
  for (const t of ['No insights yet', 'No tracking issues', 'No outliers yet', 'No trend notes yet', 'Could not read the collectors']) assert.match(none, new RegExp(t));
});

test('Competitors: watch list with Remove, add form, the starting 8 not yet added, outliers and trends', () => {
  const html = renderTrack({ main: COMPETITORS, outliers: OUTLIERS }, trackRoute('#track/competitors'), {});
  assert.match(html, /<b>Jay<\/b> <span class="mut">YouTube<\/span> <a href="https:\/\/youtube\.com\/@jay"[^>]*>Channel<\/a> <button type="button" class="btn sm dis" data-tkdel="7"/);
  assert.match(html, /data-tkdel="8"/);
  assert.match(html, /<form class="tkcompform" data-tkcompform>/);
  for (const s of SEED.filter((x) => x !== 'Jay' && x !== 'Nick')) assert.match(html, new RegExp(`data-tkseed="${s}"`));
  assert.doesNotMatch(html, /data-tkseed="(Jay|Nick)"/);
  assert.match(html, /Competitor outliers[\s\S]*Big one[\s\S]*Trend notes/);
  assert.deepEqual(SEED, ['Jay', 'Nick', 'Duncan', 'Jack', 'Chase', 'Joseph', 'Zane', 'Robo']);
  assert.match(renderTrack({ main: { competitors: [] }, outliers: {} }, trackRoute('#track/competitors'), {}), /No creators on the watch list yet/);
});

test('Today and Yesterday buttons render first and send range=today / range=yesterday (t_track-today-yesterday)', () => {
  const html = renderTrack({ main: HOME }, trackRoute('#track'), {});
  assert.match(html, /role="group" aria-label="Date range"><button type="button" data-tkrange="today" aria-pressed="false">Today<\/button><button type="button" data-tkrange="yesterday" aria-pressed="false">Yesterday<\/button><button type="button" data-tkrange="this_month" aria-pressed="false">This month<\/button><button type="button" data-tkrange="last_month" aria-pressed="false">Last month<\/button><button type="button" data-tkrange="7d" aria-pressed="true">/);
  for (const r of ['today', 'yesterday']) {
    const ui = {}; const x = io();
    assert.ok(trackClick({ target: el({ tkrange: r }) }, ui, x));
    assert.deepEqual([ui.tk.range, x.log], [r, [`go:#track?range=${r}`]], 'the range goes in the link (t_2fc16a7e94424c35)');
    assert.match(renderTrack({ main: HOME }, trackRoute('#track'), ui), new RegExp(`data-tkrange="${r}" aria-pressed="true"`));
    for (const h of ['#track', '#track/yt', '#track/piece/7']) assert.ok(trackPaths(trackRoute(h), ui.tk).main.endsWith(`?range=${r}`), `${h}: ${trackPaths(trackRoute(h), ui.tk).main}`);
  }
});

test('Controls: range re-reads, sort only redraws, copy, open, seed, remove, filters, tag save and add', async () => {
  const ui = {};
  let x = io();
  assert.ok(trackClick({ target: el({ tkrange: '30d' }) }, ui, x));
  assert.equal(ui.tk.range, '30d'); assert.deepEqual(x.log, ['go:#track?range=30d'], 'the range goes in the link, which re-reads');
  x = io(); trackClick({ target: el({ tkrange: 'custom' }) }, ui, x); assert.deepEqual(x.log, ['render'], 'custom waits for Apply');
  x = io(); trackClick({ target: el({ tkapply: '' }) }, ui, x); assert.deepEqual(x.log, [], 'Apply needs both dates');
  trackInput({ target: el({ tkfrom: '' }, { value: '2026-11-01' }) }, ui); trackChange({ target: el({ tkto: '' }, { value: '2026-11-20' }) }, ui, x);
  x = io(); trackClick({ target: el({ tkapply: '' }) }, ui, x); assert.deepEqual(x.log, ['go:#track?range=custom&from=2026-11-01&to=2026-11-20'], 'Apply puts the custom range in the link');
  x = io(); trackClick({ target: el({ tksort: 'views' }) }, ui, x); assert.deepEqual([ui.tk.sort, ui.tk.dir, x.log], ['views', 'desc', ['render']]);
  trackClick({ target: el({ tksort: 'views' }) }, ui, x); assert.equal(ui.tk.dir, 'asc');
  x = io(); const cp = el({ tkcopy: 'https://jonmac.ai/go/yt-1' }); trackClick({ target: cp }, ui, x); await tick();
  assert.deepEqual(x.log, ['copy:https://jonmac.ai/go/yt-1']); assert.equal(cp.textContent, 'Copied');
  x = io(); trackClick({ target: el({ tkgo: 'track/ig' }) }, ui, x); assert.deepEqual(x.log, ['go:track/ig']);
  x = io(); assert.ok(trackClick({ target: el({ tkgo: 'track/ig' }, { a: true }) }, ui, x)); assert.deepEqual(x.log, [], 'a link inside opens on its own');
  x = io(); trackClick({ target: el({ tkseed: 'Zane' }) }, ui, x); assert.equal(ui.tk.comp.name, 'Zane');
  x = io(); trackClick({ target: el({ tkdel: '7' }) }, ui, x); await tick();
  assert.deepEqual(x.log, ['DELETE /track2/competitors/7 undefined', 'reload']);
  assert.equal(trackClick({ target: el({}) }, ui, x), false);
  x = io(); trackChange({ target: el({ tkftag: '' }, { value: 'topic:ai' }) }, ui, x); trackChange({ target: el({ tkfposted: '' }, { value: '7' }) }, ui, x);
  assert.deepEqual([ui.tk.ftag, ui.tk.fposted, x.log], ['topic:ai', '7', ['reload', 'render']]);
  // Tags: typing keeps the other stored tags, Save sends PATCH { tags } with only the filled ones.
  trackInput({ target: el({ tktag: 'cta' }, { value: 'join skool' }) }, ui, PIECE.piece);
  assert.deepEqual(ui.tk.tags, { topic: 'ai', hook: 'question', format: '', length: '', cta: 'join skool' });
  x = io(); let prevented = false;
  const form = el({ tktagform: '1' }, { elements: { topic: { value: 'ai ' }, hook: { value: 'question' }, format: { value: '' }, length: { value: '' }, cta: { value: 'join skool' } } });
  assert.ok(trackSubmit({ target: form, preventDefault: () => { prevented = true; } }, ui, x)); await tick();
  assert.ok(prevented);
  assert.deepEqual(x.log, ['render', 'PATCH /track2/pieces/1/tags {"tags":{"topic":"ai","hook":"question","cta":"join skool"}}', 'reload']);
  assert.equal(ui.tk.msg, 'Saved'); assert.equal(ui.tk.tags, null);
  // Add a creator.
  trackInput({ target: el({ tkcomp: 'channel_url' }, { value: 'https://youtube.com/@zane' }) }, ui);
  x = io(); trackSubmit({ target: el({ tkcompform: '' }), preventDefault() {} }, ui, x); await tick();
  assert.deepEqual(x.log, ['POST /track2/competitors {"name":"Zane","platform":"yt","channel_url":"https://youtube.com/@zane"}', 'reload']);
  assert.deepEqual(ui.tk.comp, { name: '', platform: 'yt', channel_url: '' });
  assert.equal(ui.tk.msg, 'Added Zane');
});

test('Track is wired into the shell and styled on the theme variables, mobile included', () => {
  const app = readFileSync(new URL('../public/d3/js/app.js', import.meta.url), 'utf8');
  assert.match(app, /renderTrack\(S\.track, trackRoute\(location\.hash\), S\.ui\)/);
  assert.match(app, /const t = await trackLoad\(route, tkState\(S\.ui\), getJson\);/);
  assert.match(app, /if \(page\(\) === 'track'\) \{ trackClick\(e, S\.ui, trackIo\(\)\); return; \}/);
  assert.match(app, /if \(page\(\) === 'track'\) trackChange\(e, S\.ui, trackIo\(\)\);/);
  assert.match(app, /if \(page\(\) === 'track'\) trackSubmit\(e, S\.ui, trackIo\(\)\);/);
  assert.match(app, /page\(\) === 'track' && trackInput\(e, S\.ui, S\.track\?\.main\?\.piece\)/);
  // The old Track reader is kept only for #track-old (track-legacy.js), linked from the new page.
  assert.match(app, /if \(p === 'track-old'\) \{ main\.innerHTML = `\$\{note\}\$\{renderOldTrack\(S\.oldTrack, oldTrackSub\(location\.hash\), oldTrack\?\.track\)\}`; return; \}/);
  assert.match(readFileSync(new URL('../public/d3/js/track.js', import.meta.url), 'utf8'), /<a href="#track-old">Old Track page<\/a>/);
  assert.doesNotMatch(app.slice(0, app.indexOf('// Old Track page (#track-old)')) + app.slice(app.indexOf('// Track v2: the view'), app.length), /snapshot\?pages=track/, 'only the #track-old reader reads the old snapshot');
  const css = readFileSync(new URL('../public/d3/css/d3.css', import.meta.url), 'utf8');
  const tk = css.slice(css.indexOf('/* Track page'), css.indexOf('/* Hyper page'));
  assert.ok(tk.length > 1500, 'the Track rules are there');
  assert.doesNotMatch(tk, /#[0-9a-f]{3,6}\b/i, 'Track uses only the theme variables, so it follows light and dark');
  assert.match(tk, /@media \(max-width:640px\)\{[\s\S]*\.d3 \.tkv2 \.tktiles\{grid-template-columns:1fr\}/);
  for (const line of tk.split('\n').filter((l) => /\{/.test(l) && !/^\s*(\/\*|@|\})/.test(l))) assert.match(line, /^\s*\.d3 \.tkv2/, `scoped to the Track page: ${line.slice(0, 60)}`);
});

test('No em dashes in the Track UI: the check catches a planted one, and the files and every view have none', () => {
  // Planted fault: an em dash in copy must be caught, in a string and in a drawn view.
  const DASH = String.fromCharCode(0x2014);
  assert.equal(emDashes(`No data ${DASH} yet`), 1);
  assert.equal(emDashes(renderTrack({ main: { piece: { id: 1, title: `Bad ${DASH} copy` } } }, { view: 'piece', id: '1' }, {})), 2, 'the crumb and the heading');
  assert.equal(emDashes('No data yet - plain hyphen'), 0);
  const js = readFileSync(new URL('../public/d3/js/track.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../public/d3/css/d3.css', import.meta.url), 'utf8');
  assert.equal(emDashes(js), 0, 'track.js');
  assert.equal(emDashes(css.slice(css.indexOf('/* Track page'), css.indexOf('/* Hyper page'))), 0, 'the Track CSS');
  assert.doesNotMatch(js, /&mdash;|&#8212;/, 'no em dash written as an entity');
  const views = [
    renderTrack(null, { view: 'home' }, {}), renderTrack({ failed: true }, { view: 'home' }, {}),
    renderTrack({ main: HOME }, { view: 'home' }, {}), renderTrack({ main: {} }, { view: 'home' }, { tk: { ...tkState({}), range: 'custom' } }),
    renderTrack({ main: PLATFORM }, { view: 'platform', id: 'yt' }, {}, NOW), renderTrack({ main: {} }, { view: 'platform', id: 'x' }, {}, NOW),
    renderTrack({ main: PIECE }, { view: 'piece', id: '1' }, {}), renderTrack({ main: {} }, { view: 'piece', id: '1' }, {}),
    renderTrack({ main: INSIGHTS, outliers: OUTLIERS, collectors: COLLECTORS }, { view: 'insights' }, {}), renderTrack({ main: {} }, { view: 'insights' }, {}),
    renderTrack({ main: COMPETITORS, outliers: OUTLIERS }, { view: 'competitors' }, {}), renderTrack({ main: {} }, { view: 'competitors' }, {}),
  ];
  for (const [i, v] of views.entries()) {
    assert.equal(emDashes(v), 0, `view ${i}`);
    assert.doesNotMatch(v, /&mdash;|&#8212;|undefined|NaN|\[object Object\]/, `view ${i}`);
  }
});

// t_b186ff189c6741d1: Sales (not Joins), CR = sales / clicks, upsells "not connected" until Commas is live, home panel from home.links.
test('Track numbers: Sales + CR on totals, tiles and panel; upsells not connected; lead-capture note in Insights', () => {
  const home = { ok: true, totals: { views: 0, clicks: 200, leads: 3, joins: 5, upsells: 0, revenue: 150, no_source: 2 }, wired: { upsells: false, leads: true }, links: { count: 9, clicks: 180, leads: 3 },
    platforms: [{ code: 'yt', name: 'YouTube', clicks: 100, joins: 3, upsells: 0, revenue: 90 }, { code: 'other', name: 'Other / no source', clicks: 0, joins: 2, upsells: 0, revenue: 60 }] };
  const html = renderTrack({ main: home }, trackRoute('#track'), {}, NOW);
  assert.doesNotMatch(html, /Joins|> joins/);
  assert.match(html, /<span class="mut">Sales<\/span><b>5<\/b>/);
  assert.match(html, /<span class="mut">Sales CR C→S<\/span><b>2\.5%<\/b>/); // 5 / 200
  assert.match(html, /<b>3\.0%<\/b> sales CR/); // YouTube tile 3 / 100
  assert.match(html, /<b>n\/a<\/b> sales CR/); // Other tile: no clicks
  assert.match(html, /Other \/ no source/);
  assert.match(html, /<span class="mut">Upsells<\/span><b>not connected<\/b>/);
  const panel = html.slice(html.lastIndexOf('Skool short links'));
  for (const [l, v] of [['Short links', '9'], ['Total Clicks', '180'], ['Sales', '5'], ['Sales CR C→S', '2.8%'], ['No source', '2']]) assert.match(panel, new RegExp(`<span class="mut">${l}</span><b>${v.replace('.', '\.')}</b>`), l);
  const on = renderTrack({ main: { ...home, wired: { upsells: true } } }, trackRoute('#track'), {}, NOW);
  assert.match(on, /<span class="mut">Upsells<\/span><b>0 &middot; \$0<\/b>/);
  const paid = renderTrack({ main: { ...home, totals: { ...home.totals, upsells: 3, upsell_revenue: 1291 }, wired: { upsells: true } } }, trackRoute('#track'), {}, NOW);
  assert.match(paid, /<span class="mut">Upsells<\/span><b>3 &middot; \$1,291<\/b>/); // count and $ (the $ is inside Revenue)
  assert.match(paid, /<span class="mut">Sales CR C→S<\/span><b>2\.5%<\/b>/); // Sales CR still sales / clicks
  const ins = renderTrack({ main: { ok: true, insights: [], health: { lead_capture: 'Lead capture is off since 11-25' } } }, trackRoute('#track/insights'), {});
  assert.match(ins, /Lead capture is off since 11-25/);
});

// t_b186ff189c6741d1 fix2: CR with no clicks is plain ASCII "n/a"; the panel No source row is the Other tile's sales.
test('Track fix2: track.js is plain ASCII and CR reads n/a with no clicks', () => {
  const bytes = readFileSync(new URL('../public/d3/js/track.js', import.meta.url));
  const bad = (b) => [...b].findIndex((x) => x > 0x7f);
  assert.equal(bad(bytes), -1, 'non-ASCII byte in track.js');
  assert.notEqual(bad(Buffer.concat([bytes, Buffer.from([0x97])])), -1); // planted cp1252 em dash is caught
  assert.equal(crPct(3, 0), 'n/a');
});
test('Track fix2: panel No source matches the Other / no source tile sales on every range', () => {
  for (const n of [3, 10, 12, 12]) {
    const home = { ok: true, totals: { clicks: 5, joins: n + 1, revenue: 0, no_source: 0 }, wired: {}, links: { count: 1, clicks: 5, leads: 0 },
      platforms: [{ code: 'yt', name: 'YouTube', clicks: 5, joins: 1 }, { code: 'other', name: 'Other / no source', clicks: 0, joins: n }] };
    const html = renderTrack({ main: home }, trackRoute('#track'), {}, NOW);
    const panel = html.slice(html.lastIndexOf('Skool short links'));
    assert.equal((panel.match(/<span class="mut">No source<\/span><b>(\d+)<\/b>/) || [])[1], String(n));
    assert.notEqual(noSourceSales({ totals: { no_source: 0 } }), n); // planted fault: the old totals.no_source (0) would not match the tile
  }
});

test('planted: recent sales show the match text under the confidence, muted; unmatched rows show none', async () => {
  const { recentSalesCard } = await import('../public/d3/js/track.js');
  const html = recentSalesCard({ sales: [
    { time: '2026-12-03 14:37', kind: 'join', amount: 9, source: 'Skool', joined_from: 'YouTube', piece: { id: 85, title: 'I Tested Gemini 4 Neon' }, confidence: 'medium', match: "Skool says joined from YouTube, and this piece's short link was the last one clicked" },
    { time: '2026-12-01 10:00', kind: 'renewal', amount: 9, source: 'Skool', piece: null, confidence: 'no source', match: 'no source', unmatched: 'Unmatched (Skool says nothing)' }] });
  assert.match(html, /I Tested Gemini 4 Neon/);
  assert.match(html, /<div class="mut" style="font-size: 12px">Skool says joined from YouTube/);
  assert.equal((html.match(/class="mut" style="font-size: 12px"/g) || []).length, 1);
});

// macframes.io Track top card row: only 5 cards (card t_b86797f4a8094227, Jon 12-12: "I only need these cards there:
// Clicks, Leads, CR, Booked calls, CR"). Clicks = visits (sessions), Leads = sent form, CR = leads / clicks,
// Booked calls = real Cal.com booking (mf-booked), CR = booked / leads. Percent with 1 decimal, "-" on a zero base.
// Unique visitors, New visitors and Page views stay in the data but are not cards in that row.
import test from 'node:test';
import assert from 'node:assert/strict';
import './dnsstub.mjs';

const M = await import('../src/mftrack.js');
const T = await import('../public/d3/js/track.js');

const V = (id, sid, vid, at, path = '/', extra = {}) => ({ id, at, kind: 'page', path, source: 'youtube', utm_campaign: null, country: 'CA', city: 'Kelowna', device: 'mobile', browser: 'Safari', os: 'iOS', visitor_id: vid, session_id: sid, new_visitor: 1, new_session: 1, is_bot: 0, team: 0, is_test: 0, ...extra });
const at = (i) => new Date(Date.UTC(2026, 11, 10, 17, 0, 0) + i * 60000).toISOString();

// 40 real sessions (s0..s39, each of visitors v0..v39), s0..s4 also have a 2nd page view (page views 45, clicks 40),
// plus a bot session, a team session and a test session, each with a lead and a booking that must not count.
function fixture({ visits = 40, leads = 3, booked = 1 } = {}) {
  const vs = [];
  let id = 1;
  for (let i = 0; i < visits; i++) {
    vs.push(V(id++, `s${i}`, `v${i}`, at(i)));
    if (i < 5) vs.push(V(id++, `s${i}`, `v${i}`, at(i).replace(':00.000Z', ':30.000Z'), '/spec', { new_session: 0, new_visitor: 0 }));
  }
  vs.push(V(id++, 'sBOT', 'BOT', at(50), '/', { is_bot: 1 }), V(id++, 'sTEAM', 'TEAM', at(51), '/', { team: 1 }), V(id++, 'sQC', 'QC', at(52), '/', { is_test: 1 }));
  const ls = [];
  for (let i = 0; i < leads; i++) ls.push({ lead_id: `l${i}`, visitor_id: `v${i}`, created_at: at(i).replace(':00.000Z', ':40.000Z'), is_test: 0 });
  ls.push({ lead_id: 'lBOT', visitor_id: 'BOT', created_at: at(50).replace(':00.000Z', ':40.000Z'), is_test: 0 },
    { lead_id: 'lTEAM', visitor_id: 'TEAM', created_at: at(51).replace(':00.000Z', ':40.000Z'), is_test: 0 },
    { lead_id: 'lQC', visitor_id: 'QC', created_at: at(52).replace(':00.000Z', ':40.000Z'), is_test: 1 });
  const bs = [];
  for (let i = 0; i < booked; i++) bs.push({ lead_id: `l${i}`, uid: `u${i}`, chain_uid: `u${i}`, status: 'booked', booked_at: at(i).replace(':00.000Z', ':50.000Z'), is_test: 0 });
  bs.push({ lead_id: 'lBOT', uid: 'uB', chain_uid: 'uB', status: 'booked', booked_at: at(50).replace(':00.000Z', ':50.000Z'), is_test: 0 },
    { lead_id: 'lTEAM', uid: 'uT', chain_uid: 'uT', status: 'booked', booked_at: at(51).replace(':00.000Z', ':50.000Z'), is_test: 0 },
    { lead_id: 'lQC', uid: 'uQ', chain_uid: 'uQ', status: 'booked', booked_at: at(52).replace(':00.000Z', ':50.000Z'), is_test: 1 });
  return { visits: vs, events: [], leads: ls, bookings: bs };
}
const render = (fix, opts = {}) => {
  const d = M.mfAggregate(fix, { from: '2026-12-10', to: '2026-12-11', ...opts });
  return { d, html: T.renderTrack({ main: { ok: true, ...d } }, { view: 'macframes' }, { tk: { mf: { range: '30d' } } }) };
};
// The first .tkstats row of the macframes.io card = the top card row.
function topRow(html) {
  const i = html.indexOf('<div class="tkstats');
  assert.ok(i >= 0, 'top card row exists');
  let depth = 0; let j = i;
  const re = /<\/?div\b[^>]*>/g;
  re.lastIndex = i;
  for (let m; (m = re.exec(html));) { depth += m[0][1] === '/' ? -1 : 1; if (depth === 0) { j = m.index + m[0].length; break; } }
  const row = html.slice(i, j);
  const cards = [...row.matchAll(/<div class="tkstat[^"]*"><span class="mut">([^<]*)<\/span><b>([^<]*)<\/b>(?:<small class="mut tkhint">([^<]*)<\/small>)?<\/div>/g)].map((m) => ({ label: m[1], value: m[2], hint: m[3] || '' }));
  return { row, cards };
}

test('top card row: exactly Clicks, Leads, CR, Booked calls, CR in that order, with the right values', () => {
  const { d, html } = render(fixture());
  assert.equal(d.totals.visits, 40);
  assert.equal(d.totals.pageviews, 45);
  const { row, cards } = topRow(html);
  assert.equal((row.match(/class="tkstat[ "]/g) || []).length, 5, 'exactly 5 cards');
  assert.deepEqual(cards.map((c) => c.label), ['Clicks', 'Leads', 'CR', 'Booked calls', 'CR']);
  assert.deepEqual(cards.map((c) => c.value), ['40', '3', '7.5%', '1', '33.3%']);
  assert.deepEqual(cards.map((c) => c.hint), ['', '', 'leads / clicks', '', 'booked / leads']);
});

test('removed cards are not in the top row (data kept)', () => {
  const { d, html } = render(fixture());
  const { row } = topRow(html);
  for (const s of ['Unique visitors', 'New visitors', 'Page views', 'Visits<', 'Cancelled', 'Lead rate', 'Booked rate']) assert.ok(!row.includes(s), s);
  assert.equal(d.totals.visitors, 40);
  assert.ok('new_visitors' in d.totals);
});

test('CR shows "-" when the base is 0 and 1 decimal otherwise', () => {
  assert.deepEqual(topRow(render(fixture({ visits: 0, leads: 0, booked: 0 })).html).cards.map((c) => c.value), ['0', '0', '-', '0', '-']);
  assert.deepEqual(topRow(render(fixture({ visits: 5, leads: 0, booked: 0 })).html).cards.map((c) => c.value), ['5', '0', '0.0%', '0', '-']);
  assert.deepEqual(topRow(render(fixture({ visits: 3, leads: 3, booked: 3 })).html).cards.map((c) => c.value), ['3', '3', '100.0%', '3', '100.0%']);
  assert.deepEqual(topRow(render(fixture({ visits: 6, leads: 2, booked: 0 })).html).cards.map((c) => c.value), ['6', '2', '33.3%', '0', '0.0%']);
});

test('bots, team and test rows are left out by default; filters still apply', () => {
  const all = topRow(render(fixture(), { bots: true, team: true }).html).cards.map((c) => c.value);
  assert.deepEqual(all, ['42', '5', '11.9%', '3', '60.0%']); // + bot + team; test never
  // the source filter changes the row the same way (the date range is applied in the SQL read, mfTrackView)
  assert.deepEqual(topRow(render(fixture(), { source: 'facebook' }).html).cards.map((c) => c.value), ['0', '0', '-', '0', '-']);
  assert.deepEqual(topRow(render(fixture(), { source: 'youtube' }).html).cards.map((c) => c.value), ['40', '3', '7.5%', '1', '33.3%']);
});

test('time on site is not in the top row; the rest of the section is still there', () => {
  const { html } = render(fixture());
  const { row } = topRow(html);
  assert.ok(!/time on site/i.test(row));
  for (const s of ['Time on site', 'Funnel', 'Visits per day', 'By source', 'Recent visits']) assert.ok(html.includes(s), s);
});

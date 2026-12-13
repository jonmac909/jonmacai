// Track tab QC faults (card t_2fc16a7e94424c35, 12-13): (1) the macframes.io tab kept its own Dates select at 30 days and
// ignored the page's date pills and range=; (2) the Short links and Leads crumb said "All platforms / Short links" with
// YouTube picked. Each test fails on the old code.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/d3/js/track.js';
const { renderTrack, trackRoute, trackPaths, trackClick, tkState, hashRange } = T;

const withHash = (hash, fn) => { const old = globalThis.location; globalThis.location = { hash }; try { return fn(); } finally { globalThis.location = old; } };
const mfData = { main: { ok: true, totals: { visits: 5 } }, replies: { ok: true, rows: [] } };

test('fault 1: the macframes.io tab follows the page range (range=, pills), with one date control', () => {
  for (const rg of ['7d', '30d', '90d']) {
    const route = trackRoute(`#track/macframes?range=${rg}`);
    const tk = hashRange(tkState({}), route);
    const p = trackPaths(route, tk);
    assert.match(p.main, new RegExp(`^/track2/macframes\\?range=${rg}(&|$)`), `the section reads ${rg}`);
    assert.match(p.replies, new RegExp(`\\?range=${rg}$`), `Form replies read ${rg}`);
    const html = renderTrack(mfData, route, { tk });
    assert.match(html, new RegExp(`data-tkrange="${rg}" aria-pressed="true"`), `the page pill shows ${rg}`);
    assert.doesNotMatch(html, /data-mfrange/, 'no second Dates select in the section');
  }
  const fresh = tkState({});
  hashRange(fresh, trackRoute('#track/macframes'));
  assert.match(trackPaths(trackRoute('#track/macframes'), fresh).main, /range=7d/, 'a fresh load reads the page default, as the pills show');
  const custom = trackRoute('#track/macframes?range=custom&from=2026-12-01&to=2026-12-10');
  assert.match(trackPaths(custom, hashRange(tkState({}), custom)).main, /range=custom&from=2026-12-01&to=2026-12-10/);
  const gone = [];
  const ui = { tk: tkState({}) };
  withHash('#track/macframes?plat=yt', () => trackClick({ target: { closest: (s) => (s === '[data-tkrange]' ? { dataset: { tkrange: '90d' } } : null) } }, ui, { render() {}, reload() {}, go: (h) => gone.push(h) }));
  assert.deepEqual(gone, ['#track/macframes?plat=yt&range=90d'], 'a pill on the tab writes the link');
  assert.match(trackPaths(trackRoute(gone[0]), ui.tk).main, /range=90d/, 'and the section reads it');
});

test('fault 2: the crumb shows the picked platform and account on every Track tab', () => {
  const crumb = (hash) => (renderTrack({ main: {}, replies: { rows: [] } }, trackRoute(hash), { tk: hashRange(tkState({}), trackRoute(hash)) }).match(/<p class="tkcrumb">(.*?)<\/p>/) || [])[1] || '';
  const text = (h) => h.replace(/<[^>]+>/g, '');
  assert.equal(text(crumb('#track/links?plat=yt')), 'All platforms / YouTube / Short links');
  assert.equal(text(crumb('#track/leads?plat=yt')), 'All platforms / YouTube / Leads');
  assert.equal(text(crumb('#track/links?acct=yt:jonmacai')), 'All platforms / YouTube / jonmacai / Short links');
  assert.equal(text(crumb('#track/leads?acct=yt:jonmacai&range=30d')), 'All platforms / YouTube / jonmacai / Leads');
  assert.match(crumb('#track/leads?acct=yt:jonmacai&range=30d'), /href="#track\/yt\?acct=yt%3Ajonmacai&amp;range=30d">YouTube/, 'the platform link keeps account and range');
  assert.equal(text(crumb('#track/insights?plat=yt')), 'All platforms / YouTube / Insights');
  assert.equal(text(crumb('#track/competitors?plat=yt')), 'All platforms / YouTube / Competitors');
  assert.equal(text(crumb('#track/macframes?plat=yt')), 'All platforms / YouTube / macframes.io');
  assert.equal(text(crumb('#track/links')), 'All platforms / Short links', 'unfiltered crumb as before');
});

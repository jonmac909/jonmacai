// Track date range in the link (card t_2fc16a7e94424c35, 12-13): the filters lived in the hash (#track/landing?plat=yt) but the
// date range did not, so a shared or reloaded link opened on 7 days. Old code has no range in the hash: every check here fails.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../public/d3/js/track.js'; // namespace: old code (no hashRange/rangeOf) still loads and fails on the assertions
const { renderTrack, trackRoute, trackPaths, trackClick, trackChange, tkState } = T;
const hashRange = (...a) => (T.hashRange ? T.hashRange(...a) : a[0]);

const withHash = (hash, fn) => { const old = globalThis.location; globalThis.location = { hash }; try { return fn(); } finally { globalThis.location = old; } };

test('a range in the hash is read, opens the page on it, and a bad or missing one keeps the default', () => {
  assert.equal(trackRoute('#track/landing?plat=yt&range=30d').range, '30d');
  assert.deepEqual(trackRoute('#track/landing?range=custom&from=2026-12-01&to=2026-12-10'), { view: 'landing', range: 'custom', from: '2026-12-01', to: '2026-12-10' });
  assert.deepEqual(trackRoute('#track/landing?range=bogus'), { view: 'landing' }, 'a bad range is dropped');
  assert.deepEqual(trackRoute('#track?range=custom&from=2026-12-01'), { view: 'home' }, 'custom without both dates is dropped');
  assert.deepEqual(trackRoute('#track/landing?plat=yt'), { view: 'landing', plat: 'yt' }, 'old links unchanged');
  const tk = tkState({});
  hashRange(tk, trackRoute('#track/landing?range=30d'));
  assert.match(trackPaths(trackRoute('#track/landing?range=30d'), tk).main, /range=30d/, 'a refresh of a 30d link reads 30 days');
  const old = tkState({});
  hashRange(old, trackRoute('#track/landing?plat=yt'));
  assert.match(trackPaths(trackRoute('#track/landing?plat=yt'), old).main, /range=7d/, 'an old link opens on 7 days as before');
  tk.range = 'custom'; hashRange(tk, trackRoute('#track/landing?range=30d'));
  assert.equal(tk.range, 'custom', 'a redraw after picking Custom does not undo the pick');
  hashRange(tk, trackRoute('#track/landing?range=90d')); hashRange(tk, trackRoute('#track/links'));
  assert.equal(tk.range, '90d', 'a link with no range (nav, Short links) keeps the chosen range, as before');
  const cu = { tk: { ...tkState({}), range: 'custom', from: '2026-11-01', to: '2026-11-20' } };
  const unapplied = renderTrack({ main: { platforms: [], totals: {} } }, trackRoute('#track?range=30d'), cu);
  assert.match(unapplied, /href="#track\/landing\?range=30d"/, 'Custom picked but not applied: links keep the applied range');
});

test('tabs, tiles, piece rows and crumbs keep the range like plat/acct; filter changes keep it', () => {
  const ui = { tk: { ...tkState({}), range: '30d' } };
  const home = renderTrack({ main: { platforms: [{ code: 'yt', name: 'YouTube', pieces: 1, clicks: 1 }], totals: {} }, filters: { platforms: [], accounts: [] } }, trackRoute('#track?range=30d'), ui);
  assert.match(home, /href="#track\/landing\?range=30d"/, 'tab keeps the range');
  assert.match(home, /data-tkgo="track\/yt\?range=30d"/, 'tile keeps the range');
  const filt = renderTrack({ main: { platforms: [{ code: 'yt', name: 'YouTube', pieces: 1, clicks: 1 }], totals: {} }, filters: { platforms: [], accounts: [] } }, trackRoute('#track?plat=yt&range=30d'), ui);
  assert.match(filt, /data-tkgo="track\/yt\?plat=yt&amp;range=30d"/, 'filtered tile keeps both');
  const plat = renderTrack({ main: { pieces: [{ id: 7, title: 'x' }] } }, trackRoute('#track/yt?acct=yt:jon-mac&range=30d'), ui);
  assert.match(plat, /data-tkgo="track\/piece\/7\?acct=yt%3Ajon-mac&amp;range=30d"/, 'piece rows keep the range');
  assert.match(plat, /href="#track\?acct=yt%3Ajon-mac&amp;range=30d">All platforms/, 'the crumb keeps the range');
  const piece = renderTrack({ main: { piece: { id: 7, title: 'x', platform: 'yt' } } }, trackRoute('#track/piece/7?range=30d'), ui);
  assert.match(piece, /href="#track\?range=30d">All platforms/, 'the piece crumb keeps the range');
  const seven = renderTrack({ main: { platforms: [], totals: {} } }, trackRoute('#track'), { tk: tkState({}) });
  assert.match(seven, /href="#track\/landing"/, '7 days (the default) stays out of the link');
  const gone = [];
  withHash('#track/landing?plat=yt', () => trackClick({ target: { closest: (s) => (s === '[data-tkrange]' ? { dataset: { tkrange: '30d' } } : null) } }, ui, { render() {}, reload() {}, go: (h) => gone.push(h) }));
  assert.deepEqual(gone, ['#track/landing?plat=yt&range=30d'], 'a range pill writes the link');
  withHash('#track/landing?range=90d', () => trackChange({ target: { value: 'ig', matches: (s) => s === '[data-tkplat]' } }, { tk: { ...tkState({}), range: '90d' } }, { reload() {}, render() {}, go: (h) => gone.push(h) }));
  assert.equal(gone[1], '#track/landing?plat=ig&range=90d', 'a filter change keeps the range');
});

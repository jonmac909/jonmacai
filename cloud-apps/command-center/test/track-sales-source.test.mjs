// t_ba3f6a651f894329: Skool sales reach /track and the new Track page from the members-page collector (Zapier never posted),
// with Skool's "Joined from" as an est. platform; short-link clicks and leads land on the new page by /track group.
// Planted faults: a sale no piece claims must still count; a Zapier copy of the same person must not count twice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { trackerData, linkStats } from '../src/skool.js';
import { joinedFrom, joinedFromRaw } from '../src/skoolsource.js';
import { parseMembers } from '../src/trackv2_collect.js';
import { linksOfPiece } from '../src/trackv2_api.js';
import { sqliteD1 } from './sqlited1.mjs';

const iso = (ms) => new Date(ms).toISOString();
async function seed() {
  const db = sqliteD1(), now = Date.now();
  const run = (sql, ...b) => db.prepare(sql).bind(...b).run();
  const member = (id, name, jf) => run("INSERT INTO tr_skool_members (member_id, name, status, ltv_cents, updated_at, joined_from) VALUES (?, ?, 'active', 0, 'x', ?)", id, name, jf);
  const sale = (id, amt, at, kind = 'join') => run("INSERT INTO tr_sales (id, source, kind, amount, currency, at, created_at) VALUES (?, 'skool', ?, ?, 'USD', ?, 'x')", id, kind, amt, iso(at));
  await member('a1', 'Trey Simon', 'external:youtube.com'); await sale('skool:a1:join:1', 79, now - 3600e3);
  await member('b2', 'Shahzad Gul', 'skool:discovery_search_group_link'); await sale('skool:b2:join:2', 9, now - 7200e3);
  await member('c3', 'Free Fred', 'direct:'); await sale('skool:c3:join:3', null, now - 7200e3); // free join: not a sale
  await member('d4', 'Zed Zap', null); await sale('skool:d4:join:4', 39, now - 864e5);
  await run('INSERT INTO skool_sales (id, email, name, at, created_at, amount) VALUES (?, ?, ?, ?, ?, ?)', 'z1', 'zed@gmail.com', 'Zed Zap', iso(now - 864e5 + 60e3), 'x', 39);
  await sale('skool:zap:z1', 39, now - 864e5); // the collector's copy of the Zapier sale
  await run('INSERT INTO skool_clicks (slug, at) VALUES (?, ?)', 'ig', iso(now - 60 * 3600e3)); // older than 24 h before every sale: no estimate
  await run('INSERT INTO skool_clicks (slug, at) VALUES (?, ?)', 'ig', iso(now - 40 * 864e5));
  return db;
}

test('joinedFrom: hosts map to platforms, Skool places and direct get labels', () => {
  assert.deepEqual(joinedFrom('external:youtube.com'), { code: 'yt', label: 'YouTube' });
  assert.deepEqual(joinedFrom('external:www.instagram.com'), { code: 'ig', label: 'Instagram' });
  assert.deepEqual(joinedFrom('skool:discovery_search_group_link'), { code: null, label: 'Skool network' });
  assert.deepEqual(joinedFrom('direct:'), { code: null, label: 'Direct' });
  assert.equal(joinedFrom('external:google.com').label, 'Google');
  assert.equal(joinedFrom(null), null);
  assert.equal(joinedFromRaw({ attrComp: 'external', attrSrcComp: 'youtube.com' }), 'external:youtube.com');
});

test('parseMembers keeps Skool Joined from', () => {
  const pp = { users: [{ firstName: 'T', lastName: 'S', member: { id: 'm1', approvedAt: '2026-11-29T16:27:42Z', metadata: { mbsltv: 7900, attrComp: 'external', attrSrcComp: 'youtube.com' } } }], total: 1 };
  const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: pp } })}</script>`;
  assert.equal(parseMembers(html, 'active').rows[0].joined_from, 'external:youtube.com');
});

test('/track counts paid roster joins once, with Joined from as est. source', async () => {
  const d = await trackerData(await seed());
  assert.deepEqual(d.sales.map((s) => s.name).sort(), ['Shahzad Gul', 'Trey Simon', 'Zed Zap'], 'free join dropped, Zapier copy not doubled');
  assert.equal(d.revenue, 127);
  const t = d.sales.find((s) => s.name === 'Trey Simon');
  assert.deepEqual([t.how, t.source, t.platform, t.amount], ['source', 'YouTube', 'yt', 79]);
  assert.equal(d.unattributed, 3);
});

test('linkStats: same clicks as /track, by group and range', async () => {
  const db = await seed();
  const old = await trackerData(db);
  const all = await linkStats(db);
  assert.equal(all.reduce((s, l) => s + l.clicks, 0), old.rows.reduce((s, r) => s + r.clicks.all, 0));
  assert.deepEqual([all.find((l) => l.slug === 'ig').code, all.find((l) => l.slug === 'ig').clicks], ['ig', 2]);
  assert.equal((await linkStats(db, iso(Date.now() - 7 * 864e5))).find((l) => l.slug === 'ig').clicks, 1);
});

test('linksOfPiece: same platform and same video only', () => {
  const links = [{ slug: 'a', code: 'yt', title: 'Neon AI', youtube_url: 'https://youtu.be/AAAAAAAAAAA' }, { slug: 'b', code: 'ig', title: 'Neon AI' }];
  assert.deepEqual(linksOfPiece({ platform: 'yt', url: 'https://www.youtube.com/watch?v=AAAAAAAAAAA', title: 'x' }, links).map((l) => l.slug), ['a']);
  assert.deepEqual(linksOfPiece({ platform: 'ig', url: '', title: 'neon ai' }, links).map((l) => l.slug), ['b']);
});

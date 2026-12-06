// Skool roster per-buyer attribution: the members page's mbme email, join-survey email and Instagram answer,
// and requestLocation reach tr_skool_members, and a new join is matched to that buyer's clicks (matchSale).
import test from 'node:test';
import assert from 'node:assert/strict';
import { sqliteD1 } from './sqlited1.mjs';
import { collectSkool, ensurePiece, parseMembers } from '../src/trackv2_collect.js';

const NOW = Date.parse('2026-11-29T16:00:00Z');
const JOINED = '2026-11-20T10:00:00Z';
const SURVEY = JSON.stringify({ survey: [
  { question: 'What is your best email?', answer: 'Buyer@Mail.com', type: 'email' },
  { question: 'Instagram username', answer: '@Fan_IG' },
] });
const user = (id, meta = {}, o = {}) => ({ id: `u${id}`, firstName: 'Fan', lastName: `F${id}`, email: o.email ?? null, metadata: o.ig ? { linkInstagram: o.ig } : {},
  member: { id: `m${id}`, approvedAt: o.approved || JOINED, billingCanceled: null, metadata: { mbsltv: 900, removedAt: 0, ...meta } } });
const page = (users) => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { users, total: users.length } } })}</script></html>`;
const pick = (r) => ({ email: r.email, ig_handle: r.ig_handle, location: r.location, survey_json: r.survey_json });

test('parseMembers: mbme email, survey Instagram answer, requestLocation, raw survey', () => {
  const { rows } = parseMembers(page([user(1, { mbme: 'Real@Buyer.com', survey: SURVEY, requestLocation: ' austin (united states) ' }, { email: 'skool@x.com' })]), 'active');
  assert.deepEqual(pick(rows[0]), { email: 'real@buyer.com', ig_handle: 'fan_ig', location: 'austin (united states)', survey_json: SURVEY });
});

test('parseMembers: survey email when no mbme, every survey shape, bad JSON safe', () => {
  const one = (meta, o) => parseMembers(page([user(2, meta, o)]), 'active').rows[0];
  assert.equal(one({ survey: SURVEY }, { email: 'skool@x.com' }).email, 'buyer@mail.com');
  assert.equal(one({ survey: JSON.stringify({ email: 'top@x.com' }) }).email, 'top@x.com');
  const arr = one({ survey: JSON.stringify([{ label: 'Your Instagram', value: 'https://www.instagram.com/Arr.IG/' }, { label: 'Email', value: 'arr@x.com' }]) });
  assert.deepEqual([arr.email, arr.ig_handle], ['arr@x.com', 'arr.ig']);
  const qa = one({ survey: JSON.stringify({ questions: ['Email address', 'Instagram handle?'], answers: ['qa@x.com', '@qa_ig'] }) });
  assert.deepEqual([qa.email, qa.ig_handle], ['qa@x.com', 'qa_ig']);
  const bad = one({ survey: '{not json', requestLocation: '' }, { email: 'Fallback@X.com', ig: 'https://instagram.com/Link_IG' });
  assert.deepEqual(pick(bad), { email: 'fallback@x.com', ig_handle: 'link_ig', location: null, survey_json: '{not json' });
});

test('roster: a new join is matched to the buyer\'s click; stored member data and old sales are never overwritten', async () => {
  const db = sqliteD1();
  const p = await ensurePiece(db, { platform: 'yt', external_id: 'abcdefghijk' }, NOW);
  const vid = 'a'.repeat(32);
  await db.prepare("INSERT INTO tr_clicks (at, piece_id, platform, visitor_id) VALUES ('2026-11-19T10:00:00Z', ?, 'yt', ?)").bind(p.id, vid).run();
  await db.prepare("INSERT INTO tr_visitors (visitor_id, email, ig_handle, updated_at) VALUES (?, NULL, 'fan_ig', '2026-11-19T10:00:00Z')").bind(vid).run();
  // m4: an old tr_sales row (already stored, unmatched) for a buyer with the same IG: it must stay unmatched.
  const oldId = `skool:m4:join:${Date.parse(JOINED)}`;
  await db.prepare("INSERT INTO tr_sales (id, source, kind, amount, currency, email, ig_handle, at, created_at) VALUES (?, 'skool', 'join', 9, 'USD', NULL, 'fan_ig', ?, ?)").bind(oldId, JOINED, JOINED).run();
  // m5: a stored member with an email and no location: the email stays, the location is filled.
  await db.prepare("INSERT INTO tr_skool_members (member_id, name, email, status, approved_at, ltv_cents, updated_at) VALUES ('m5', 'Fan F5', 'kept@x.com', 'active', '2025-01-01T00:00:00.000Z', 900, ?)").bind(JOINED).run();
  const users = [
    user(3, { survey: SURVEY, requestLocation: 'austin (united states)' }),
    user(4, { survey: SURVEY }),
    user(5, { mbme: 'new@x.com', requestLocation: 'kelowna (canada)' }, { approved: '2025-01-01T00:00:00Z' }),
  ];
  const { counts } = await collectSkool({ DB: db, SKOOL_AUTH_TOKEN: 'tok' }, { fetchFn: async (url) => new Response(page(new URL(url).searchParams.get('t') === 'active' ? users : [])), nowMs: NOW });
  const sale = await db.prepare('SELECT matched_piece, matched_click, email, ig_handle FROM tr_sales WHERE id = ?').bind(`skool:m3:join:${Date.parse(JOINED)}`).first();
  assert.equal(sale.matched_piece, p.id);
  assert.ok(sale.matched_click);
  assert.deepEqual([sale.email, sale.ig_handle], ['buyer@mail.com', 'fan_ig']);
  assert.equal(counts.no_source, 0);
  assert.equal((await db.prepare('SELECT matched_piece FROM tr_sales WHERE id = ?').bind(oldId).first()).matched_piece, null);
  const m5 = await db.prepare("SELECT email, location FROM tr_skool_members WHERE member_id = 'm5'").first();
  assert.deepEqual({ ...m5 }, { email: 'kept@x.com', location: 'kelowna (canada)' });
  const m3 = await db.prepare("SELECT * FROM tr_skool_members WHERE member_id = 'm3'").first();
  assert.deepEqual(pick(m3), { email: 'buyer@mail.com', ig_handle: 'fan_ig', location: 'austin (united states)', survey_json: SURVEY });
});

// Planted tests (card t_b9b675e27feb49b6, wa-harden): the 4 open review points of the WhatsApp welcome. Each fails on the
// code before the fix and passes after. zernio.com is stubbed (sender moved from Meta Graph to Zernio, card t_b4435d350150413a): no real request leaves the test.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/worker.js';
import { trySend } from '../src/whatsapp.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const TOKEN = 'zap-token-for-tests';
const META = { ZERNIO_API_KEY: 'fake-zernio-key', ZERNIO_WA_ACCOUNT_ID: 'acc_wa' };
const env = (extra = {}) => ({ DB: sqliteD1(), SESSION_SECRET: 'test-session-secret-32-bytes-ok!', SKOOL_ZAP_TOKEN: TOKEN, ...META, ...extra });
let calls = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.hostname !== 'zernio.com') return realFetch(input, init);
  calls++;
  return new Response(JSON.stringify({ success: true, data: { messageId: `wamid.h${calls}` } }), { status: 201, headers: { 'Content-Type': 'application/json' } });
};
async function answer(e, body) {
  const waits = [];
  const r = await worker.fetch(new Request('https://jonmac.ai/track/api/answer', { method: 'POST', headers: { 'X-Track-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const set = (e, k, v) => e.DB.prepare('INSERT OR REPLACE INTO skool_settings (key, value, updated_at) VALUES (?, ?, ?)').bind(k, v, '2026-12-10T00:00:00Z').run();
const live = async (e) => { await set(e, 'wa_autosend', 'on'); await set(e, 'wa_template', 'jon_welcome'); };
const add = (e, { number = null, raw, email, status, updated }) => e.DB.prepare('INSERT INTO wa_contacts (number, raw, email, status, attempts, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?)')
  .bind(number, raw, email, status, updated, updated).run();
const rows = async (e) => (await e.DB.prepare('SELECT * FROM wa_contacts ORDER BY id').all()).results;

test('planted 1: webhook POST fails closed when ZERNIO_WEBHOOK_SECRET is unset (403, nothing stored)', async () => {
  const e = env();
  const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [{ from: '17605550142', text: { body: 'STOP' } }] } }] }] });
  const r = await worker.fetch(new Request('https://jonmac.ai/track/api/wa-webhook', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }), e, { waitUntil() {} });
  assert.equal(r.status, 403);
  assert.equal((await rows(e)).length, 0);
  const signedBad = await worker.fetch(new Request('https://jonmac.ai/track/api/wa-webhook', { method: 'POST', headers: { 'X-Zernio-Signature': '00' }, body }), env({ ZERNIO_WEBHOOK_SECRET: 'hook-secret' }), { waitUntil() {} });
  assert.equal(signedBad.status, 403);
});

test('planted 2: a row stuck in sending past the timeout is swept to failed (never resent); a fresh one is left alone', async () => {
  calls = 0;
  const e = env(); await live(e);
  await add(e, { number: '+17605550150', raw: '7605550150', email: 'stuck@x.co', status: 'sending', updated: new Date(Date.now() - 60 * 60_000).toISOString() });
  await add(e, { number: '+17605550151', raw: '7605550151', email: 'busy@x.co', status: 'sending', updated: new Date(Date.now() - 60_000).toISOString() });
  await answer(e, { email: 'other@x.co', whatsapp: '7605550152', country: 'US' });
  const r = await rows(e);
  assert.equal(r[0].status, 'failed');
  assert.match(r[0].last_error, /stuck/);
  assert.equal(r[1].status, 'sending');
  assert.equal(calls, 1); // only the new member
});

test('planted 3: the same number re-joining with another email is not messaged again (existing row stored raw only)', async () => {
  calls = 0;
  const e = env(); await live(e);
  await add(e, { raw: '(760) 555-0142', email: 'old@x.co', status: 'existing', updated: '2026-12-01T00:00:00Z' });
  await answer(e, { email: 'new@x.co', first_name: 'Pat', whatsapp: '+1 760 555 0142', country: 'US' });
  assert.equal(calls, 0);
  assert.equal((await rows(e)).filter((x) => x.status === 'pending' || x.status === 'sent').length, 0);
});

test('planted 4: two same-moment sends for one person end in at most one message', async () => {
  calls = 0;
  const e = env(); await live(e);
  const t = new Date().toISOString();
  await add(e, { number: '+17605550160', raw: '7605550160', email: 'twice@x.co', status: 'pending', updated: t });
  await add(e, { number: '+17605550161', raw: '7605550161', email: 'TWICE@x.co', status: 'pending', updated: t });
  const sleep = async () => {};
  await Promise.all([trySend(e, 1, Date.now(), { sleep }), trySend(e, 2, Date.now(), { sleep })]);
  assert.equal(calls, 1);
  calls = 0;
  const e2 = env(); await live(e2);
  await Promise.all([answer(e2, { email: 'race@x.co', whatsapp: '7605550170', country: 'US' }), answer(e2, { email: 'race@x.co', whatsapp: '7605550171', country: 'US' })]);
  assert.ok(calls <= 1, `sent ${calls}`);
});

test('raw-only rows from before match by number in text, with trunk 0, 00 or national form; other numbers do not', async () => {
  const { rawMatchesNumber: m } = await import('../src/whatsapp.js');
  assert.equal(m('WhatsApp: 760 555 0142\n', '+17605550142'), true);
  assert.equal(m(' (760) 555-0142 ', '+17605550142'), true);
  assert.equal(m('+1 760 555 0142', '+17605550142'), true);
  assert.equal(m('07911 123456', '+447911123456'), true);
  assert.equal(m('+44 (0)7911 123456', '+447911123456'), true);
  assert.equal(m('0044 7911 123456', '+447911123456'), true);
  assert.equal(m('760 555 0143', '+17605550142'), false);
  assert.equal(m('United States', '+17605550142'), false);
  assert.equal(m('', '+17605550142'), false);
  assert.equal(m('760 555 0142 / 619 555 0199', '+16195550199'), true);
  assert.equal(m('760 555 0142, 619 555 0199', '+17605550142'), true);
});

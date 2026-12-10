// Planted tests (card t_b4435d350150413a, wa-zernio): the WhatsApp welcome is sent through Zernio (zernio.com, Meta partner,
// coexistence) instead of our own Meta Graph app, and replies/STOP/delivery status come from the Zernio webhook
// (X-Zernio-Signature, HMAC-SHA256 hex of the raw body). Each test fails on the Meta-only code and passes after.
// zernio.com and graph.facebook.com are stubbed: no real request leaves the test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import worker from '../src/worker.js';
import { trySend } from '../src/whatsapp.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const TOKEN = 'zap-token-for-tests';
const env = (extra = {}) => ({ DB: sqliteD1(), SESSION_SECRET: 'test-session-secret-32-bytes-ok!', SKOOL_ZAP_TOKEN: TOKEN, ...extra });
const Z = { ZERNIO_API_KEY: 'fake-zernio-key' };
const calls = [];
let accounts = [{ _id: 'acc_ig', platform: 'instagram' }, { _id: 'acc_wa', platform: 'whatsapp', isActive: true }];
let send = () => [201, { success: true, data: { messageId: `wamid.z${calls.length}`, conversationId: 'c1' } }];
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  if (url.hostname !== 'zernio.com' && url.hostname !== 'graph.facebook.com') return realFetch(input, init);
  calls.push({ url: url.href, method: init.method || 'GET', headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : null });
  const [status, j] = url.hostname === 'graph.facebook.com' ? [200, { messages: [{ id: 'wamid.meta' }] }]
    : url.pathname === '/api/v1/accounts' ? [200, { accounts }] : send();
  return new Response(JSON.stringify(j), { status, headers: { 'Content-Type': 'application/json' } });
};
const reset = () => { calls.length = 0; accounts = [{ _id: 'acc_ig', platform: 'instagram' }, { _id: 'acc_wa', platform: 'whatsapp', isActive: true }]; send = () => [201, { success: true, data: { messageId: `wamid.z${calls.length}`, conversationId: 'c1' } }]; };
async function answer(e, body) {
  const waits = [];
  const r = await worker.fetch(new Request('https://jonmac.ai/track/api/answer', { method: 'POST', headers: { 'X-Track-Token': TOKEN, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), e, { waitUntil: (p) => waits.push(p) });
  await Promise.all(waits);
  return r;
}
const set = (e, k, v) => e.DB.prepare('INSERT OR REPLACE INTO skool_settings (key, value, updated_at) VALUES (?, ?, ?)').bind(k, v, '2026-12-10T00:00:00Z').run();
const live = async (e) => { await set(e, 'wa_autosend', 'on'); await set(e, 'wa_template', 'jonmac_welcome'); };
const rows = async (e) => (await e.DB.prepare('SELECT * FROM wa_contacts ORDER BY id').all()).results;
const hook = (e, obj, sig) => {
  const raw = typeof obj === 'string' ? obj : JSON.stringify(obj);
  const h = { 'Content-Type': 'application/json' };
  if (sig !== null) h['X-Zernio-Signature'] = sig ?? createHmac('sha256', 'zernio-hook-secret').update(raw).digest('hex');
  return worker.fetch(new Request('https://jonmac.ai/track/api/wa-webhook', { method: 'POST', headers: h, body: raw }), e, { waitUntil() {} });
};

test('planted zernio 1: the welcome goes through Zernio (WhatsApp account looked up, template + first name), never Meta Graph', async () => {
  reset();
  const e = env({ ...Z, WA_TOKEN: 'old-meta-token', WA_PHONE_NUMBER_ID: '123' }); await live(e);
  await answer(e, { email: 'ann@mail.co', first_name: 'Ann', last_name: 'Lee', whatsapp: '760 555 0142', country: 'US' });
  assert.equal(calls.filter((c) => c.url.includes('graph.facebook.com')).length, 0);
  const [look, post] = calls;
  assert.match(look.url, /^https:\/\/zernio\.com\/api\/v1\/accounts/);
  assert.equal(look.headers.Authorization, 'Bearer fake-zernio-key');
  assert.equal(post.url, 'https://zernio.com/api/v1/inbox/conversations');
  assert.equal(post.method, 'POST');
  assert.equal(post.headers.Authorization, 'Bearer fake-zernio-key');
  assert.deepEqual(post.body, { accountId: 'acc_wa', participantId: '17605550142', templateName: 'jonmac_welcome', templateLanguage: 'en', templateParams: ['Ann'] });
  const [r] = await rows(e);
  assert.equal(r.status, 'sent'); assert.equal(r.wamid, 'wamid.z2'); assert.equal(r.attempts, 1);
});

test('planted zernio 2: without ZERNIO_API_KEY nothing is sent (old Meta keys alone do not turn it on); no WhatsApp account in Zernio -> failed, not guessed', async () => {
  reset();
  const e = env({ WA_TOKEN: 'old-meta-token', WA_PHONE_NUMBER_ID: '123' }); await live(e);
  await answer(e, { email: 'k@y.co', whatsapp: '7605550143' });
  assert.equal(calls.length, 0);
  assert.equal((await rows(e))[0].status, 'pending');
  reset(); accounts = [{ _id: 'acc_ig', platform: 'instagram' }];
  const e2 = env(Z); await live(e2);
  const id = (await e2.DB.prepare("INSERT INTO wa_contacts (number, status, created_at, updated_at) VALUES ('+17605550150', 'pending', 'x', 'x') RETURNING id").first()).id;
  assert.equal(await trySend(e2, id, Date.now(), { sleep: async () => {}, retryMs: 0 }), 'failed');
  const r = (await rows(e2))[0];
  assert.match(r.last_error, /no WhatsApp account/i);
  assert.equal(calls.filter((c) => c.url.endsWith('/inbox/conversations')).length, 0);
});

test('planted zernio 3: webhook fails closed (403) when ZERNIO_WEBHOOK_SECRET is unset, unsigned, or signed wrong; Meta signature not accepted', async () => {
  reset();
  const stop = { id: 'evt1', event: 'message.received', message: { platform: 'whatsapp', direction: 'incoming', text: 'STOP', platformMessageId: 'wamid.in1', sender: { id: '17605550142', phoneNumber: '+17605550142' } } };
  const raw = JSON.stringify(stop);
  assert.equal((await hook(env(), stop)).status, 403); // secret unset
  const e = env({ ZERNIO_WEBHOOK_SECRET: 'zernio-hook-secret', WA_APP_SECRET: 'meta-secret' });
  assert.equal((await hook(e, stop, null)).status, 403);
  assert.equal((await hook(e, stop, '00')).status, 403);
  const metaSig = `sha256=${createHmac('sha256', 'meta-secret').update(raw).digest('hex')}`;
  const r = await worker.fetch(new Request('https://jonmac.ai/track/api/wa-webhook', { method: 'POST', headers: { 'X-Hub-Signature-256': metaSig }, body: raw }), e, { waitUntil() {} });
  assert.equal(r.status, 403);
  assert.equal((await rows(e)).length, 0);
});

test('planted zernio 4: signed Zernio events: STOP (WhatsApp, incoming) opts out, delivery status by wamid, other platforms ignored', async () => {
  reset();
  const e = env({ ...Z, ZERNIO_WEBHOOK_SECRET: 'zernio-hook-secret' }); await live(e);
  await answer(e, { email: 'ann@mail.co', first_name: 'Ann', whatsapp: '7605550142' });
  const wamid = (await rows(e))[0].wamid;
  const msg = (extra) => ({ platform: 'whatsapp', direction: 'incoming', conversationId: 'c1', id: 'm1', platformMessageId: 'wamid.x', ...extra });
  assert.equal((await hook(e, { id: 'e1', event: 'message.delivered', message: msg({ direction: 'outgoing', platformMessageId: wamid }), statusAt: 'x' })).status, 200);
  assert.equal((await rows(e))[0].delivery, 'delivered');
  await hook(e, { id: 'e2', event: 'message.received', message: msg({ platform: 'instagram', text: 'STOP', sender: { id: '17605550199' } }) }); // Instagram DM: ignored
  await hook(e, { id: 'e3', event: 'message.received', message: msg({ text: 'stop sending me videos?', sender: { id: '17605550145', phoneNumber: '+17605550145' } }) }); // not an opt-out
  await hook(e, { id: 'e4', event: 'message.received', message: msg({ text: 'STOP', sender: { id: '447911123456', phoneNumber: null } }) }); // phone hidden: falls back to sender.id
  await hook(e, { id: 'e5', event: 'message.received', message: msg({ text: 'Unsubscribe', sender: { id: '17605550142', phoneNumber: '+17605550142' } }) });
  let rs = await rows(e);
  assert.deepEqual(rs.map((r) => [r.number, r.status]), [['+17605550142', 'opted_out'], ['+447911123456', 'opted_out']]);
  await hook(e, { id: 'e6', event: 'message.failed', message: msg({ direction: 'outgoing', platformMessageId: wamid }), error: { code: 131026, message: 'Message undeliverable' } });
  rs = await rows(e);
  assert.equal(rs[0].status, 'opted_out'); assert.equal(rs[0].delivery, 'failed'); // a late failure keeps the opt-out
  const before = calls.length;
  await answer(e, { email: 'uk@mail.co', whatsapp: '+44 7911 123456' });
  assert.equal(calls.length, before); // opted out: never messaged
});

test('review fix: a 2xx from Zernio is final (one POST, even with no message id); a network error on the send is not retried', async () => {
  const e = env(Z); await live(e);
  const id = async (n) => (await e.DB.prepare("INSERT INTO wa_contacts (number, status, created_at, updated_at) VALUES (?, 'pending', 'x', 'x') RETURNING id").bind(n).first()).id;
  const posts = () => calls.filter((c) => c.url.endsWith('/inbox/conversations')).length;
  const opts = { sleep: async () => {}, retryMs: 0 };
  reset(); send = () => [201, { success: true, data: { conversationId: 'c9' } }];
  const a = await id('+17605550160');
  assert.equal(await trySend(e, a, Date.now(), opts), 'sent');
  let r = await e.DB.prepare('SELECT * FROM wa_contacts WHERE id = ?').bind(a).first();
  assert.equal(posts(), 1); assert.equal(r.status, 'sent'); assert.equal(r.wamid, null); assert.match(r.last_error, /no message id/);
  reset(); send = () => { throw new Error('connection reset'); };
  const b = await id('+17605550161');
  assert.equal(await trySend(e, b, Date.now(), opts), 'failed');
  r = await e.DB.prepare('SELECT * FROM wa_contacts WHERE id = ?').bind(b).first();
  assert.equal(posts(), 1); assert.equal(r.attempts, 1); assert.match(r.last_error, /not retried/);
});

test('review fix: account lookup needs exactly one active WhatsApp account (or ZERNIO_WA_ACCOUNT_ID)', async () => {
  const opts = { sleep: async () => {}, retryMs: 0 };
  for (const [list, extra, want] of [
    [[{ _id: 'w1', platform: 'whatsapp' }, { _id: 'w2', platform: 'whatsapp' }], {}, /2 WhatsApp accounts/],
    [[{ _id: 'w1', platform: 'whatsapp', isActive: false }], {}, /no WhatsApp account/],
    [[{ _id: 'w1', platform: 'whatsapp' }, { _id: 'w2', platform: 'whatsapp' }], { ZERNIO_WA_ACCOUNT_ID: 'w2' }, null],
  ]) {
    reset(); accounts = list;
    const e = env({ ...Z, ...extra }); await live(e);
    const id = (await e.DB.prepare("INSERT INTO wa_contacts (number, status, created_at, updated_at) VALUES ('+17605550170', 'pending', 'x', 'x') RETURNING id").first()).id;
    const out = await trySend(e, id, Date.now(), opts);
    const r = (await rows(e))[0];
    if (want) { assert.equal(out, 'failed'); assert.match(r.last_error, want); assert.equal(calls.filter((c) => c.url.endsWith('/inbox/conversations')).length, 0); }
    else { assert.equal(out, 'sent'); assert.equal(calls.at(-1).body.accountId, 'w2'); }
  }
});

test('review fix: an outgoing "STOP" and another platform\'s delivery event change nothing', async () => {
  reset();
  const e = env({ ...Z, ZERNIO_WEBHOOK_SECRET: 'zernio-hook-secret' }); await live(e);
  await answer(e, { email: 'ann@mail.co', first_name: 'Ann', whatsapp: '7605550142' });
  const wamid = (await rows(e))[0].wamid;
  await hook(e, { id: 'o1', event: 'message.received', message: { platform: 'whatsapp', direction: 'outgoing', text: 'STOP', sender: { id: '17605550142', phoneNumber: '+17605550142' } } });
  await hook(e, { id: 'o2', event: 'message.failed', message: { platform: 'instagram', direction: 'outgoing', platformMessageId: wamid }, error: { message: 'x' } });
  const [r] = await rows(e);
  assert.equal(r.status, 'sent'); assert.equal(r.delivery, null);
});

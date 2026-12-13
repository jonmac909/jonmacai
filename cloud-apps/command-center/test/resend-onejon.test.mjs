// Planted test, card t_9a7a472fe4bb43bf (Jon 2026-12-12: "just one account"): every email goes out on RESEND_API_KEY, the
// jon@thejonmac.com Resend account. The partners@ account keys (RESEND_API_KEY_MACFRAMES, RESEND_API_KEY_SKOOLSEQ) are
// never sent with, even while they still exist as Worker secrets. Every From and reply-to stays exactly as it was.
// Old main fails this (it sent MacFrames mail on RESEND_API_KEY_MACFRAMES and the 7-day sequence on RESEND_API_KEY_SKOOLSEQ).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { mfMail, MF_FROM, MF_LEAD } from '../src/mfmail.js';
import { runSequence, sendTest, resendSend, seqKey } from '../src/skoolseq.js';
import { sqliteD1 } from './sqlited1.mjs';
import './dnsstub.mjs';

const JON = 're_jon_account_key_not_real_001';
const PMF = 're_partners_macframes_not_real';
const PSEQ = 're_partners_skoolseq_not_real0';
const LIVE_LIKE = { RESEND_API_KEY: JON, RESEND_API_KEY_MACFRAMES: PMF, RESEND_API_KEY_SKOOLSEQ: PSEQ };
const T0 = Date.parse('2026-11-20T14:00:00Z'); // 07:00 Kelowna
const iso = (ms) => new Date(ms).toISOString();
const mock = () => { const calls = []; let n = 0; const fn = async (url, init) => { calls.push({ auth: init.headers.Authorization, body: JSON.parse(init.body) }); return new Response(JSON.stringify({ id: `re-${++n}` }), { status: 200 }); }; fn.calls = calls; return fn; };

test('MacFrames mail (leads, reminders, setter, notes to Jon) goes on the jon@ key with the same From and reply-to as before', () => {
  for (const env of [LIVE_LIKE, { ...LIVE_LIKE, MF_SENDER: 'on' }]) {
    assert.deepEqual(mfMail(env, {}), { key: JON, from: MF_LEAD.from, replyTo: MF_LEAD.replyTo, account: 'mf' });
    assert.deepEqual(mfMail(env, {}, { from: 'R <r@x.test>', replyTo: null }), { key: JON, from: 'Jon Mac <jon@thejonmac.com>', replyTo: ['jon@thejonmac.com', 'jon@macframes.io'], account: 'mf' });
    assert.deepEqual(mfMail(env, {}, {}, { internal: true }), { key: JON, from: MF_FROM, replyTo: null, account: 'mf' });
    assert.equal(mfMail(env, { FOLLOWUP_FROM: 'MacFrames <team@mail.macframes.io>' }).from, 'MacFrames <team@mail.macframes.io>');
  }
});

test('MF_SENDER = on keeps the MacFrames senders without any partners@ secret; no jon@ key means no key (never a partners@ key)', () => {
  assert.deepEqual(mfMail({ RESEND_API_KEY: JON, MF_SENDER: 'on' }, {}, {}, { internal: true }), { key: JON, from: MF_FROM, replyTo: null, account: 'mf' });
  assert.equal(mfMail({ RESEND_API_KEY: JON, MF_SENDER: 'on' }, {}).from, 'Jon Mac <jon@thejonmac.com>');
  assert.equal(mfMail({ RESEND_API_KEY_MACFRAMES: PMF, RESEND_API_KEY_SKOOLSEQ: PSEQ }, {}).key, null);
  assert.equal(mfMail({ RESEND_API_KEY_MACFRAMES: PMF, MF_SENDER: 'on' }, {}, {}, { internal: true }).key, null);
  // without the switch and the old secret: exactly the pre-MacFrames-account sender
  assert.deepEqual(mfMail({ RESEND_API_KEY: JON }, {}), { key: JON, from: 'Jon Mac <jon@replies.jonmac.ai>', replyTo: 'jon@macframes.io', account: 'shared' });
});

test('the 7-day sequence (cron and test send) goes on the jon@ key, From/reply-to jon@thejonmac.com; partners@ key alone sends nothing', async () => {
  assert.equal(seqKey(LIVE_LIKE), JON);
  assert.equal(seqKey({ RESEND_API_KEY_SKOOLSEQ: PSEQ, RESEND_API_KEY_MACFRAMES: PMF }), '');
  const fx = mock();
  assert.equal((await resendSend(LIVE_LIKE, { from: 'Jon Mac <jon@thejonmac.com>', to: ['a@b.test'], subject: 's', text: 't' }, fx)).ok, true);
  assert.equal(fx.calls[0].auth, `Bearer ${JON}`);
  const env = { DB: sqliteD1(), SESSION_SECRET: 'test-session-secret-32-bytes-ok!', ...LIVE_LIKE, RESEND_WEBHOOK_SECRET: 'whsec_eA==', SKOOL_ADDRESS: '1 Test Street, Kelowna BC' };
  await env.DB.prepare('INSERT OR IGNORE INTO skool_links (slug, title, created_at, capture) VALUES (?, ?, ?, 1)').bind('vid-one', 'My First Video', iso(T0 - 864e5)).run();
  await env.DB.prepare('INSERT INTO skool_leads (slug, email, at, last_at, email_check) VALUES (?, ?, ?, ?, ?)').bind('vid-one', 'lead@gmail.com', iso(T0), iso(T0), 'valid').run();
  await env.DB.prepare("INSERT INTO skool_settings (key, value, updated_at) VALUES ('skool_sequence_on', '1', ?) ON CONFLICT(key) DO UPDATE SET value = '1'").bind(iso(T0)).run();
  const cron = mock();
  assert.equal((await runSequence(env, T0 + 60e3, cron)).sent, 1);
  assert.equal(cron.calls[0].auth, `Bearer ${JON}`);
  assert.equal(cron.calls[0].body.from, 'Jon Mac <jon@thejonmac.com>');
  assert.equal(cron.calls[0].body.reply_to, 'jon@thejonmac.com');
  const t = mock();
  assert.equal((await sendTest(env, T0, t, 0)).status, 200);
  assert.ok(t.calls.length === 7 && t.calls.every((c) => c.auth === `Bearer ${JON}` && c.body.from === 'Jon Mac <jon@thejonmac.com>'));
});

test('no source file sends with a partners@ key; wrangler.jsonc switches the MacFrames senders on with MF_SENDER', () => {
  const dir = new URL('../src/', import.meta.url);
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.js')) continue;
    const src = fs.readFileSync(new URL(f, dir), 'utf8');
    assert.doesNotMatch(src, /Bearer \$\{env\.RESEND_API_KEY_(MACFRAMES|SKOOLSEQ)\}|key:\s*env\.RESEND_API_KEY_(MACFRAMES|SKOOLSEQ)|=\s*'RESEND_API_KEY_SKOOLSEQ'/, f);
  }
  const w = fs.readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8');
  const top = w.slice(0, w.indexOf('"env"') > 0 ? w.indexOf('"env"') : w.length);
  assert.match(top, /"vars":\s*\{[^}]*"MF_SENDER":\s*"on"/);
});

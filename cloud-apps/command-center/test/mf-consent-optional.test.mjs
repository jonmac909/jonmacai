// The call/SMS consent box is optional again (Jon 2026-12-16, card mf-sms-consent-optional: the carrier rejected the
// 10DLC campaign because the form forced SMS consent). Never pre-ticked and never required on macframes.io (/), /go and
// /apply; the wizard and /api/b2b/apply book without it; an unticked lead is saved with no consent and is never texted
// (no follow-up SMS, no SMS-flow bubble, no Emily job), a ticked one is; the fine print says the box is optional and
// "Consent is not a condition of purchase."; the footer dot is a clean &middot;.
// Planted: fails on main before this change (box required, wizard blocks, API answers 400 consent_required, v4 fine print).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { sqliteD1 } from './sqlited1.mjs';
import worker from '../src/worker.js';
import { routeB2B, sendDueReminders } from '../src/b2b.js';
import { runFollowups, timing as fTiming } from '../src/b2b_followup.js';
import { sendDueSms, timing as sTiming } from '../src/sms_flow.js';
import './dnsstub.mjs';
import * as pages from '../src/b2b_pages.js';
import * as vca from '../src/mfapply.js';

// No real network: every request is recorded; Telnyx, Resend and Cal.com get a canned answer, anything else a 404.
let calls = [];
const realFetch = globalThis.fetch;
const realSleep = [fTiming.sleep, sTiming.sleep];
test.before(() => {
  fTiming.sleep = async () => {}; sTiming.sleep = async () => {}; // no real waiting between queued sends
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); calls.push({ u, method: init.method || 'GET' });
    if (u.startsWith('https://api.telnyx.com/')) return Response.json({ data: { id: `msg_${calls.length}` } });
    if (u.startsWith('https://api.resend.com/')) return Response.json({ id: `re_${calls.length}` });
    return new Response('{}', { status: 404, headers: { 'Content-Type': 'application/json' } });
  };
});
test.after(() => { globalThis.fetch = realFetch; [fTiming.sleep, sTiming.sleep] = realSleep; });
const texts = () => calls.filter((c) => c.u.startsWith('https://api.telnyx.com/') && /\/messages\b/.test(c.u));

const ASSETS = { fetch: async () => new Response('missing', { status: 404 }) };
const APEX = { fetch: async () => new Response('apex', { status: 404 }) };
const envOf = () => ({ DB: sqliteD1(), ASSETS, APEX, SESSION_SECRET: 'sess', CALCOM_WEBHOOK_SECRET: 'cal-secret', TELNYX_API_KEY: 'k' });
const ctxOf = () => { const p = []; return { waitUntil: (x) => p.push(x), done: () => Promise.all(p) }; };
async function mf(env, path, init = {}) {
  const ctx = ctxOf(); const r = await worker.fetch(new Request(`https://macframes.io${path}`, init), env, ctx); await ctx.done(); return r;
}
const post = (env, body, ip) => mf(env, '/api/b2b/apply', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) });
async function calHook(env, lead, uid) { // a signed Cal.com BOOKING_CREATED for the lead, 3 days out
  const start = new Date(Date.now() + 3 * 86400e3).toISOString();
  const p = { uid, eventTypeId: 8270130, startTime: start, endTime: new Date(Date.parse(start) + 30 * 60e3).toISOString(), organizer: { name: 'Jon Mac', timeZone: 'America/Vancouver' },
    attendees: [{ name: lead.name, email: lead.email, timeZone: 'America/Vancouver' }], metadata: { lead_id: lead.id } };
  const raw = JSON.stringify({ triggerEvent: 'BOOKING_CREATED', payload: p });
  const req = new Request('https://jonmac.ai/api/b2b/webhooks/calcom', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Cal-Signature-256': createHmac('sha256', 'cal-secret').update(raw).digest('hex') }, body: raw });
  const ctx = ctxOf(); const r = await routeB2B(req, env, ctx, new URL(req.url)); await ctx.done(); return r.json();
}
async function setCfg(env, kv) {
  for (const [k, v] of Object.entries(kv)) await env.DB.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, v, 'x').run();
}
const n = async (env, sql, id) => Number((await env.DB.prepare(sql).bind(id).first())?.n || 0);
const smsCount = async (env, id) => (await n(env, "SELECT COUNT(*) AS n FROM b2b_followup WHERE lead_id = ? AND channel = 'sms'", id))
  + (await n(env, "SELECT COUNT(*) AS n FROM b2b_sms_thread WHERE lead_id = ? AND direction = 'out'", id))
  + (await n(env, "SELECT COUNT(*) AS n FROM b2b_setter_jobs WHERE lead_id = ? AND channel = 'sms'", id));
const FINAL = { step: 'app', final: true, page: '/go', variant: '', last_step: 'q10_timeline', first_name: 'Qc', last_name: 'Tester', email: 'qc+opt@example.com',
  social_url: 'youtube.com/@qc', phone: '+16045550123', tz: 'America/Vancouver',
  answers: { role: 'business', revenue: '50k_250k', offer: 'Coaching program, $3,000', position: 'owner', invest: 'ready', timeline: '30_days' } };
const BOX = /<input type="checkbox" name="sms_consent"[^>]*>/g;

test('macframes.io, /go and /apply: the consent box is unticked and not required (no required, no aria-required, no inline error)', async () => {
  const env = envOf();
  for (const path of ['/', '/go', '/apply']) {
    const html = await (await mf(env, path)).text();
    const boxes = html.match(BOX) || [];
    assert.ok(boxes.length >= 1, `${path}: consent box`);
    for (const b of boxes) {
      assert.doesNotMatch(b, /\bchecked\b/, `${path}: never pre-ticked`);
      assert.doesNotMatch(b, /\brequired\b/, `${path}: not required`);
      assert.doesNotMatch(b, /aria-required/, `${path}: no aria-required`);
    }
    assert.doesNotMatch(html, /id="consent-err"|consent_required/, `${path}: no consent error`);
  }
});

test('the browser code never blocks on an unticked box', () => {
  const wiz = pages.appClient.toString();
  assert.doesNotMatch(wiz, /type === ['"]phone['"] && !v\.consent/, 'wizard: the phone screen does not stop on an unticked box');
  assert.doesNotMatch(wiz, /consent_required|cbad\(/, 'wizard: no consent error path');
  assert.match(wiz, /b\.sms_consent = !!a\.phone\.consent/, 'wizard: still sends the box as true/false');
  assert.doesNotMatch(vca.vcaClient.toString(), /\['sms_consent', el\('sms_consent'\)\.checked/, '/apply: no consent rule');
  assert.equal(pages.CONSENT_ERR, undefined);
});

test('API: a booking without consent (false or missing) is saved with no consent and never texted; with consent it is', async () => {
  calls = [];
  const env = envOf();
  // worst case: every texting switch on (Emily, the SMS flow, the booking texts)
  await setCfg(env, { SETTER_ENABLED: '1', CONVERSATIONAL_SMS: '1', FOLLOWUP_SMS: '1', FOLLOWUP_EMAIL: '1', TELNYX_FROM: '+15599791770', TELNYX_MESSAGING_PROFILE_ID: 'mp1' });
  for (const [i, c] of [false, undefined, 'true', 1].entries()) {
    const body = { ...FINAL, email: `qc+no${i}@example.com` }; if (c !== undefined) body.sms_consent = c;
    const r = await post(env, body, `203.0.113.${40 + i}`);
    assert.equal(r.status, 200, `sms_consent ${JSON.stringify(c)}: accepted`);
    const j = await r.json();
    assert.equal(j.ok, true); assert.equal(j.tier, 'qualified'); assert.match(j.lead_id, /^l_[0-9a-f]{16}$/);
    const row = await env.DB.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(j.lead_id).first();
    assert.equal(row.stage, 'Applied'); assert.equal(row.phone, '+16045550123');
    assert.equal(row.sms_consent_at, null, 'no SMS opt-in'); assert.equal(row.sms_consent_version, null);
    const before = texts().length;
    const h = await calHook(env, row, `bk_no${i}`);
    assert.equal(h.ok, true); assert.equal(h.lead_id, row.id);
    assert.equal(await smsCount(env, row.id), 0, 'no text queued for an unticked lead');
    assert.equal(await n(env, 'SELECT COUNT(*) AS n FROM b2b_setter_jobs WHERE lead_id = ?', row.id), 0, 'no Emily job');
    assert.equal(texts().length, before, 'Telnyx never asked to text');
  }
  // the cron senders, run days later (past every due time), still text none of them
  const b0 = texts().length; const later = Date.now() + 4 * 86400e3;
  await runFollowups(env, later); await sendDueSms(env, later); await sendDueReminders(env, later);
  assert.equal(texts().length, b0, 'cron senders: no text to an unticked lead');
  // ticked at the early save (phone screen), unticked at the final submit: consent cleared, nothing queued or sent
  const st = await (await post(env, { ...FINAL, final: false, last_step: 'q04_phone', email: 'qc+flip@example.com', sms_consent: true }, '203.0.113.50')).json();
  assert.ok((await env.DB.prepare('SELECT sms_consent_at FROM b2b_leads WHERE id = ?').bind(st.lead_id).first()).sms_consent_at, 'early save: ticked box stored');
  const fin = await (await post(env, { ...FINAL, email: 'qc+flip@example.com', sms_consent: false, lead_id: st.lead_id, edit_key: st.edit_key, app_id: st.app_id, app_key: st.app_key }, '203.0.113.50')).json();
  assert.equal(fin.ok, true); assert.equal(fin.lead_id, st.lead_id, 'same lead finished');
  const frow = await env.DB.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(st.lead_id).first();
  assert.equal(frow.sms_consent_at, null, 'unticked at the end: consent cleared'); assert.equal(frow.sms_consent_version, null);
  const b1 = texts().length;
  await calHook(env, frow, 'bk_flip');
  await runFollowups(env, later); await sendDueSms(env, later); await sendDueReminders(env, later);
  assert.equal(await smsCount(env, frow.id), 0, 'flip: no text queued'); assert.equal(texts().length, b1, 'flip: Telnyx never asked to text');
  const ok = await post(env, { ...FINAL, email: 'qc+yes@example.com', sms_consent: true }, '203.0.113.60');
  assert.equal(ok.status, 200);
  const j = await ok.json(); assert.equal(j.tier, 'qualified');
  const row = await env.DB.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(j.lead_id).first();
  assert.ok(row.sms_consent_at, 'ticked: consent saved'); assert.equal(row.sms_consent_version, 'sms-call-v3-2026-12-12');
  await calHook(env, row, 'bk_yes');
  assert.ok(await smsCount(env, row.id) > 0, 'ticked: the booking texts are queued (control)');
  const due = Date.parse((await env.DB.prepare("SELECT MIN(due_at) AS d FROM b2b_followup WHERE lead_id = ? AND channel = 'sms' AND status = 'queued'").bind(row.id).first()).d);
  const b2 = texts().length; await runFollowups(env, due + 1000); await sendDueSms(env, due + 1000);
  assert.ok(texts().length > b2, 'ticked: the same cron senders do text (control)');
});

test('fine print is the filed v3 wording with "Consent is not a condition of purchase."; label has STOP; /privacy and /terms agree', async () => {
  const env = envOf();
  const V3 = 'Msg & data rates may apply. Msg frequency varies. Reply HELP for help. Calls may use an AI assistant. Consent is not a condition of purchase.';
  assert.equal(pages.CONSENT_FINE, V3); assert.equal(pages.CONSENT_VERSION, 'sms-call-v3-2026-12-12');
  assert.equal(pages.CONSENT_TEXT, 'Yes, MacFrames can text and call me about my strategy call. Reply STOP to opt out.');
  const V3H = V3.replace(/&/g, '&amp;');
  for (const path of ['/', '/go']) {
    const fine = (await (await mf(env, path)).text()).match(/<p class="fine" id="consent-fine">([^<]*)/)[1];
    assert.ok(fine.startsWith(V3H), path);
    assert.match(fine, /Consent is not a condition of purchase\./, path);
  }
  const af = (await (await mf(env, '/apply')).text()).match(/<p class="vfine" id="vfine">([^<]*)/)[1];
  assert.ok(af.startsWith(V3H), '/apply');
  assert.match(af, /Consent is not a condition of purchase\./, '/apply');
  for (const path of ['/apply', '/privacy', '/terms']) {
    const html = await (await mf(env, path)).text();
    assert.match(html, /not a condition of purchase/i, path);
    assert.doesNotMatch(html, /required to book a call/i, path);
  }
});

test('footer: utf-8 everywhere and a clean middle dot, no "Â" (macframes.io and /go)', async () => {
  const env = envOf();
  for (const path of ['/', '/go']) {
    const r = await mf(env, path);
    assert.match(r.headers.get('Content-Type'), /charset=utf-8/i, path);
    const html = await r.text();
    assert.ok(html.indexOf('<meta charset="utf-8">') >= 0 && html.indexOf('<meta charset="utf-8">') < 200, `${path}: meta charset first`);
    assert.doesNotMatch(html, /Â|Ã|&Acirc;|&#194;|&#xc2;/i, `${path}: no mojibake`);
    const foot = html.slice(html.lastIndexOf('<footer'));
    assert.match(foot, /Privacy Policy<\/a> &middot; <a [^>]*>Terms<\/a> &middot; <a [^>]*>SMS Terms<\/a>/, `${path}: footer links with &middot;`);
    assert.doesNotMatch(foot, /\u00b7/, `${path}: footer dots are entities, never raw bytes`);
  }
});

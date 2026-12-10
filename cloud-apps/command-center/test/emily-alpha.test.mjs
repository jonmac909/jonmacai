// Emily "Ask My Alpha" upgrade (Neon spec 2026-12-10, helper emily-alpha-1210): the script's guardrails, one source for
// the Telnyx assistant and the /dash/b2b setter template, the outbound/inbound greetings, and the post-call capture of
// 5 fields onto the lead from a signed insights / call-ended webhook (fixture payloads). No real network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign as edSign } from 'node:crypto';
import { sqliteD1 } from './sqlited1.mjs';
import { routeB2B } from '../src/b2b.js';
import { signSession, COOKIE } from '../src/auth.js';
import * as S from '../src/telnyx_setter.js';

const BASE = 'https://jonmac.ai';
const { publicKey, privateKey } = generateKeyPairSync('ed25519');
const PUB = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
const PHONE = '+16045550142';
const RULE1 = 'Jon walks through investment and options live on the 30-minute strategy call once he sees what you need.';
const TECH = "I don't get into the tools behind our calls. I'm Emily, an AI assistant on Jon's team. Is there anything else about your strategy call I can help with?";
const OUT_GREET = "Hey {{lead_first_name}}, it's Emily from MacFrames. I'm calling about your strategy call with Jon. I have a couple of quick questions so he comes ready. Do you have about three minutes?";
const IN_GREET = "Hey, this is Emily from MacFrames, Jon's AI assistant. How can I help you today? If you're calling to book or confirm your 30-minute strategy call with Jon, I can get that set up right now.";
const sha = (t) => createHash('sha256').update(t).digest('hex');

let calls = [];
globalThis.fetch = async (url, init = {}) => {
  const u = String(url); calls.push({ url: u, method: init.method || 'GET', body: init.body ? JSON.parse(init.body) : null });
  if (!u.startsWith('https://api.telnyx.com/v2/')) throw new Error(`unexpected real request: ${u}`);
  return Response.json({ data: {} });
};
const makeEnv = () => ({ DB: sqliteD1(), SESSION_SECRET: 'sess', TELNYX_API_KEY: 'test-telnyx-key', TELNYX_TOOL_SECRET: 't'.repeat(40), TELNYX_PUBLIC_KEY: PUB });
async function call(env, path, init = {}) { const req = new Request(`${BASE}${path}`, init); return routeB2B(req, env, undefined, new URL(req.url)); }
const post = (body, headers = {}) => ({ method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const signed = (raw, ts = Math.floor(Date.now() / 1000)) => ({ 'telnyx-timestamp': String(ts), 'telnyx-signature-ed25519': edSign(null, Buffer.from(`${ts}|${raw}`), privateKey).toString('base64') });
const lead = async (env, id = 'l_00000000000000a1') => { await env.DB.prepare("INSERT INTO b2b_leads (id, created_at, updated_at, stage, stage_at, name, email, phone) VALUES (?, '2026-12-10', '2026-12-10', 'Applied', '2026-12-10', 'Dana Lead', 'dana@x.test', ?)").bind(id, PHONE).run(); return id; };
const row = async (env, id) => env.DB.prepare('SELECT * FROM b2b_leads WHERE id = ?').bind(id).first();
const cookie = async () => `${COOKIE}=${await signSession('sess', Math.floor(Date.now() / 1000) + 3600)}`;

test('guardrails: no money words or amounts; exact Rule 1, tech-stack and opt-out lines; both greetings', () => {
  const ins = S.buildInstructions('Emily');
  for (const bad of [/\$/, /dollar/i, /price is/i, /\d\s*k\b/i, /\d\s*\/\s*mo\b/i, /\d\s*mo\b/i]) assert.doesNotMatch(ins, bad, String(bad));
  assert.ok(ins.includes(`"${RULE1}"`), 'Rule 1 line');
  assert.equal(S.PRICE_ANSWER, RULE1);
  assert.ok(ins.includes(`"${TECH}"`), 'tech-stack line');
  assert.ok(ins.includes(S.OPT_OUT_RULE) && /do_not_contact tool right away/.test(S.OPT_OUT_RULE) && /not interested/.test(S.OPT_OUT_RULE), 'opt-out rule');
  assert.ok(ins.includes(OUT_GREET), 'outbound greeting'); assert.ok(ins.includes(IN_GREET), 'inbound greeting');
  // Rule 2 proof allowlist + no promises; booking tool, spell-back and the flow steps are kept
  assert.match(ins, /600 views to over 135,000 views/); assert.match(ins, /I can't promise any numbers/);
  assert.doesNotMatch(ins, /500 million|clients? (?:have|got)|testimonial(?!s or)/i);
  for (const s of ['check_cal_availability', 'book_cal_call', 'spell the email back', 'macframes.io/booked', 'how did you first hear about us', 'partner who makes decisions', 'joining from a laptop', 'Take your time.', 'Any questions for me before we wrap?']) assert.ok(ins.includes(s), s);
  assert.ok(!/8246367/.test(JSON.stringify(S.buildAssistant())), 'never the 15 min type');
});

test('greetings: inbound is the assistant default, calls we place pass the outbound greeting with the first name', () => {
  const a = S.buildAssistant({ persona: 'Emily' });
  assert.equal(a.greeting, '{{opening}}');
  assert.equal(a.dynamic_variables.opening, IN_GREET);
  const v = S.callVars('Emily', 'Dana', Date.parse('2026-12-11T18:00:00Z'), 'America/Toronto');
  assert.equal(v.opening, OUT_GREET.replace('{{lead_first_name}}', 'Dana'));
  assert.equal(v.call_day, 'Friday, December 11'); assert.match(v.call_clock, /^1:00 PM EST$/);
  for (const k of ['lead_first_name', 'call_time', 'call_day', 'call_clock']) assert.ok(S.buildInstructions().includes(`{{${k}}}`) || k === 'call_clock' && S.buildInstructions().includes('{{call_clock}}'), k);
});

test('one source: Telnyx build == persona-save push == /dash/b2b template (same sha256)', async () => {
  const env = makeEnv(); const ck = await cookie();
  await env.DB.prepare("INSERT INTO b2b_config (key, value, updated_at) VALUES ('TELNYX_ASSISTANT_ID', 'assistant-abc123', 'x')").run();
  const d = await (await call(env, '/api/b2b/crm', { headers: { Cookie: ck } })).json();
  const tpl = d.setter.script;
  assert.equal(tpl.instructions, S.buildAssistant({ persona: 'Emily' }).instructions);
  assert.equal(tpl.sha256, sha(tpl.instructions));
  assert.equal(tpl.inbound_greeting, IN_GREET); assert.equal(tpl.outbound_greeting, OUT_GREET);
  calls = [];
  const r = await (await call(env, '/api/b2b/crm/setter', post({ persona: 'Ava' }, { Cookie: ck, Origin: BASE }))).json();
  assert.equal(r.setter.persona, 'Ava');
  assert.equal(calls.length, 1);
  assert.equal(sha(calls[0].body.instructions), r.setter.script.sha256, 'pushed text == template');
  assert.equal(calls[0].body.dynamic_variables.opening, S.inboundGreeting('Ava'));
  assert.ok(!JSON.stringify(d).includes('test-telnyx-key'));
  // the dashboard renders the template
  const { renderSetter } = await import('../public/d3/js/b2b.js');
  const html = renderSetter(d);
  assert.ok(html.includes('data-role="st-script"') && html.includes(tpl.sha256.slice(0, 12)) && html.includes('Rule 1, money'));
});

const CAPTURE = 'Main goal: stop spending 10 hours a week editing and actually get booked calls from views\nChannels/links: youtube.com/@danalead, instagram @dana.lead\nPartner/decision-maker: my business partner Sam\nHow they heard: a Jon Mac reel on Instagram\nQuestions: how fast the first videos go live';
test('post-call capture: insights webhook (fixture) fills the 5 fields; summary + outcome unchanged', async () => {
  calls = [];
  const env = makeEnv(); const id = await lead(env);
  const raw = JSON.stringify({ data: { id: 'ins-cap-1', event_type: 'conversation_insight_result', payload: { conversation_id: 'conv-9', metadata: { lead_id: id, telnyx_end_user_target: PHONE },
    results: [{ insight_id: 'o', result: 'Confirmed' }, { insight_id: 's', result: 'Dana confirmed Friday and shared her channels.' }, { insight_id: 'c', result: CAPTURE }] } } });
  const res = await (await call(env, '/api/b2b/telnyx/insights', post(raw, signed(raw)))).json();
  assert.equal(res.captured, true);
  const l = await row(env, id);
  assert.equal(l.call_goal, 'stop spending 10 hours a week editing and actually get booked calls from views');
  assert.equal(l.call_channels, 'youtube.com/@danalead, instagram @dana.lead');
  assert.equal(l.call_decision, 'my business partner Sam');
  assert.equal(l.call_heard, 'a Jon Mac reel on Instagram');
  assert.equal(l.call_questions, 'how fast the first videos go live');
  assert.equal(l.call_outcome, 'Confirmed'); assert.equal(l.call_summary, 'Dana confirmed Friday and shared her channels.');
  // a later call with "none" answers does not wipe what was captured; a JSON capture also parses
  const raw2 = JSON.stringify({ data: { id: 'ins-cap-2', event_type: 'conversation_insight_result', payload: { metadata: { lead_id: id }, results: [{ result: JSON.stringify({ main_goal: 'none', channels: 'none', decision_maker: 'solo', how_heard: 'none', questions: 'none' }) }] } } });
  await call(env, '/api/b2b/telnyx/insights', post(raw2, signed(raw2)));
  const l2 = await row(env, id);
  assert.equal(l2.call_goal, l.call_goal); assert.equal(l2.call_decision, 'solo');
  assert.equal(calls.length, 0);
});

test('post-call capture: call-ended event with only a transcript (fixture) fills the fields by phone; bad signature refused', async () => {
  const env = makeEnv(); const id = await lead(env, 'l_00000000000000b2');
  const transcript = [
    { role: 'assistant', content: "What's going on with your content right now that made you want to check out MacFrames?" },
    { role: 'user', content: 'I post maybe once a month, I want to be consistent with reels.' },
    { role: 'user', content: 'My site is danalead.com and my YouTube is youtube.com/@danalead.' },
    { role: 'assistant', content: 'Is it just you running the business, or is there a partner who makes decisions like this with you?' },
    { role: 'user', content: 'Just me.' },
    { role: 'assistant', content: 'Out of curiosity, how did you first hear about us?' },
    { role: 'user', content: 'A friend sent me the YouTube channel.' },
    { role: 'assistant', content: 'Any questions for me before we wrap?' },
    { role: 'user', content: 'Do I need to film myself?' },
  ];
  const raw = JSON.stringify({ data: { id: 'end-1', event_type: 'call.conversation.ended', payload: { direction: 'outgoing', to: PHONE, from: '+12365550100', transcript } } });
  assert.equal((await call(env, '/api/b2b/telnyx/events', post(raw, { ...signed(raw), 'telnyx-signature-ed25519': signed('x')['telnyx-signature-ed25519'] }))).status, 401);
  assert.equal((await row(env, id)).call_goal, null);
  const rawT = JSON.stringify({ data: { id: 'end-test', event_type: 'call.conversation.ended', payload: { to: PHONE, metadata: { test: 'dashboard' }, transcript } } });
  assert.equal((await (await call(env, '/api/b2b/telnyx/events', post(rawT, signed(rawT)))).json()).captured, false, 'test call never captures');
  assert.equal((await row(env, id)).call_goal, null);
  const res = await (await call(env, '/api/b2b/telnyx/events', post(raw, signed(raw)))).json();
  assert.equal(res.captured, true);
  const l = await row(env, id);
  assert.equal(l.call_goal, 'I post maybe once a month, I want to be consistent with reels.');
  assert.equal(l.call_channels, 'danalead.com, youtube.com/@danalead');
  assert.equal(l.call_decision, 'Just me.'); assert.equal(l.call_heard, 'A friend sent me the YouTube channel.'); assert.equal(l.call_questions, 'Do I need to film myself?');
});

test('capture parser: needs 2+ labels (an ordinary summary is not a capture), caps length, the insight asks for all 5', () => {
  assert.equal(S.parseCaptureText('Dana confirmed Tuesday at 10am.'), null);
  assert.equal(S.parseCaptureText('Goal: one thing only'), null);
  assert.equal(S.parseCaptureText('Goal: grow\nQuestions: none'), null, '2 labels is still a summary');
  const c = S.parseCaptureText(`- **Main goal:** ${'x'.repeat(900)}\n- Questions: n/a\n- How they heard: none`);
  assert.equal(c.call_goal.length, 500); assert.equal(c.call_questions, null);
  for (const l of ['Main goal:', 'Channels/links:', 'Partner/decision-maker:', 'How they heard:', 'Questions:']) assert.ok(S.CAPTURE_INSIGHT.includes(l), l);
  assert.deepEqual(Object.keys(S.parseCaptureText(S.CAPTURE_INSIGHT.split('\n').slice(1).join('\n'))).sort(), [...S.CAPTURE_FIELDS].sort());
});

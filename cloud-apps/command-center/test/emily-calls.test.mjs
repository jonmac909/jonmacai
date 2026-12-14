// Read-only "Emily calls" view (card t_9baf55adf19d4fa8, Jon 2026-12-14). Planted tests: each fails on the code before
// this change (no /dash/emily-calls page or /dash/api/emily-calls API) and passes after it. Telnyx is stubbed: any
// non-GET request, or any request to an unknown host, fails the test, so nothing real is ever called or changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../src/worker.js';
import { sqliteD1 } from './sqlited1.mjs';
import { signSession, COOKIE } from '../src/auth.js';

const mod = await import('../src/emily_calls.js').catch(() => ({})); // old code: no module, each unit test fails alone
const BASE = 'https://jonmac.ai';
const SECRET = 'sess-secret';
const AID = 'assistant-c758b29e-78f9-4941-a180-1c859ec7bb3a';
const OURS = '+15599791770';
const LEAD = '+16045550142';
const REC1 = '11111111-2222-4333-8444-555555555555';
const REC_OTHER = '99999999-2222-4333-8444-555555555555';
const REC_CONV = '33333333-2222-4333-8444-555555555555';
const REC_NOBODY = '44444444-2222-4333-8444-555555555555';

let calls = [];
function stubTelnyx({ recording = true, fail = {}, empty = false } = {}) {
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url); const method = init.method || 'GET';
    calls.push({ url: u, method });
    if (method !== 'GET') throw new Error(`non-GET request: ${method} ${u}`);
    if (u.startsWith('https://s3.example.test/')) return new Response('ID3fakeaudio', { status: 200, headers: { 'Content-Type': 'binary/octet-stream', 'Content-Length': '12' } });
    if (!u.startsWith('https://api.telnyx.com/v2/')) throw new Error(`unexpected host: ${u}`);
    assert.equal(init.headers?.Authorization, 'Bearer test-telnyx-key');
    const p = u.slice('https://api.telnyx.com/v2'.length);
    const key = Object.keys(fail).find((k) => p.startsWith(k));
    if (key) return Response.json({ errors: [{ code: 'x' }] }, { status: fail[key] });
    if (p.startsWith(`/ai/assistants/${AID}`)) return Response.json({ id: AID, name: 'Emily', telephony_settings: { recording_settings: { enabled: recording, channels: 'dual', format: 'mp3' } } });
    if (p.startsWith('/detail_records')) {
      assert.match(p, /filter\[record_type\]=sip-trunking/); assert.match(p, /filter\[started_at\]\[gte\]=/);
      return Response.json({ data: empty ? [] : [
        { id: 'c1', direction: 'outbound', cli: '15599791770', cld: '16045550142', connected: 1, call_sec: 95, hangup_cause: 'NORMAL_CLEARING', telnyx_voicemail: false, telnyx_session_id: 's1', started_at: '2026-12-13T01:45:02Z', connection_name: `ai-${AID}` },
        { id: 'c2', direction: 'outbound', cli: '15599791770', cld: '16045550142', connected: 0, call_sec: 0, hangup_cause: 'NO_ANSWER', telnyx_voicemail: false, telnyx_session_id: 's2', started_at: '2026-12-12T18:00:00Z', connection_name: `ai-${AID}` },
        { id: 'c3', direction: 'inbound', cli: '17789185588', cld: '15599791770', connected: 1, call_sec: 30, hangup_cause: 'NORMAL_CLEARING', telnyx_voicemail: true, telnyx_session_id: 's3', started_at: '2026-12-12T17:00:00Z', connection_name: `ai-${AID}` },
        { id: 'c4', direction: 'outbound', cli: '12045550000', cld: '12045550001', connected: 1, call_sec: 50, hangup_cause: 'NORMAL_CLEARING', telnyx_session_id: 'sX', started_at: '2026-12-12T16:00:00Z', connection_name: 'Forward Only' },
      ], meta: { total_pages: 1 } });
    }
    if (p.startsWith('/ai/conversations?')) {
      // the call_session_id filter is deliberately IGNORED here (worst case): the proxy must check each row itself
      return Response.json({ data: empty ? [] : [
        { id: 'conv1', created_at: '2026-12-13T01:45:03Z', metadata: { assistant_id: AID, call_session_id: 's1', from: OURS, to: LEAD, telnyx_conversation_channel: 'phone_call' } },
        { id: 'conv2', created_at: '2026-12-13T02:10:00Z', metadata: { assistant_id: AID, call_session_id: 's9', from: OURS, to: LEAD, telnyx_conversation_channel: 'phone_call' } },
        { id: 'conv3', created_at: '2026-12-12T20:54:40Z', metadata: { assistant_id: AID, telnyx_conversation_channel: 'sms_chat' } },
      ] });
    }
    if (/^\/ai\/conversations\/conv1\/conversations-insights/.test(p)) return Response.json({ data: [{ status: 'completed', conversation_insights: [
      { result: 'Main goal: more leads\nChannels/links: none\nPartner/decision-maker: solo\nHow they heard: YouTube\nQuestions: none' },
      { result: 'The person moved their strategy call to Thursday.' }, { result: 'Rescheduled' }] }] });
    if (/^\/ai\/conversations\/[^/]+\/conversations-insights/.test(p)) return Response.json({ data: [] });
    if (p.startsWith('/recordings?')) return Response.json({ data: empty ? [] : [
      { id: REC1, call_session_id: 's1', from: OURS, to: LEAD, duration_millis: 94820, status: 'completed', download_urls: { mp3: 'https://s3.example.test/r1.mp3?X-Amz-Expires=600' } },
      { id: REC_OTHER, call_session_id: 'sX', from: '+12045550000', to: '+12045550001', duration_millis: 50000, status: 'completed', download_urls: { mp3: 'https://s3.example.test/rx.mp3' } },
    ] });
    if (p === `/recordings/${REC1}`) return Response.json({ data: { id: REC1, call_session_id: 's1', from: OURS, to: LEAD, download_urls: { mp3: 'https://s3.example.test/r1.mp3?X-Amz-Expires=600' } } });
    // no from/to on these two: only the conversation check can decide (s9 is Emily's conversation, sZ is nobody's)
    if (p === `/recordings/${REC_CONV}`) return Response.json({ data: { id: REC_CONV, call_session_id: 's9', download_urls: { mp3: 'https://s3.example.test/r9.mp3' } } });
    if (p === `/recordings/${REC_NOBODY}`) return Response.json({ data: { id: REC_NOBODY, call_session_id: 'sZ', download_urls: { mp3: 'https://s3.example.test/rz.mp3' } } });
    if (p === `/recordings/${REC_OTHER}`) return Response.json({ data: { id: REC_OTHER, call_session_id: 'sX', from: '+12045550000', to: '+12045550001', download_urls: { mp3: 'https://s3.example.test/rx.mp3' } } });
    throw new Error(`unexpected Telnyx path: ${p}`);
  };
}

async function makeEnv(extra = {}, cfg = { TELNYX_ASSISTANT_ID: AID, TELNYX_FROM: OURS }) {
  const env = { DB: sqliteD1(), SESSION_SECRET: SECRET, TELNYX_API_KEY: 'test-telnyx-key', ASSETS: { fetch: async (req) => new Response(`asset:${new URL(req.url).pathname}`, { headers: { 'Content-Type': 'text/html' } }) }, ...extra };
  for (const [k, v] of Object.entries(cfg)) await env.DB.prepare('INSERT INTO b2b_config (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(k, v, 'x').run();
  await env.DB.prepare("INSERT INTO b2b_leads (id, created_at, updated_at, stage, stage_at, name, email, phone) VALUES ('l_aaaaaaaaaaaaaaaa', '2026-12-10', '2026-12-10', 'Booked', '2026-12-10', 'Dana Lead', 'dana@x.test', ?)").bind(LEAD).run();
  return env;
}
const cookie = async () => `${COOKIE}=${await signSession(SECRET, Math.floor(Date.now() / 1000) + 3600)}`;
async function get(env, path, { auth = true, method = 'GET', headers = {} } = {}) {
  const h = { ...headers }; if (auth) h.Cookie = await cookie();
  return worker.fetch(new Request(`${BASE}${path}`, { method, headers: h }), env, { waitUntil() {} });
}

test('signed out: the API and the recording proxy answer 401 and never reach Telnyx', async () => {
  const env = await makeEnv(); stubTelnyx();
  for (const p of ['/dash/api/emily-calls', '/dash/api/emily-calls?window=30d', `/dash/api/emily-calls/recording/${REC1}`]) {
    const r = await get(env, p, { auth: false });
    assert.equal(r.status, 401, p);
    assert.match(r.headers.get('Cache-Control') || '', /no-store/);
  }
  assert.equal(calls.length, 0);
});

test('page: signed out gets the sign-in page, signed in gets the Emily calls page', async () => {
  const env = await makeEnv();
  assert.equal(await (await get(env, '/dash/emily-calls', { auth: false })).text(), 'asset:/d3/login.html');
  assert.equal(await (await get(env, '/dash/emily-calls')).text(), 'asset:/d3/emily-calls.html');
  assert.equal(await (await get(env, '/dash/emily-calls/')).text(), 'asset:/d3/emily-calls.html');
});

test('signed in: merges call log, conversations, insights and recordings into one row per call', async () => {
  const env = await makeEnv(); stubTelnyx();
  const r = await get(env, '/dash/api/emily-calls?window=30d');
  assert.equal(r.status, 200);
  const d = await r.json();
  assert.equal(d.ok, true); assert.equal(d.read_only, true);
  assert.deepEqual(d.recording, { status: 'on', channels: 'dual', format: 'mp3' });
  assert.equal(d.number_last4, '1770');
  // c4 (another connection, not Emily's number) is left out; conv2 has no call log line yet; the sms conversation is not a call
  assert.deepEqual(d.rows.map((x) => x.id), ['conv:conv2', 'c1', 'c2', 'c3']);
  const [pending, c1, c2, c3] = d.rows;
  assert.equal(c1.status, 'Connected'); assert.equal(c1.duration_s, 95); assert.equal(c1.outcome, 'Rescheduled');
  assert.equal(c1.summary, 'The person moved their strategy call to Thursday.');
  assert.equal(c1.phone, LEAD); assert.equal(c1.lead.name, 'Dana Lead'); assert.equal(c1.direction, 'outbound');
  assert.deepEqual(c1.recording, { id: REC1, duration_s: 95, url: `/dash/api/emily-calls/recording/${REC1}` });
  assert.equal(c2.status, 'No Answer'); assert.equal(c2.duration_s, 0); assert.equal(c2.recording, null); assert.equal(c2.outcome, 'No Answer');
  assert.equal(c3.status, 'Voicemail'); assert.equal(c3.direction, 'inbound'); assert.equal(c3.phone, '+17789185588');
  assert.equal(pending.status, 'Not in call log yet');
  assert.deepEqual(d.totals, { calls: 4, outbound: 3, inbound: 1, connected: 1, no_answer: 1, voicemail: 1, failed: 0, recordings: 1 });
  assert.ok(calls.every((c) => c.method === 'GET'));
  assert.ok(!JSON.stringify(d).includes('test-telnyx-key'));
  assert.ok(!JSON.stringify(d).includes('s3.example.test'), 'signed S3 links never reach the browser');
});

test('recording OFF is reported as OFF (and nothing is changed)', async () => {
  const env = await makeEnv(); stubTelnyx({ recording: false });
  const d = await (await get(env, '/dash/api/emily-calls?window=7d')).json();
  assert.equal(d.recording.status, 'off');
  assert.ok(calls.every((c) => c.method === 'GET'));
});

test('empty window, Telnyx errors and a missing key are handled without inventing data', async () => {
  let env = await makeEnv(); stubTelnyx({ empty: true });
  let d = await (await get(env, '/dash/api/emily-calls?window=today')).json();
  assert.equal(d.ok, true); assert.equal(d.rows.length, 0); assert.equal(d.totals.calls, 0);

  env = await makeEnv(); stubTelnyx({ fail: { '/detail_records': 500, '/recordings': 503, '/ai/assistants': 401 } });
  d = await (await get(env, '/dash/api/emily-calls?window=7d')).json();
  assert.equal(d.ok, true); assert.equal(d.recording.status, 'unknown');
  assert.ok(d.warnings.some((w) => /call log unavailable/.test(w)) && d.warnings.some((w) => /recordings unavailable/.test(w)) && d.warnings.some((w) => /assistant settings unavailable/.test(w)));
  assert.ok(d.rows.every((x) => x.recording === null));

  env = await makeEnv({ TELNYX_API_KEY: '' }); stubTelnyx();
  const r = await get(env, '/dash/api/emily-calls');
  d = await r.json();
  assert.equal(r.status, 200); assert.equal(d.ok, false); assert.equal(d.error, 'telnyx_key_missing'); assert.deepEqual(d.rows, []);
  assert.equal(calls.length, 0);

  const bad = await get(env, '/dash/api/emily-calls?window=forever');
  assert.equal(bad.status, 400);
});

test('recording proxy: streams Emily\'s mp3 signed in, refuses other recordings and malformed ids', async () => {
  const env = await makeEnv(); stubTelnyx();
  const r = await get(env, `/dash/api/emily-calls/recording/${REC1}`);
  assert.equal(r.status, 200); assert.equal(r.headers.get('Content-Type'), 'audio/mpeg');
  assert.match(r.headers.get('Cache-Control'), /private, no-store/);
  assert.equal(await r.text(), 'ID3fakeaudio');
  assert.equal((await get(env, `/dash/api/emily-calls/recording/${REC_OTHER}`)).status, 404);
  // review fix: an Emily conversation for THAT call session lets it through; any other Emily conversation does not
  assert.equal((await get(env, `/dash/api/emily-calls/recording/${REC_CONV}`)).status, 200);
  assert.equal((await get(env, `/dash/api/emily-calls/recording/${REC_NOBODY}`)).status, 404);
  assert.equal((await get(env, '/dash/api/emily-calls/recording/..%2F..%2Fphone_numbers')).status, 404);
  assert.ok(calls.every((c) => c.method === 'GET'));
});

test('read only: POST, PATCH, PUT, DELETE are refused signed in, and the module has no call-placing or setting code', async () => {
  const env = await makeEnv(); stubTelnyx();
  for (const method of ['POST', 'PATCH', 'PUT', 'DELETE']) {
    for (const p of ['/dash/api/emily-calls', `/dash/api/emily-calls/recording/${REC1}`]) {
      const r = await get(env, p, { method });
      assert.equal(r.status, 405, `${method} ${p}`);
    }
  }
  assert.equal(calls.length, 0);
  const src = readFileSync(new URL('../src/emily_calls.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /method:\s*'(?:POST|PATCH|PUT|DELETE)'/);
  assert.doesNotMatch(src, /scheduled_events|\/actions\/|\/calls\b|\/messages\b|INSERT |UPDATE |DELETE FROM/);
  const page = readFileSync(new URL('../public/d3/js/emily-calls.js', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /method:\s*'(?:POST|PATCH|PUT|DELETE)'/);
});

test('unit: attempt status, insight outcome, recording flag and Vancouver "today"', () => {
  assert.equal(typeof mod.attemptStatus, 'function');
  assert.equal(mod.attemptStatus({ connected: 1, call_sec: 10 }), 'Connected');
  assert.equal(mod.attemptStatus({ connected: 0, hangup_cause: 'NO_ANSWER' }), 'No Answer');
  assert.equal(mod.attemptStatus({ connected: 0, hangup_cause: 'USER_BUSY' }), 'Busy');
  assert.equal(mod.attemptStatus({ connected: 0, hangup_cause: 'UNALLOCATED_NUMBER' }), 'Failed');
  assert.equal(mod.attemptStatus({ connected: 1, call_sec: 20 }, 'Voicemail'), 'Voicemail');
  assert.equal(mod.attemptStatus({ connected: 1, call_sec: 0, billed_sec: 12 }), 'Connected');
  assert.deepEqual(mod.insightOutcome([]), { outcome: null, summary: null });
  assert.equal(mod.insightOutcome([{ result: 'Booked.' }]).outcome, 'Booked');
  assert.equal(mod.recordingStatus({ telephony_settings: { recording_settings: { enabled: true } } }).status, 'on');
  assert.equal(mod.recordingStatus({ telephony_settings: { recording_settings: { enabled: false } } }).status, 'off');
  assert.equal(mod.recordingStatus({}).status, 'unknown');
  // "today" = midnight Vancouver time (whatever its UTC offset is in the tz data); 7d = 7 days before that
  const van = (ms) => new Date(ms).toLocaleString('en-US', { timeZone: 'America/Vancouver', hourCycle: 'h23' });
  const now = Date.parse('2026-12-14T23:00:00Z');
  assert.equal(van(mod.sinceFor('today', now)), '12/14/2026, 00:00:00');
  assert.equal(van(mod.sinceFor('7d', now)), '12/7/2026, 00:00:00');
  assert.ok(mod.sinceFor('today', now) <= now && now - mod.sinceFor('today', now) < 864e5);
});

test('existing pages are unchanged: /dash/b2b still served, unknown /dash/api paths still 404', async () => {
  const env = await makeEnv();
  assert.equal(await (await get(env, '/dash/b2b')).text(), 'asset:/d3/b2b.html');
  assert.equal((await get(env, '/dash/api/emily-callsX')).status, 404);
});

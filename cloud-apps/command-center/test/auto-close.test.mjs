// POST /v1/tasks/:id/close (Jon, 2026-11-11): Ana (and the dispatcher, as ana) closes an internal card in review
// whose newest proof QC passed. Since 2026-11-28 (t_1aca1b0e675e4921) the card's owner bot may close it too, for any
// project but sponsor, money and make-public (video) cards; a non-owner bot is refused.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../src/api.js';
import { sha256Hex } from '../src/bots.js';
import { sqliteD1 } from './sqlited1.mjs';

const TOKENS = { ana: `ccb_${'a'.repeat(43)}`, developer: `ccb_${'d'.repeat(43)}`, qc: `ccb_${'q'.repeat(43)}` };
const ID = 't_0123456789abcdef';

function call(env, method, path, { bot, body } = {}) {
  const headers = new Headers();
  if (bot) headers.set('Authorization', `Bearer ${TOKENS[bot]}`);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  const init = { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) };
  return handleApi(new Request(`https://jonmac.ai/dashboard/api/v1${path}`, init), env).then(async (r) => ({ status: r.status, body: await r.json() }));
}

// One card plus its proofs ([status, created_at] oldest first) and an optional "sent back by Jon" event.
async function setup({ status = 'review', owner = 'developer', project = 'coding', stage = null, title = 'Dashboard tool fix', kind = 'test', link = 'https://example.com/p', proofs = [['passed', '2026-11-11T10:00:00Z']], sentBack } = {}) {
  const db = sqliteD1();
  for (const [bot, token] of Object.entries(TOKENS)) {
    await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(token), bot, '2026-11-01T00:00:00.000Z').run();
  }
  await db.prepare(`INSERT INTO bot_tasks (id, title, owner, status, project, stage, created_by, updated_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'ana', 'ana', '2026-11-11T09:00:00Z', '2026-11-11T09:00:00Z')`).bind(ID, title, owner, status, project, stage).run();
  let n = 0;
  for (const [s, at] of proofs) {
    await db.prepare(`INSERT INTO bot_proofs (id, task_id, kind, link, status, created_by, created_at, checked_by, checked_at)
      VALUES (?, ?, ?, ?, ?, 'developer', ?, ?, ?)`)
      .bind(`p_${String(n++).padStart(16, '0')}`, ID, kind, link, s, at, s === 'pending' ? null : 'qc', s === 'pending' ? null : at.replace('T10', 'T10').replace(/:00Z$/, ':30Z')).run();
  }
  if (sentBack) {
    await db.prepare(`INSERT INTO bot_task_events (id, task_id, at, "by", kind, detail) VALUES ('e_1', ?, ?, 'jon', 'status', 'status review → doing (sent back by Jon)')`).bind(ID, sentBack).run();
  }
  return { db, env: { DB: db, SESSION_SECRET: 'test-session-secret-32-bytes-ok!' } };
}

const close = (env, bot = 'ana', body = {}) => call(env, 'POST', `/tasks/${ID}/close`, { bot, body });
const statusOf = async (env) => (await call(env, 'GET', `/tasks/${ID}`, { bot: 'ana' })).body.task;

test('an internal card in review with a QC-passed newest proof closes, with the note in its history', async () => {
  const { env } = await setup();
  const r = await close(env, 'ana', { note: 'PR merged and deployed' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.task.status, r.body.task.updatedBy, typeof r.body.task.doneAt], ['done', 'ana', 'string']);
  const card = await statusOf(env);
  assert.ok(card.history.some((h) => h.by === 'ana' && h.detail === 'status review → done (auto-closed: QC passed and live. PR merged and deployed)'));
});

test('planted faults: video, sponsor and money cards are refused and stay in review', async () => {
  const cases = [
    { owner: 'video-editor', project: 'home-guide-press' }, { owner: 'jon-mac-youtube', project: 'jon-mac' },
    { owner: 'hgp-scripts' }, { owner: 'home-guide-press' }, { stage: 'edit' }, { stage: 'publish' }, { stage: 'sponsor review' },
    { owner: 'sponsors', project: 'sponsors' }, { project: 'sponsors' }, { owner: 'accounting', project: 'accounting' }, { project: 'accounting' },
  ];
  for (const c of cases) {
    const { env } = await setup(c);
    const r = await close(env);
    assert.equal(r.status, 403, JSON.stringify(c));
    assert.equal((await statusOf(env)).status, 'review', JSON.stringify(c));
  }
});

test('planted faults: allowlist and case/whitespace: unlisted owner plus non-internal project is refused', async () => {
  const cases = [
    { owner: 'new-video-bot', project: 'home-guide-press' }, { owner: 'cash-bot', project: 'money' },
    { owner: 'developer', project: 'viral-view' }, { owner: 'developer', project: 'Short-Form' },
    { owner: 'moneyclaw', project: 'coding' }, { owner: 'short-form', project: null }, { owner: ' Spotify ', project: 'historient' },
    { owner: 'scarlett', project: 'jonmacai' }, { owner: 'scarlett', project: 'jon-mac' },
    { owner: 'Video-Editor', project: 'coding' }, { owner: ' JON ', project: 'coding' }, { owner: 'developer', project: ' Sponsors ' },
    { stage: 'EDIT' }, { stage: ' Sponsor Review ' }, { owner: 'developer', project: 'Accounting' },
  ];
  for (const c of cases) {
    const { env } = await setup(c);
    const r = await close(env);
    assert.equal(r.status, 403, JSON.stringify(c));
    assert.equal((await statusOf(env)).status, 'review', JSON.stringify(c));
  }
  const { env } = await setup({ project: ' Coding ', owner: 'Developer' });
  assert.equal((await close(env)).status, 200);
});

test('ms vs no-ms timestamps in the same second cannot flip the order', async () => {
  // checked at 10:00:01Z, sent back at 10:00:01.500Z: same second, refused (raw string compare would have closed it)
  let { env, db } = await setup({ proofs: [['passed', '2026-11-11T10:00:00Z']], sentBack: '2026-11-11T10:00:30.500Z' });
  assert.equal((await close(env)).status, 409);
  // checked 10:00:30Z vs sent back 10:00:30.500Z
  ({ env } = await setup({ proofs: [['passed', '2026-11-11T10:00:00Z']], sentBack: '2026-11-11T10:00:30.000Z' }));
  assert.equal((await close(env)).status, 409);
  // genuinely later with ms: closes
  ({ env } = await setup({ proofs: [['passed', '2026-11-11T10:01:00.250Z']], sentBack: '2026-11-11T10:00:00Z' }));
  assert.equal((await close(env)).status, 200);
});

test('planted faults: no passed proof, or a newer proof pending or failed, is refused', async () => {
  const cases = [
    { proofs: [] },
    { proofs: [['pending', '2026-11-11T10:00:00Z']] },
    { proofs: [['failed', '2026-11-11T10:00:00Z']] },
    { proofs: [['passed', '2026-11-11T10:00:00Z'], ['pending', '2026-11-11T11:00:00Z']] },
    { proofs: [['passed', '2026-11-11T10:00:00Z'], ['failed', '2026-11-11T11:00:00Z']] },
    { proofs: [['passed', '2026-11-11T10:00:00Z']], sentBack: '2026-11-11T12:00:00Z' }, // passed before Jon sent it back
  ];
  for (const c of cases) {
    const { env } = await setup(c);
    const r = await close(env);
    assert.equal(r.status, 409, JSON.stringify(c));
    assert.equal((await statusOf(env)).status, 'review', JSON.stringify(c));
  }
});

test('planted faults: a card not in review is refused', async () => {
  for (const status of ['todo', 'doing', 'waiting_on_jon', 'qc', 'done', 'cancelled']) {
    const { env } = await setup({ status });
    assert.equal((await close(env)).status, 409, status);
    assert.equal((await statusOf(env)).status, status);
  }
});

test('planted faults: a non-owner bot, qc and no token are refused; PATCH done stays refused for ana', async () => {
  const { env } = await setup({ owner: 'piper' });
  assert.equal((await close(env, 'developer')).status, 403);
  assert.equal((await close(env, 'qc')).status, 403);
  assert.equal((await call(env, 'POST', `/tasks/${ID}/close`, { body: {} })).status, 401);
  assert.equal((await call(env, 'PATCH', `/tasks/${ID}`, { bot: 'ana', body: { status: 'done' } })).status, 403);
  assert.equal((await statusOf(env)).status, 'review');
});

// Jon, 2026-11-28 (t_1aca1b0e675e4921): the owner bot closes its own QC-passed card on any project but sponsor, money
// and make-public. The old code refused every one of the allowed cases below (coding-only, Ana-only).
test('owner bot closes its own QC-passed card on coding, other and no project', async () => {
  const cases = [{}, { project: 'dashboard' }, { project: 'research' }, { project: null }, { project: 'unsorted', owner: 'scarlett' }, { project: ' Historient ', owner: 'Developer' }];
  for (const c of cases) {
    const { env } = await setup(c);
    const bot = (c.owner || 'developer').trim().toLowerCase() === 'developer' ? 'developer' : 'ana';
    const r = await close(env, bot, { note: 'live' });
    assert.equal(r.status, 200, JSON.stringify([c, r.body]));
    assert.deepEqual([r.body.task.status, r.body.task.updatedBy], ['done', bot], JSON.stringify(c));
  }
});

test('planted faults: the owner bot cannot close a sponsor, money or make-public card', async () => {
  const cases = [
    { project: 'sponsors' }, { project: 'accounting' }, { project: 'jonmacai' }, { project: 'jon-mac' }, { project: 'coding', stage: 'publish' },
    { project: 'coding', title: 'Acme sponsor deal page' }, { project: null, title: 'Send invoice to Acme' },
    { project: 'research', title: 'GST filing helper' }, { project: 'coding', title: 'Make the Commas video public on YouTube' },
    { project: null, title: 'Post to Instagram: launch reel' }, { project: 'coding', title: 'Set it public' },
    { project: null, title: 'Publish Commas video on YouTube' }, { project: null, title: 'Upload reel to TikTok' },
    { project: null, title: 'Post the reel to Instagram' }, { project: null, title: 'Set the video to public' },
    { project: null, title: 'Go live on YouTube' }, { project: null, title: 'Schedule the 9am reel' }, { project: null, title: 'Refunds for Acme' },
    { project: 'coding', kind: 'render' }, { project: null, link: 'https://jonmac.ai/review/abc' },
    { project: null, title: 'Publish Commas video' }, { project: null, title: 'Post Commas video' },
    { project: null, title: 'Set Commas YouTube public' }, { project: null, title: 'Premiere Commas on YouTube' },
    { project: null, title: 'Tweet launch thread' },
  ];
  for (const c of cases) {
    for (const bot of ['developer', 'ana']) {
      const { env } = await setup(c);
      const r = await close(env, bot);
      assert.equal(r.status, 403, JSON.stringify([bot, c, r.body]));
      assert.equal((await statusOf(env)).status, 'review', JSON.stringify(c));
    }
  }
});

test('planted faults: the owner bot cannot close when its newest proof has not passed QC', async () => {
  for (const proofs of [[], [['pending', '2026-11-11T10:00:00Z']], [['passed', '2026-11-11T10:00:00Z'], ['failed', '2026-11-11T11:00:00Z']]]) {
    const { env } = await setup({ project: 'dashboard', proofs });
    assert.equal((await close(env, 'developer')).status, 409, JSON.stringify(proofs));
    assert.equal((await statusOf(env)).status, 'review');
  }
});

test('planted faults: a bot that does not own the card cannot close it', async () => {
  const { env } = await setup({ owner: 'piper', project: 'dashboard' });
  assert.equal((await close(env, 'developer')).status, 403);
  assert.equal((await close(env, 'qc')).status, 403);
  assert.equal((await statusOf(env)).status, 'review');
  assert.equal((await close(env, 'ana')).status, 200);
});

test('dev titles that only look like sponsor/money/public words are not held', async () => {
  for (const title of ['Taxonomy for card tags', 'Issue: longs published while failing the publish gate', 'Bankroll chart axis fix', 'Scheduler retry fix', 'Schedule fix for x-axis']) {
    const { env } = await setup({ project: 'coding', title });
    assert.equal((await close(env, 'developer')).status, 200, title);
  }
});

test('planted faults: a held card stays held after a PATCH of its project, owner or title', async () => {
  const patches = [
    [{ project: 'sponsors' }, { project: 'coding' }], [{ project: 'accounting' }, { project: null }],
    [{ owner: 'sponsors' }, { owner: 'developer' }], [{ owner: 'moneyclaw' }, { owner: 'developer' }],
    [{ title: 'Acme sponsor deal page' }, { title: 'Deal page' }], [{ title: 'Send invoice to Acme' }, { title: 'Send note' }],
  ];
  for (const [held, freed] of patches) {
    const { env } = await setup({ project: 'coding', ...held });
    const p = await call(env, 'PATCH', `/tasks/${ID}`, { bot: 'ana', body: freed });
    assert.equal(p.status, 200, JSON.stringify([freed, p.body]));
    for (const bot of ['developer', 'ana']) assert.equal((await close(env, bot)).status, 403, JSON.stringify([bot, held, freed]));
    assert.equal((await statusOf(env)).status, 'review', JSON.stringify(held));
  }
  // a video stage cleared by PATCH stays held
  const s = await setup({ project: 'coding' });
  for (const stage of ['publish', '']) assert.equal((await call(s.env, 'PATCH', `/tasks/${ID}`, { bot: 'ana', body: { stage } })).status, 200, stage);
  assert.equal((await close(s.env, 'ana')).status, 403);
  // a video project retagged coding (the dispatcher's path for a Type: coding card) may close, but only as ana
  const { env } = await setup({ project: 'jonmacai' });
  assert.equal((await call(env, 'PATCH', `/tasks/${ID}`, { bot: 'developer', body: { project: 'coding' } })).status, 200);
  assert.equal((await close(env, 'developer')).status, 403);
  assert.equal((await close(env, 'ana')).status, 200);
});

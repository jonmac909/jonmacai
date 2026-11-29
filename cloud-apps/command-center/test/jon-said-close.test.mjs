// POST /v1/tasks/:id/close with jonSaid (Jon, 2026-11-29): any team bot closes any open card when Jon told it to, his
// words stored in the history. Sponsor, money and make-public cards still need Jon unless his words name the card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../src/api.js';
import { sha256Hex } from '../src/bots.js';
import { sqliteD1 } from './sqlited1.mjs';

const TOKENS = { ana: `ccb_${'a'.repeat(43)}`, developer: `ccb_${'d'.repeat(43)}`, qc: `ccb_${'q'.repeat(43)}` };
const ID = 't_c5d7456789abcdef';

function call(env, method, path, { bot, body } = {}) {
  const headers = new Headers();
  if (bot) headers.set('Authorization', `Bearer ${TOKENS[bot]}`);
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  const init = { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) };
  return handleApi(new Request(`https://jonmac.ai/dashboard/api/v1${path}`, init), env).then(async (r) => ({ status: r.status, body: await r.json() }));
}

// One card with no proof at all, so the old path's QC rule can never pass it.
async function setup({ status = 'review', owner = 'developer', project = 'coding', stage = null, title = 'Dashboard tool fix' } = {}) {
  const db = sqliteD1();
  for (const [bot, token] of Object.entries(TOKENS)) {
    await db.prepare('INSERT INTO bot_tokens (token_hash, bot, created_at) VALUES (?, ?, ?)').bind(await sha256Hex(token), bot, '2026-11-01T00:00:00.000Z').run();
  }
  await db.prepare(`INSERT INTO bot_tasks (id, title, owner, status, project, stage, created_by, updated_by, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'ana', 'ana', '2026-11-11T09:00:00Z', '2026-11-11T09:00:00Z')`).bind(ID, title, owner, status, project, stage).run();
  return { env: { DB: db, SESSION_SECRET: 'test-session-secret-32-bytes-ok!' } };
}

const close = (env, bot, body) => call(env, 'POST', `/tasks/${ID}/close`, { bot, body });
const card = async (env) => (await call(env, 'GET', `/tasks/${ID}`, { bot: 'ana' })).body.task;

test('a bot that is not Ana nor the owner closes a review card on Jon\'s word, quote stored', async () => {
  const { env } = await setup();
  const r = await close(env, 'qc', { jonSaid: '  just close that one  ' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.deepEqual([r.body.task.status, r.body.task.updatedBy], ['done', 'qc']);
  assert.ok((await card(env)).history.some((h) => h.by === 'qc' && h.detail === "status review → done (closed on Jon's word. Jon said: just close that one)"));
});

test('planted fault: the same close without jonSaid (or blank) is refused as before', async () => {
  for (const body of [{}, { jonSaid: '   ' }, { note: 'Jon said so' }]) {
    const { env } = await setup();
    const r = await close(env, 'qc', body);
    assert.equal(r.status, 403, JSON.stringify(body));
    assert.equal((await card(env)).status, 'review');
  }
});

test('any open status closes; done, cancelled and deleted cards, bad and long quotes are refused', async () => {
  for (const status of ['todo', 'doing', 'blocked', 'qc']) {
    const { env } = await setup({ status });
    assert.equal((await close(env, 'developer', { jonSaid: 'close it' })).status, 200, status);
  }
  for (const status of ['done', 'cancelled', 'deleted']) {
    const { env } = await setup({ status });
    assert.equal((await close(env, 'qc', { jonSaid: 'close it' })).status, 409, status);
  }
  const { env } = await setup();
  assert.equal((await close(env, 'qc', { jonSaid: 'x'.repeat(501) })).status, 400);
  assert.equal((await close(env, 'qc', { jonSaid: { a: 1 } })).status, 400);
  assert.equal((await call(env, 'POST', `/tasks/${ID}/close`, { body: { jonSaid: 'close it' } })).status, 401);
  assert.equal((await card(env)).status, 'review');
});

test('planted fault: sponsor, money and make-public cards are refused unless Jon\'s words name the card', async () => {
  const jonOnly = [{ project: 'sponsors', owner: 'sponsors' }, { project: 'accounting' }, { owner: 'jon' }, { stage: 'publish' }];
  for (const c of jonOnly) {
    const { env } = await setup({ ...c, title: 'Acme sponsor deal' });
    for (const jonSaid of ['close it', 'close c5d7456', 'close xc5d7', 'close the acme deal']) {
      const r = await close(env, 'qc', { jonSaid });
      assert.equal(r.status, 403, `${JSON.stringify(c)} ${jonSaid}`);
      assert.match(r.body.error, /need Jon himself/);
    }
    assert.equal((await card(env)).status, 'review');
  }
  for (const jonSaid of ['close Acme  Sponsor deal please', `close ${ID}`, 'close C5D7456789ABCDEF', 'close c5d7, done', 'close t_c5d7']) {
    const { env } = await setup({ project: 'sponsors', owner: 'sponsors', title: 'Acme sponsor deal' });
    const r = await close(env, 'qc', { jonSaid });
    assert.equal(r.status, 200, `${jonSaid} ${JSON.stringify(r.body)}`);
    assert.ok((await card(env)).history.some((h) => h.detail.endsWith(`Jon said: ${jonSaid})`)));
  }
});

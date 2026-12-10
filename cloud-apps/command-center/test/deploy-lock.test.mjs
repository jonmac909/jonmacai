// The deploy lock in scripts/deploy.ps1: no real deploy, no wrangler. Each run dot-sources deploy.ps1 (which only
// defines Invoke-WithDeployLock when dot-sourced) and runs a stub body under a temp DEPLOY_LOCK_PATH.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, statSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const deployPs1 = resolve(import.meta.dirname, '../scripts/deploy.ps1');
const isWin = process.platform === 'win32';

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'deplock-'));
  return { dir, lock: join(dir, 'jonmacai-deploy.lock'), log: join(dir, 'log.txt') };
}

// body: PowerShell run as the "deploy". Resolves {status, out}.
function run({ dir, lock }, { owner, body, wait = 20, poll = 1, name = 'drv' }) {
  const drv = join(dir, `${name}.ps1`);
  writeFileSync(drv, `$ErrorActionPreference='Stop'
. '${deployPs1}'
Invoke-WithDeployLock -WaitSeconds ${wait} -PollSeconds ${poll} -Body { ${body} }
`);
  const env = { ...process.env, DEPLOY_LOCK_PATH: lock };
  delete env.DEPLOY_OWNER;
  if (owner) env.DEPLOY_OWNER = owner;
  return new Promise((res) => {
    const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', drv], { env, windowsHide: true });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (status) => res({ status, out }));
  });
}

test('deploy.ps1 wraps Invoke-WranglerDeploy in the lock', { skip: !isWin && 'needs Windows PowerShell' }, () => {
  const src = readFileSync(deployPs1, 'utf8');
  const lockAt = src.indexOf('Invoke-WithDeployLock -Body {');
  const deployAt = src.indexOf('Invoke-WranglerDeploy -Wrangler');
  assert.ok(lockAt > 0 && deployAt > lockAt, 'Invoke-WranglerDeploy must run inside Invoke-WithDeployLock');
});

test('two parallel runs: only one deploys at a time, lock released after', { skip: !isWin && 'needs Windows PowerShell' }, async () => {
  const s = setup();
  const body = (tag) => `Add-Content '${s.log}' 'start ${tag}'; Start-Sleep -Seconds 3; Add-Content '${s.log}' 'end ${tag}'`;
  const [a, b] = await Promise.all([
    run(s, { owner: 'jobA', body: body('A'), name: 'a' }),
    run(s, { owner: 'jobB', body: body('B'), name: 'b' }),
  ]);
  assert.equal(a.status, 0, a.out);
  assert.equal(b.status, 0, b.out);
  const lines = readFileSync(s.log, 'utf8').trim().split(/\r?\n/);
  assert.equal(lines.length, 4, lines.join('|'));
  assert.match(lines[0], /^start (A|B)$/);
  const first = lines[0].slice(-1);
  assert.deepEqual(lines, [`start ${first}`, `end ${first}`, `start ${first === 'A' ? 'B' : 'A'}`, `end ${first === 'A' ? 'B' : 'A'}`]);
  assert.match(a.out + b.out, /deploy lock held by 'job[AB] /);
  assert.equal(existsSync(s.lock), false);
});

test('lock holds owner + UTC time while the deploy runs', { skip: !isWin && 'needs Windows PowerShell' }, async () => {
  const s = setup();
  const r = await run(s, { owner: 'jobC', body: `Copy-Item '${s.lock}' '${s.log}'` });
  assert.equal(r.status, 0, r.out);
  assert.match(readFileSync(s.log, 'utf8'), /^jobC \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
  const r2 = await run(s, { body: `Copy-Item '${s.lock}' '${s.log}'`, name: 'noowner' });
  assert.equal(r2.status, 0, r2.out);
  assert.match(readFileSync(s.log, 'utf8'), /^deploy\.ps1 pid \d+ \d{4}-/);
  assert.equal(existsSync(s.lock), false);
});

test('foreign lock: waits, then aborts non-zero; file untouched (even if stale)', { skip: !isWin && 'needs Windows PowerShell' }, async () => {
  const s = setup();
  const held = 'otherjob 2026-12-01T00:00:00Z';
  writeFileSync(s.lock, held);
  const old = new Date('2026-12-01T00:00:00Z');
  utimesSync(s.lock, old, old);
  const r = await run(s, { owner: 'jobD', body: `Add-Content '${s.log}' 'DEPLOYED'`, wait: 3, poll: 1 });
  assert.notEqual(r.status, 0);
  assert.match(r.out, /held by 'otherjob 2026-12-01T00:00:00Z'/);
  assert.match(r.out, /not deploying/);
  assert.equal(existsSync(s.log), false, 'body must not run');
  assert.equal(readFileSync(s.lock, 'utf8'), held);
  assert.equal(statSync(s.lock).mtimeMs, old.getTime());
});

test('foreign lock released while waiting: the waiter then deploys', { skip: !isWin && 'needs Windows PowerShell' }, async () => {
  const s = setup();
  // Holder A takes the lock and keeps it 3 s; B (owner jobB, different) must wait, then run.
  const [a, b] = await Promise.all([
    run(s, { owner: 'jobA', body: `Start-Sleep -Seconds 3; Add-Content '${s.log}' 'A'`, name: 'a' }),
    new Promise((r) => setTimeout(r, 1200)).then(() => run(s, { owner: 'jobB', body: `Add-Content '${s.log}' 'B'`, name: 'b' })),
  ]);
  assert.equal(a.status, 0, a.out);
  assert.equal(b.status, 0, b.out);
  assert.deepEqual(readFileSync(s.log, 'utf8').trim().split(/\r?\n/), ['A', 'B']);
});

test('owner match (helper took the lock by hand): runs, and leaves that lock for the helper', { skip: !isWin && 'needs Windows PowerShell' }, async () => {
  const s = setup();
  const held = 'jobE 2026-12-10T16:00:00Z';
  writeFileSync(s.lock, held);
  const r = await run(s, { owner: 'jobE', body: `Add-Content '${s.log}' 'DEPLOYED'`, wait: 3 });
  assert.equal(r.status, 0, r.out);
  assert.equal(readFileSync(s.log, 'utf8').trim(), 'DEPLOYED');
  assert.equal(readFileSync(s.lock, 'utf8'), held);
  // Owner compare is on the whole first word: a prefix does not match.
  const r2 = await run(s, { owner: 'job', body: `Add-Content '${s.log}' 'WRONG'`, wait: 2, name: 'prefix' });
  assert.notEqual(r2.status, 0);
  assert.doesNotMatch(readFileSync(s.log, 'utf8'), /WRONG/);
});

test('release only by owner: a lock replaced during the deploy is left in place', { skip: !isWin && 'needs Windows PowerShell' }, async () => {
  const s = setup();
  const r = await run(s, { owner: 'jobF', body: `[IO.File]::WriteAllText('${s.lock}', 'intruder 2026-12-10T00:00:00Z')` });
  assert.equal(r.status, 0, r.out);
  assert.equal(readFileSync(s.lock, 'utf8'), 'intruder 2026-12-10T00:00:00Z');
  assert.match(r.out, /left in place/);
});

test('failure inside the deploy still releases the lock and exits non-zero', { skip: !isWin && 'needs Windows PowerShell' }, async () => {
  const s = setup();
  const r = await run(s, { owner: 'jobG', body: `Add-Content '${s.log}' 'ran'; throw 'wrangler boom'` });
  assert.notEqual(r.status, 0);
  assert.match(r.out, /wrangler boom/);
  assert.equal(readFileSync(s.log, 'utf8').trim(), 'ran');
  assert.equal(existsSync(s.lock), false);
});

test('DEPLOY_OWNER with a space is refused before touching the lock', { skip: !isWin && 'needs Windows PowerShell' }, async () => {
  const s = setup();
  const r = await run(s, { owner: 'two words', body: `Add-Content '${s.log}' 'ran'` });
  assert.notEqual(r.status, 0);
  assert.match(r.out, /one word/);
  assert.equal(existsSync(s.log), false);
  assert.equal(existsSync(s.lock), false);
});

// Behaviour tests for mac/qwen-switch.sh: the real script runs under zsh when installed, else bash (it is written in
// the zsh/bash common subset), with stub launchctl, curl, lsof, plutil, ps, stat and sleep plus a fake llama-server on
// PATH. Only the Mac can test real launchd, the Login Items (BTM) block, real lsof/ps output, zsh itself (`zsh -n` runs
// at install, mac/INSTALL.md) and how long the Metal llama-server takes to listen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = readFileSync(new URL('../mac/qwen-switch.sh', import.meta.url), 'utf8');
const SECRET = 'a1'.repeat(32);
const ORIG_PATH = 'PATH=/usr/bin:/bin:/usr/sbin:/sbin';

function findShells() {
  const cands = process.platform === 'win32'
    ? [join(process.env.ProgramFiles || 'C:\\Program Files', 'Git', 'bin', 'bash.exe')].filter((p) => existsSync(p))
    : ['zsh', 'bash'];
  return cands.filter((sh) => {
    const r = spawnSync(sh, ['-c', 'echo ok'], { encoding: 'utf8' });
    return r.status === 0 && r.stdout.trim() === 'ok';
  });
}
const SHELLS = findShells();
const px = (p) => (process.platform === 'win32' ? p.replace(/\\/g, '/').replace(/^([A-Za-z]):/, (_, d) => `/${d.toLowerCase()}`) : p);
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

const STUBS = {
  // launchd job: loaded = bootstrapped; running = the pid in jobpid is alive. btm_block = launchd will not run it.
  launchctl: `#!/bin/bash
printf '%s\\n' "$*" >> "$QS/calls"
alive() { [[ -s $QS/jobpid ]] && kill -0 "$(cat "$QS/jobpid")" 2>/dev/null; }
case $1 in
  print) [[ -e $QS/loaded ]] || exit 113
    if alive; then echo "state = running"; echo "pid = $(cat "$QS/jobpid")"
    else echo "state = not running"; echo "last exit code = $(cat "$QS/exitcode" 2>/dev/null || echo '(never exited)')"; fi ;;
  bootstrap) [[ -e $QS/bootstrap_fail ]] && exit 5; touch "$QS/loaded" ;;
  bootout) [[ -e $QS/bootout_fail ]] && exit 5; alive && kill "$(cat "$QS/jobpid")"; rm -f "$QS/loaded" "$QS/jobpid" ;;
  kickstart) [[ -e $QS/loaded ]] || exit 113; [[ -e $QS/btm_block ]] && exit 0
    [[ -e $QS/crash ]] && echo 1 > "$QS/exitcode"
    "$QS_BIN/llama-server" > /dev/null 2>&1 < /dev/null & echo $! > "$QS/jobpid" ;;
  enable) rm -f "$QS/disabled" ;;
  disable) touch "$QS/disabled" ;;
esac
exit 0
`,
  'llama-server': `#!/bin/bash
echo $$ >> "$QS/pids"
[[ -e $QS/crash ]] && exit 1
echo $$ > "$QS/listen"
trap 'exit 0' TERM
PATH=/usr/bin:/bin
while :; do sleep 1 & wait $!; done
`,
  curl: `#!/bin/bash
printf '%s\\n' "$*" >> "$QS/argv"
[[ $1 == -q ]] || echo "curl without -q first" >> "$QS/bad"
url=\${@: -1}
if [[ $url == http://127.0.0.1:* ]]; then
  [[ $url == http://127.0.0.1:8080/health ]] || exit 7
  [[ -s $QS/listen && -e $QS/healthy ]] && kill -0 "$(cat "$QS/listen")" 2>/dev/null && { echo '{"status":"ok"}'; exit 0; }
  exit 7
fi
cfg=$(cat)
[[ $cfg == *"Authorization: Bearer "* ]] || echo "no bearer on stdin" >> "$QS/bad"
while (( $# )); do [[ $1 == -d ]] && printf '%s\\n' "$2" >> "$QS/reports"; shift; done
[[ -e $QS/unreachable ]] && exit 7
printf '%s\\n%s' "$(cat "$QS/answer" 2>/dev/null || echo '{"desired":null}')" "$(cat "$QS/http" 2>/dev/null || echo 200)"
`,
  lsof: `#!/bin/bash
[[ " $* " == *" -iTCP:8080 "* && " $* " == *" -sTCP:LISTEN "* && " $* " == *" -t "* ]] || { echo "lsof $*" >> "$QS/bad"; exit 1; }
for f in listen other; do [[ -s $QS/$f ]] && p=$(cat "$QS/$f") && kill -0 "$p" 2>/dev/null && echo "$p"; done
exit 0
`,
  ps: `#!/bin/bash
while (( $# )); do [[ $1 == -p ]] && pid=$2; shift; done
if [[ -s $QS/listen && $pid == "$(cat "$QS/listen")" ]]; then echo " $UID /Users/jonmac/warmind/llama.cpp/llama-server"
else echo " $UID /usr/bin/python3"; fi
`,
  plutil: `#!/bin/bash
case $2 in
  ProgramArguments.0) echo "$QS_BIN/llama-server" ;;
  ProgramArguments.1) echo --port ;;
  ProgramArguments.2) echo 8080 ;;
  *) exit 1 ;;
esac
`,
  stat: `#!/bin/bash
[[ $1 == -f && $2 == '%Lp %u' ]] || exit 1
echo "$(cat "$QS/mode" 2>/dev/null || echo 600) $UID"
`,
  sleep: '#!/bin/bash\nexit 0\n',
  // Stats tools in macOS output format (flag file nostats = the tool is missing or fails).
  iostat: `#!/bin/bash
[[ -e $QS/nostats ]] && exit 1
[[ "$*" == "-n 0 -c 2 -w 1" ]] || { echo "iostat $*" >> "$QS/bad"; exit 1; }
printf '%s\\n' '              cpu    load average' '    us  sy  id   1m   5m   15m' '     3   2  95  2.10 2.00 1.90' '     7   3  90  2.10 2.00 1.90'
`,
  vm_stat: `#!/bin/bash
[[ -e $QS/nostats ]] && exit 1
printf '%s\\n' 'Mach Virtual Memory Statistics: (page size of 16384 bytes)' 'Pages free:                               12345.' 'Pages wired down:                        200000.' 'Pages purgeable:                          10000.' 'Anonymous pages:                         500000.' 'Pages occupied by compressor:             50000.'
`,
  sysctl: `#!/bin/bash
[[ -e $QS/nostats ]] && exit 1
[[ "$*" == "-n hw.memsize" ]] && echo 34359738368
`,
  ioreg: `#!/bin/bash
[[ -e $QS/nostats ]] && exit 1
echo '+-o AGXAcceleratorG14X  <class AGXAcceleratorG14X>'
echo '    "PerformanceStatistics" = {"Device Utilization %"=7,"In use system memory"=24302436352,"Alloc system memory"=30000000000}'
`,
};

function harness(shell) {
  const root = mkdtempSync(join(tmpdir(), 'qwen-switch-'));
  const home = join(root, 'home'), bin = join(root, 'bin'), st = join(root, 'st'), wm = join(home, 'warmind');
  for (const d of [wm, join(home, 'Library', 'LaunchAgents'), bin, st]) mkdirSync(d, { recursive: true });
  for (const [name, body] of Object.entries(STUBS)) { writeFileSync(join(bin, name), body); chmodSync(join(bin, name), 0o755); }
  const copy = SCRIPT.replace(ORIG_PATH, `PATH=${px(bin)}:/usr/bin:/bin:/usr/sbin:/sbin`);
  assert.notEqual(copy, SCRIPT, 'stub PATH put in front');
  writeFileSync(join(root, 'qwen-switch.sh'), copy);
  writeFileSync(join(home, 'Library', 'LaunchAgents', 'com.jonmac.warmind-llama.plist'), 'stub');
  // No newline after the last line: the SECRET line must still be read.
  writeFileSync(join(wm, 'qwen-switch.conf'), `URL=https://monitor.test/monitor/api/mbp-qwen/device\nSECRET=${SECRET}`);
  const env = { ...process.env, HOME: px(home), QS: px(st), QS_BIN: px(bin) };
  const f = (n) => join(st, n);
  const read = (p) => (existsSync(p) ? readFileSync(p, 'utf8') : '');
  const lines = (p) => read(p).split('\n').filter(Boolean);
  const h = {
    run(times = 1) {
      for (let i = 0; i < times; i++) {
        const r = spawnSync(shell, [px(join(root, 'qwen-switch.sh'))], { env, encoding: 'utf8', timeout: 60000 });
        assert.equal(r.status, 0, `script exit ${r.status} ${r.stderr}`);
      }
    },
    set: (n, v = '') => writeFileSync(f(n), v),
    unset: (n) => rmSync(f(n), { force: true }),
    has: (n) => existsSync(f(n)),
    actions: () => lines(f('calls')).map((l) => l.split(' ')[0]).filter((v) => v !== 'print'),
    count: (verb) => h.actions().filter((v) => v === verb).length,
    reports: () => lines(f('reports')).map((l) => JSON.parse(l).actual),
    last: () => h.reports().at(-1),
    bodies: () => lines(f('reports')).map((l) => JSON.parse(l)),
    log: () => lines(join(wm, 'logs', 'qwen-switch.log')),
    direct: () => h.log().filter((l) => l.includes('started its ProgramArguments directly')).length,
    bad: () => read(f('bad')),
    argv: () => read(f('argv')),
    state: () => Object.fromEntries(lines(join(wm, '.qwen-switch.state')).map((l) => l.split('=')).map(([k, v]) => [k, Number(v)])),
    setState: (o) => writeFileSync(join(wm, '.qwen-switch.state'), Object.entries(o).map(([k, v]) => `${k}=${v}\n`).join('')),
    alive(n) {
      const p = read(f(n)).trim();
      return !!p && spawnSync(shell, ['-c', `kill -0 ${Number(p)}`]).status === 0;
    },
    waitAlive(n) { for (let i = 0; i < 50 && !h.alive(n); i++) pause(100); return h.alive(n); },
    foreign() { // a process that is not llama-server, as the port's listener (only this harness starts and stops it)
      const r = spawnSync(shell, ['-c', 'PATH=/usr/bin:/bin; sleep 120 > /dev/null 2>&1 < /dev/null & echo $!'], { encoding: 'utf8' });
      h.set('other', r.stdout.trim());
    },
    cleanup() { // stop only the pids this harness's fakes recorded
      const pids = [...lines(f('pids')), read(f('other')).trim()].filter((p) => /^\d+$/.test(p));
      if (pids.length) spawnSync(shell, ['-c', `kill -9 ${pids.join(' ')} 2>/dev/null; true`]);
      try { rmSync(root, { recursive: true, force: true }); } catch { /* a dying fake may still hold the folder */ }
    },
  };
  return h;
}

const now = () => Math.floor(Date.now() / 1000);
const shellTest = (name, fn) => {
  if (!SHELLS.length) return test(name, { skip: 'no zsh or bash to run the Mac script' }, () => {});
  for (const sh of SHELLS) {
    test(`${name} [${sh.includes('zsh') ? 'zsh' : 'bash'}]`, (t) => {
      const h = harness(sh);
      t.after(() => h.cleanup());
      fn(h);
    });
  }
};

test('mbp-qwen mac script: syntax check in every shell found (zsh -n also runs on the Mac at install)', { skip: !SHELLS.length && 'no shell' }, () => {
  for (const sh of SHELLS) assert.equal(spawnSync(sh, ['-n', px(fileURLToPath(new URL('../mac/qwen-switch.sh', import.meta.url)))]).status, 0, sh);
});

// Planted (stats cards): on main the report carries only actual and health.
shellTest('mbp-qwen mac: report carries CPU/RAM/VRAM numbers; only actual+health when the tools fail', (h) => {
  h.run();
  assert.equal(h.bad(), '');
  assert.deepEqual(h.bodies().at(-1), {
    actual: 'off', health: 'fail',
    cpu: 10, ram_used: (500000 - 10000 + 200000 + 50000) * 16384, ram_total: 34359738368, gpu_mem: 24302436352, gpu_busy: 7,
  });
  h.set('nostats'); h.run();
  assert.deepEqual(h.bodies().at(-1), { actual: 'off', health: 'fail' });
  // a report after an action reuses the same numbers (stats read once per run)
  h.unset('nostats'); h.set('loaded'); h.set('answer', '{"desired":"off"}'); h.run();
  const b = h.bodies().slice(-2);
  assert.equal(b.length, 2);
  assert.deepEqual(b[0], { ...b[1], actual: b[0].actual });
  assert.equal(b[1].ram_total, 34359738368);
});

shellTest('mbp-qwen mac: monitor unreachable, HTTP error or junk answer -> no change at all', (h) => {
  h.set('answer', '{"desired":"on"}');
  h.set('unreachable'); h.run(); h.unset('unreachable');
  h.set('http', '500'); h.run(); h.unset('http');
  for (const junk of ['<html>{"desired":"on"}</html>', '{"desired":"ON"}', '{"desired":"on; reboot"}', '{"desired":["on"]}', '{"desired":"on","x":1}', 'null']) {
    h.set('answer', junk); h.run();
  }
  h.set('loaded'); h.set('answer', '{"desired":"of"}'); h.run();
  assert.deepEqual(h.actions(), [], 'no launchctl action');
  assert.equal(h.direct(), 0);
  assert.equal(h.has('listen'), false, 'nothing started');
  assert.equal(h.bad(), '');
  assert.equal(h.argv().includes(SECRET), false, 'secret never in argv');
});

shellTest('mbp-qwen mac: On starts once via launchd; repeated runs start nothing more; health ok reports on', (h) => {
  h.set('answer', '{"desired":"on"}');
  h.run();
  assert.equal(h.count('enable'), 1);
  assert.equal(h.count('bootstrap'), 1);
  assert.equal(h.count('kickstart'), 1);
  assert.equal(h.direct(), 0);
  assert.ok(h.waitAlive('listen'), 'fake llama-server listening');
  assert.equal(h.last(), 'starting');
  h.run(3);
  assert.equal(h.count('kickstart'), 1, 'no second start while it loads');
  assert.equal(h.count('bootstrap'), 1);
  h.set('healthy'); h.run();
  assert.equal(h.last(), 'on');
  assert.equal(h.state().STARTED, 0, 'start tracking cleared on success');
  assert.equal(h.bad(), '');
});

shellTest('mbp-qwen mac: launchd will not run it (Login Items off) -> bootout, then exactly one direct copy', (h) => {
  h.set('btm_block'); h.set('answer', '{"desired":"on"}');
  h.run();
  assert.equal(h.count('bootout'), 1, 'job removed from launchd before the direct start');
  assert.equal(h.direct(), 1);
  assert.ok(h.waitAlive('listen'));
  h.run(3);
  assert.equal(h.direct(), 1, 'the listener on the port is found: no second copy');
  assert.equal(h.count('kickstart'), 1);
  assert.equal(h.last(), 'starting');
});

shellTest('mbp-qwen mac: bootout fails or port taken by another program -> no direct start, other program untouched', (h) => {
  h.set('btm_block'); h.set('bootout_fail'); h.set('answer', '{"desired":"on"}');
  h.run();
  assert.equal(h.direct(), 0);
  assert.ok(h.log().some((l) => l.includes('bootout failed; not starting a second copy')));
  h.unset('btm_block'); h.unset('bootout_fail'); h.unset('loaded');
  h.setState({ STARTED: 0, FAILS: 0, NEXT: 0 });
  h.foreign();
  assert.ok(h.waitAlive('other'));
  h.run(2);
  assert.equal(h.direct(), 0);
  assert.equal(h.count('kickstart'), 1, 'no new start while another program holds the port');
  assert.equal(h.last(), 'error');
  h.set('loaded'); h.set('answer', '{"desired":"off"}'); h.run();
  assert.equal(h.count('bootout'), 2, 'Off ran');
  assert.ok(h.alive('other'), 'never kills a listener that is not llama-server');
});

shellTest('mbp-qwen mac: Off stops the direct copy and the launchd job, disables it, and stays off', (h) => {
  h.set('btm_block'); h.set('answer', '{"desired":"on"}'); h.run();
  assert.ok(h.waitAlive('listen'));
  h.set('answer', '{"desired":"off"}'); h.run();
  assert.equal(h.alive('listen'), false, 'direct copy found by its port and stopped');
  assert.ok(h.has('disabled'), 'launchctl disable: stays off after a restart');
  assert.equal(h.last(), 'off');
  const n = h.actions().length;
  h.run(2);
  assert.equal(h.actions().length, n, 'nothing more to do');
  // launchd copy
  h.unset('btm_block'); h.set('answer', '{"desired":"on"}'); h.run();
  assert.ok(h.waitAlive('listen'));
  assert.equal(h.has('disabled'), false, 'On enables it again');
  h.set('answer', '{"desired":"off"}'); h.run();
  assert.equal(h.has('loaded'), false, 'booted out');
  assert.ok(h.has('disabled'));
  for (let i = 0; i < 30 && h.alive('listen'); i++) pause(100);
  assert.equal(h.alive('listen'), false);
  assert.equal(h.last(), 'off');
});

shellTest('mbp-qwen mac: crash on start -> error with backoff 30 s, 60 s ... 10 min; reset on success and on Off', (h) => {
  h.set('btm_block'); h.set('crash'); h.set('answer', '{"desired":"on"}');
  h.run();
  assert.equal(h.direct(), 1);
  h.run();
  assert.equal(h.direct(), 1, 'inside the 30 s grace: no new start');
  assert.equal(h.last(), 'starting');
  h.setState({ ...h.state(), STARTED: now() - 60 }); h.run();
  let s = h.state();
  assert.equal(s.FAILS, 1);
  assert.ok(Math.abs(s.NEXT - now() - 30) <= 5, `next try in 30 s (got ${s.NEXT - now()})`);
  assert.equal(h.last(), 'error');
  h.run(2);
  assert.equal(h.direct(), 1, 'no start during the backoff');
  assert.equal(h.last(), 'error');
  h.setState({ ...h.state(), NEXT: 0 }); h.run();
  assert.equal(h.direct(), 2, 'retries after the wait');
  h.setState({ ...h.state(), STARTED: now() - 60 }); h.run();
  s = h.state();
  assert.equal(s.FAILS, 2);
  assert.ok(Math.abs(s.NEXT - now() - 60) <= 5, `then 60 s (got ${s.NEXT - now()})`);
  h.setState({ STARTED: now() - 60, FAILS: 6, NEXT: 0 }); h.run();
  s = h.state();
  assert.equal(s.FAILS, 7);
  assert.ok(Math.abs(s.NEXT - now() - 600) <= 5, `max 10 min (got ${s.NEXT - now()})`);
  // success resets
  h.unset('crash'); h.setState({ ...h.state(), NEXT: 0 }); h.run();
  assert.ok(h.waitAlive('listen'));
  h.set('healthy'); h.run();
  assert.equal(h.last(), 'on');
  assert.deepEqual(h.state(), { STARTED: 0, FAILS: 0, NEXT: 0 });
  // Off resets a backoff
  h.unset('healthy'); h.setState({ STARTED: 0, FAILS: 3, NEXT: now() + 500 });
  h.set('answer', '{"desired":"off"}'); h.run();
  assert.deepEqual(h.state(), { STARTED: 0, FAILS: 0, NEXT: 0 });
  assert.equal(h.last(), 'off');
});

shellTest('mbp-qwen mac: conf readable by others -> does nothing and logs once', (h) => {
  h.set('mode', '644'); h.set('answer', '{"desired":"on"}');
  h.run(3);
  assert.equal(h.argv(), '', 'no curl at all');
  assert.deepEqual(h.actions(), []);
  const lines = h.log();
  assert.equal(lines.length, 1, lines.join(' | '));
  assert.match(lines[0], /mode 600/);
  assert.equal(lines[0].includes(SECRET), false);
});

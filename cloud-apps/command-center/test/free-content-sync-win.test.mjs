// Card t_8cd1c562d1e541a0: on win32 the routed-words read ran through cmd.exe with the SQL unquoted, so wrangler got the
// SQL as many args and every word was "unchecked". No network: spawn is a stand-in that rebuilds the cmd.exe line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readRouted, wranglerSpawn, ROUTED_SQL } from '../scripts/free-content-sync.mjs';

// What the child sees: Node joins cmd + args with spaces under shell: true; then split like the MSVC/Node argv parser.
function childArgv(cmd, args, opts) {
  if (!opts.shell) return [cmd, ...args];
  const line = [cmd, ...args].join(' '), out = [];
  let cur = '', inQ = false, any = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') { if (inQ && line[i + 1] === '"') { cur += '"'; i++; } else inQ = !inQ; any = true; }
    else if (c === ' ' && !inQ) { if (any) out.push(cur); cur = ''; any = false; }
    else { cur += c; any = true; }
  }
  if (any) out.push(cur);
  return out;
}
const fakeSpawn = (seen) => (cmd, args, opts) => {
  const argv = childArgv(cmd, args, opts); seen.push(argv);
  const i = argv.indexOf('--command');
  if (i < 0 || argv[i + 1] !== ROUTED_SQL || argv.length !== i + 2) return { status: 1, stdout: '', stderr: 'Unknown arguments' };
  return { status: 0, stdout: JSON.stringify([{ results: [{ w: 'Claude' }, { w: 'agents' }] }]), stderr: '' };
};

for (const platform of ['win32', 'linux', 'darwin']) {
  test(`free-content-sync readRouted keeps the D1 SQL as one argument (${platform})`, () => {
    const seen = [];
    const routed = readRouted(['x.json', '--remote'], { spawn: fakeSpawn(seen), platform });
    assert.deepEqual([...(routed || [])].sort(), ['agents', 'claude']);
    assert.deepEqual(seen[0].slice(0, 7), ['npx', 'wrangler', 'd1', 'execute', 'command_center', '--remote', '--json']);
  });
}

test('free-content-sync wranglerSpawn quotes only on win32; a temp-file path with backslashes stays one arg', () => {
  const tricky = `SELECT 'a b' AS "x" FROM t WHERE (y = 1)`;
  const [c, a, o] = wranglerSpawn(['--remote', '--command', tricky], 'win32');
  assert.equal(childArgv(c, a, o).at(-1), tricky);
  const [c2, a2, o2] = wranglerSpawn(['--remote', '--file', 'C:\\Users\\x\\AppData\\Local\\Temp\\free-sync-1\\free_words.sql'], 'win32');
  assert.equal(childArgv(c2, a2, o2).at(-1), 'C:\\Users\\x\\AppData\\Local\\Temp\\free-sync-1\\free_words.sql');
  const [, a3, o3] = wranglerSpawn(['--remote', '--command', tricky], 'linux');
  assert.equal(o3.shell, false); assert.equal(a3.at(-1), tricky);
});

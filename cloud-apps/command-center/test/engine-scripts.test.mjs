// The engine scripts in scripts/engine/ are the git copies of the runtime files in D:\AgentTeam\tools (card
// t_51596096fe1444e6). The team runs the runtime copies; this test fails if the two ever differ, byte for byte.
// ENGINE_TOOLS_DIR overrides the runtime folder; where it does not exist (another machine, CI) that test skips.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const REPO = join(ROOT, 'scripts', 'engine');
const TOOLS = process.env.ENGINE_TOOLS_DIR || 'D:\\AgentTeam\\tools';
const FILES = ['engine_apps.py', 'test_engine_apps.py', join('engine_apps_d1', 'wrangler.jsonc')];
const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex');

test('engine scripts: every file is in the repo copy', () => {
  for (const f of FILES) assert.ok(existsSync(join(REPO, f)), `scripts/engine/${f} missing`);
});

test('engine scripts: repo copy is byte-identical to the runtime copy', { skip: !existsSync(TOOLS) && `no runtime folder ${TOOLS}` }, () => {
  const differ = FILES.filter((f) => !existsSync(join(TOOLS, f)) || sha(join(TOOLS, f)) !== sha(join(REPO, f)));
  assert.deepEqual(differ, [], `differ from ${TOOLS}: ${differ.join(', ')} (edit both copies together)`);
});

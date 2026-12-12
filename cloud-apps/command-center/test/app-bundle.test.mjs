// The booking popup script (appClient, shipped with Function.prototype.toString) survives wrangler bundling
// (card 4164a222). Planted: deploy 292a7718 served appClient with esbuild keepNames' __name(...) calls and no __name
// in the browser, so every macframes.io page threw ReferenceError and the popup never opened.
// Bundles test/app-bundle-entry.js with the worker's real wrangler config and runs the emitted script in a context
// with no __name. Skips if wrangler is not installed locally.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const npx = (args, cwd) => spawnSync(['npx --no-install wrangler', ...args].join(' '), { cwd, shell: true, windowsHide: true, encoding: 'utf8', timeout: 60000 });
const hasWrangler = npx(['--version'], root).status === 0;

test('bundled popup script runs in a browser-like context with no __name', { skip: !hasWrangler && 'wrangler not installed' }, async () => {
  const out = mkdtempSync(join(tmpdir(), 'app-bundle-'));
  try {
    const r = npx(['deploy', '--dry-run', '--outdir', JSON.stringify(out), 'test/app-bundle-entry.js'], root);
    assert.equal(r.status, 0, `wrangler dry run failed: ${(r.stderr || r.stdout).slice(-400)}`);
    const { appScript } = await import(pathToFileURL(join(out, 'app-bundle-entry.js')).href);
    const js = appScript({ page: '/go', variant: 'a' });
    assert.ok(/__name\(\w+, "\w+"\)/.test(js), 'bundle adds __name calls (keep_names on), so the shim matters');
    // a modal with no questions: appClient runs past its function declarations (and their __name calls)
    const anyEl = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => '' : k === 'then' ? undefined : anyEl()), set: () => true, apply: () => anyEl() });
    const modal = { querySelector: () => anyEl(), querySelectorAll: () => [], addEventListener() {}, setAttribute() {}, removeAttribute() {}, classList: anyEl(), dataset: {} };
    const document = { getElementById: (id) => (id === 'mfApp' ? modal : null), querySelectorAll: () => [], addEventListener() {}, documentElement: anyEl(), body: anyEl() };
    const window = { addEventListener() {}, location: { hash: '' } };
    const ctx = vm.createContext({ window, document, location: window.location, sessionStorage: { getItem: () => null, setItem() {} }, setTimeout() {}, console });
    assert.doesNotThrow(() => vm.runInContext(js, ctx));
    assert.equal(typeof window.mfApp?.open, 'function', 'popup API exposed: the script ran to the end');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

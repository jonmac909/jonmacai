#!/usr/bin/env node
// Sync the jonmac.ai/free-<word> page content into D1 free_words (card t_a7c0ca69a1a64e77). Upsert only: never deletes a word.
// Input: Samara's free-content.json (an object keyed by word, or an array), items { word, videoId, channel?, title?, topic,
// prompt, checklist[5-8] }. Re-running it picks up new words with no code change.
// A word needs its Skool word link first (/track words: D1 skool_words, a skool_links slug, or the code seed): every email
// links jonmac.ai/<word>?p=emailN. The script reads the registered words from the same D1 and skips any other word with
// 'no Skool word link'; if that read fails, --apply writes nothing. (The page also 404s such a word: freeseq.loadFreeWord.)
//   node scripts/free-content-sync.mjs <file>                    dry run: counts + skip reasons only (default)
//   node scripts/free-content-sync.mjs <file> --apply --remote   writes via `npx wrangler d1 execute command_center --remote --file`
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { SHORT_LINKS } from '../src/skoolroutes.js';

const WORD_RE = /^[a-z][a-z0-9]{1,30}$/;
const VIDEO_RE = /^[A-Za-z0-9_-]{11}$/;
const str = (v, max) => String(v ?? '').trim().slice(0, max);

export const NO_ROUTE = 'no Skool word link (register the word in /track first)';
// -> { items: [...clean], skipped: [{ word, reason }] }. routed: a Set of words with a Skool word link (skool_words +
// skool_links); null = not checked (tests of the content rules only). The code seed (SHORT_LINKS) always counts.
export function parseContent(json, { routed = null } = {}) {
  const raw = Array.isArray(json) ? json : json && typeof json === 'object' ? Object.entries(json).map(([k, v]) => ({ word: k, ...(v || {}) })) : [];
  const items = [], skipped = [], seen = new Set();
  for (const r of raw) {
    const word = str(r?.word, 40).toLowerCase();
    const why = !WORD_RE.test(word) ? 'bad word'
      : seen.has(word) ? 'duplicate word'
      : !VIDEO_RE.test(str(r.videoId, 20)) ? 'bad videoId'
      : !str(r.topic, 80) ? 'no topic'
      : !str(r.prompt, 8000) ? 'no prompt'
      : !Array.isArray(r.checklist) || r.checklist.filter((x) => str(x, 400)).length < 5 || r.checklist.filter((x) => str(x, 400)).length > 8 ? 'checklist not 5-8 steps'
      : routed && !routed.has(word) && !Object.hasOwn(SHORT_LINKS, word) ? NO_ROUTE
      : '';
    if (why) { skipped.push({ word: word || '?', reason: why }); continue; }
    seen.add(word);
    items.push({ word, video_id: str(r.videoId, 20), channel: str(r.channel, 80) || null, title: str(r.title, 200) || null, topic: str(r.topic, 80), prompt: str(r.prompt, 8000), checklist: JSON.stringify(r.checklist.map((x) => str(x, 400)).filter(Boolean)) });
  }
  return { items, skipped };
}

const COLS = ['word', 'video_id', 'channel', 'title', 'topic', 'prompt', 'checklist', 'updated_at'];
// D1 prepared statements (tests run these against the sqlite stand-in).
export function upsertStatements(items, nowMs = Date.now()) {
  const at = new Date(nowMs).toISOString();
  return items.map((it) => ({
    sql: `INSERT INTO free_words (${COLS.join(', ')}) VALUES (${COLS.map(() => '?').join(', ')})
  ON CONFLICT(word) DO UPDATE SET video_id = excluded.video_id, channel = excluded.channel, title = excluded.title, topic = excluded.topic, prompt = excluded.prompt, checklist = excluded.checklist, updated_at = excluded.updated_at`,
    args: [it.word, it.video_id, it.channel, it.title, it.topic, it.prompt, it.checklist, at],
  }));
}
const lit = (v) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
// One SQL file for wrangler d1 execute --file.
export function buildSql(items, nowMs = Date.now()) {
  return upsertStatements(items, nowMs).map((s) => { let i = 0; return s.sql.replace(/\?/g, () => lit(s.args[i++])) + ';'; }).join('\n') + '\n';
}

const where = (argv) => (argv.includes('--remote') ? '--remote' : '--local');
// On win32 npx is npx.cmd, so it runs through cmd.exe (shell: true), and Node joins the args with plain spaces: any arg
// with spaces or quotes (the --command SQL) must be quoted for cmd.exe or it splits into many args. Plain args stay as is.
export const winQuote = (a) => (/^[\w.:=\\/-]+$/.test(a) ? a : `"${String(a).replace(/"/g, '""')}"`);
// -> [cmd, args, options] for spawnSync. platform is injectable for tests.
export function wranglerSpawn(args, platform = process.platform) {
  const win = platform === 'win32';
  const full = ['wrangler', 'd1', 'execute', 'command_center', ...args];
  return ['npx', win ? full.map(winQuote) : full, { stdio: ['ignore', 'pipe', 'pipe'], shell: win, encoding: 'utf8' }];
}
const wrangler = (args, { spawn = spawnSync, platform = process.platform } = {}) => spawn(...wranglerSpawn(args, platform));
// The words with a Skool word link in D1 (read only), or null if the read failed.
export const ROUTED_SQL = 'SELECT word AS w FROM skool_words UNION SELECT slug AS w FROM skool_links';
export function readRouted(argv, deps) {
  const r = wrangler([where(argv), '--json', '--command', ROUTED_SQL], deps);
  if (r.status !== 0) return null;
  try { return new Set(JSON.parse(r.stdout).flatMap((x) => x.results || []).map((x) => String(x.w).toLowerCase())); } catch { return null; }
}

function main(argv) {
  const file = argv.find((a) => !a.startsWith('--'));
  if (!file) { console.error('usage: free-content-sync.mjs <free-content.json> [--apply --remote]'); return 2; }
  const routed = readRouted(argv);
  if (!routed) console.log(`could not read the Skool word links (${where(argv)} D1): every word is unchecked`);
  const { items, skipped } = parseContent(JSON.parse(readFileSync(file, 'utf8')), { routed });
  console.log(`items ok: ${items.length}, skipped: ${skipped.length}`);
  for (const s of skipped) console.log(`  skip ${s.word}: ${s.reason}`);
  if (!argv.includes('--apply')) { console.log('dry run: nothing written (add --apply --remote to write D1)'); return 0; }
  if (!routed) { console.log('refused: no write without the Skool word link check'); return 1; }
  if (!items.length) return 0;
  const dir = mkdtempSync(join(tmpdir(), 'free-sync-'));
  try {
    const sqlFile = join(dir, 'free_words.sql');
    writeFileSync(sqlFile, buildSql(items));
    const r = wrangler([where(argv), '--file', sqlFile]);
    console.log(r.status === 0 ? `upserted ${items.length} words` : `wrangler failed (exit ${r.status}): ${String(r.stderr || '').split('\n').filter(Boolean).slice(-2).join(' | ')}`);
    return r.status === 0 ? 0 : 1;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exitCode = main(process.argv.slice(2));

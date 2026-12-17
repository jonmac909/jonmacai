#!/usr/bin/env node
// Sync the jonmac.ai/free-<word> page content into D1 free_words (card t_a7c0ca69a1a64e77). Upsert only: never deletes a word.
// Input: Samara's free-content.json (an object keyed by word, or an array), items { word, videoId, channel?, title?, topic,
// prompt, checklist[5-8] }. Re-running it picks up new words with no code change.
//   node scripts/free-content-sync.mjs <file>                    dry run: counts + skip reasons only (default)
//   node scripts/free-content-sync.mjs <file> --apply --remote   writes via `npx wrangler d1 execute command_center --remote --file`
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const WORD_RE = /^[a-z][a-z0-9]{1,30}$/;
const VIDEO_RE = /^[A-Za-z0-9_-]{11}$/;
const str = (v, max) => String(v ?? '').trim().slice(0, max);

// -> { items: [...clean], skipped: [{ word, reason }] }
export function parseContent(json) {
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

function main(argv) {
  const file = argv.find((a) => !a.startsWith('--'));
  if (!file) { console.error('usage: free-content-sync.mjs <free-content.json> [--apply --remote]'); return 2; }
  const { items, skipped } = parseContent(JSON.parse(readFileSync(file, 'utf8')));
  console.log(`items ok: ${items.length}, skipped: ${skipped.length}`);
  for (const s of skipped) console.log(`  skip ${s.word}: ${s.reason}`);
  if (!argv.includes('--apply')) { console.log('dry run: nothing written (add --apply --remote to write D1)'); return 0; }
  if (!items.length) return 0;
  const dir = mkdtempSync(join(tmpdir(), 'free-sync-'));
  try {
    const sqlFile = join(dir, 'free_words.sql');
    writeFileSync(sqlFile, buildSql(items));
    const args = ['wrangler', 'd1', 'execute', 'command_center', argv.includes('--remote') ? '--remote' : '--local', '--file', sqlFile];
    const r = spawnSync('npx', args, { stdio: ['ignore', 'pipe', 'pipe'], shell: process.platform === 'win32', encoding: 'utf8' });
    console.log(r.status === 0 ? `upserted ${items.length} words` : `wrangler failed (exit ${r.status}): ${String(r.stderr || '').split('\n').filter(Boolean).slice(-2).join(' | ')}`);
    return r.status === 0 ? 0 : 1;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) process.exitCode = main(process.argv.slice(2));

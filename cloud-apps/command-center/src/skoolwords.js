// One-word video links from data (2026-11-24): bots register a word for a new video with
//   POST /track/api/words  Authorization: Bearer <LINK_REGISTER_TOKEN>  {"word":"neon","title":"Gemini 4 Neon","youtube_url":"..."}
// and get its six links (jonmac.ai/<word>, <word>x, <word>li, <word>fb, <word>ig, <word>tt). GET lists every word.
// The word is stored in D1 skool_words and gets a "jonmac.ai/<word>*" route (re-made after a deploy by syncSlugRoutes).
// Secret LINK_REGISTER_TOKEN (D:\AgentTeam\secrets\link-register.token on GPU1); unset = the endpoint refuses (503).
import { timingSafeEqualString } from './auth.js';
import { YT_RE } from './skool.js';
import { ensureTracked, PLACEHOLDER } from './shortlinks.js';
import { GROUP_CODE } from './skoolsource.js';
import { syncScannerFlags } from './trackfilter.js';
import {
  WORD_RE, SHORT_LINKS, suffixesOf, SOCIAL_SLUGS, SHORT_PLATFORMS, IG_ACCOUNT_SUFFIXES, OTHER_ROUTES, HOST, SCRIPT,
  loadWords, videoLinks, listRoutes, variantsOf, slugRefusal, ensureSlugRoute, wordPattern,
} from './skoolroutes.js';

const ALL_SUFFIXES = [...Object.keys(SHORT_PLATFORMS), ...Object.keys(IG_ACCOUNT_SUFFIXES)];
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' } });
const no = (error, status) => json({ ok: false, error }, status);
// Ties every link of a word to a Track piece (idempotent), or throws.
async function trackWord(db, word, title, yt, nowMs) {
  for (const [suffix, [platform]] of Object.entries(suffixesOf(word))) {
    await ensureTracked(db, { slug: word + suffix, code: GROUP_CODE[platform], title, youtube_url: suffix ? null : yt || null }, nowMs);
  }
}
const CREATE = 'CREATE TABLE IF NOT EXISTS skool_words (word TEXT PRIMARY KEY, title TEXT NOT NULL, youtube_url TEXT, created_at TEXT NOT NULL)';

// Another worker's route whose path starts with /<word> would be swallowed by the word's wildcard.
function routeUnder(routes, word) {
  for (const r of [...OTHER_ROUTES, ...(routes || [])]) {
    if (!r?.pattern || r.script === SCRIPT || r.pattern === `${HOST}/*`) continue;
    if (r.pattern.startsWith(`${HOST}/${word}`)) return r.pattern;
  }
  return null;
}

// Why the word can't be registered, or null. words = the merged list (seed + D1).
export async function wordRefusal(env, word, words, routes) {
  if (!WORD_RE.test(word)) return 'Word: 2 to 31 lower-case letters or numbers, starting with a letter, no dashes';
  const social = SOCIAL_SLUGS.find((s) => word.startsWith(s));
  if (social) return `"${word}" starts with "${social}", which is already a social link`;
  for (const w of Object.keys(words)) {
    if (w === word) return `"${word}" is already a word`;
    // A longer word may start with another (motionrepos next to motion): links resolve by exact word + suffix, so only
    // refuse when one of its links could equal one of the other word's links (astrax = astra + x), any account suffix included.
    if ((word.startsWith(w) || w.startsWith(word)) && ALL_SUFFIXES.some((a) => ALL_SUFFIXES.some((b) => word + a === w + b))) return `"${word}" overlaps the word "${w}"`;
  }
  const under = routeUnder(routes, word);
  if (under) return `"${word}" would cover another app on jonmac.ai (${under})`;
  const accountOnly = variantsOf({}); // only the ACCOUNT_ONLY_WORDS links (watchigai), which no skool_words row holds
  for (const suffix of Object.keys(suffixesOf(word))) {
    const slug = word + suffix;
    if (Object.hasOwn(accountOnly, slug)) return `jonmac.ai/${slug} is already a built-in short link`;
    if (env.DB && await env.DB.prepare('SELECT 1 FROM skool_links WHERE slug = ?').bind(slug).first()) return `jonmac.ai/${slug} is already a /track link`;
    const why = await slugRefusal(env, slug, routes);
    if (why) return why;
  }
  return null;
}

// Tie a word to its uploaded video (t_9b49ff6678c14243). Words are often registered before the upload, so jonmac.ai/<word>
// is first tied to a "link:<word>" placeholder piece. Once the YouTube URL is known: skool_words.youtube_url is set (only
// while empty) and the word's tr_slug_pieces row moves from the placeholder to the video's tr_pieces row. Idempotent: a
// second call changes nothing. The placeholder piece is kept, and where the word redirects never changes (Skool, not YouTube).
// Video not collected yet: { status: 'pending' }, and the next collector tick (repointWords) moves it.
const ytVideoId = (u) => YT_RE.exec(String(u || '').trim())?.[4] || '';
export async function attachVideo(db, word, url, nowMs = Date.now()) {
  const vid = ytVideoId(url);
  if (!vid) return { ok: false, status: 400, error: 'YouTube URL must be a youtube.com or youtu.be video link' };
  let row = null;
  try { row = await db.prepare('SELECT word, youtube_url FROM skool_words WHERE word = ?').bind(word).first(); } catch { /* no table yet */ }
  if (!row) return { ok: false, status: 404, error: `"${word}" is not a registered word` };
  const had = ytVideoId(row.youtube_url);
  if (had && had !== vid) return { ok: false, status: 409, error: `"${word}" is already linked to video ${had}` };
  if (row.youtube_url && !had) return { ok: false, status: 409, error: `"${word}" has a link that is not a YouTube video; not changed` };
  // Refuse before writing anything when the word already counts on another real video (e.g. a migration-seeded tie).
  const cur = await db.prepare('SELECT p.external_id FROM tr_slug_pieces s LEFT JOIN tr_pieces p ON p.id = s.piece_id WHERE s.slug = ?').bind(word).first();
  if (cur?.external_id && !String(cur.external_id).startsWith(PLACEHOLDER) && cur.external_id !== vid) return { ok: false, status: 409, error: `jonmac.ai/${word} already counts on another video (${cur.external_id}); not moved` };
  let changed = false;
  if (!had) {
    changed = !!(await db.prepare("UPDATE skool_words SET youtube_url = ? WHERE word = ? AND (youtube_url IS NULL OR youtube_url = '')").bind(String(url).trim(), word).run()).meta?.changes;
    if (!changed) { // a parallel call won: go on only if it saved this same video
      const won = ytVideoId((await db.prepare('SELECT youtube_url FROM skool_words WHERE word = ?').bind(word).first())?.youtube_url);
      if (won !== vid) return { ok: false, status: 409, error: `"${word}" is already linked to video ${won || 'another link'}` };
    }
  }
  const tied = await repoint(db, word, vid, nowMs);
  if (tied.error) return { ok: false, status: 409, error: tied.error, youtube_url: String(url).trim() };
  return { ok: true, word, youtube_url: had ? row.youtube_url : String(url).trim(), ...tied, changed: changed || tied.moved };
}
// Move jonmac.ai/<word> from its placeholder (or no piece) to the video's piece. Never moves it off another real piece.
async function repoint(db, word, vid, nowMs) {
  const piece = await db.prepare("SELECT id, title FROM tr_pieces WHERE platform = 'yt' AND external_id = ?").bind(vid).first();
  if (!piece) return { status: 'pending', video_id: vid, moved: false, note: 'Video not in Track yet; the next collector run ties it' };
  const cur = await db.prepare('SELECT s.piece_id, p.external_id FROM tr_slug_pieces s LEFT JOIN tr_pieces p ON p.id = s.piece_id WHERE s.slug = ?').bind(word).first();
  const done = (moved) => ({ status: 'attached', video_id: vid, piece_id: piece.id, video_title: piece.title, moved });
  if (cur?.piece_id === piece.id) return done(false);
  if (!cur) {
    await db.prepare('INSERT OR IGNORE INTO tr_slug_pieces (slug, piece_id, created_at) VALUES (?, ?, ?)').bind(word, piece.id, new Date(nowMs).toISOString()).run();
  } else if (cur.external_id == null || String(cur.external_id).startsWith(PLACEHOLDER)) {
    await db.prepare('UPDATE tr_slug_pieces SET piece_id = ? WHERE slug = ? AND piece_id = ?').bind(piece.id, word, cur.piece_id).run();
  } else {
    return { error: `jonmac.ai/${word} already counts on another video (${cur.external_id}); not moved` };
  }
  const now = await db.prepare('SELECT piece_id FROM tr_slug_pieces WHERE slug = ?').bind(word).first();
  // The word now follows this piece's posted_at: its stored scanner flags too (t_9eb850bfd6ec4fbe).
  if (now?.piece_id === piece.id) await syncScannerFlags(db, { pieceIds: [piece.id], max: 0 }).catch((err) => console.error('scanner sync', err?.message || err));
  return now?.piece_id === piece.id ? done(true) : { error: `jonmac.ai/${word} changed while it was being tied; try again` };
}
// Collector tick: every word with a video URL still on a placeholder (or no piece) moves once the video is collected.
export async function repointWords(db, nowMs = Date.now()) {
  const rows = (await db.prepare(`SELECT w.word, w.youtube_url FROM skool_words w LEFT JOIN tr_slug_pieces s ON s.slug = w.word
    LEFT JOIN tr_pieces p ON p.id = s.piece_id WHERE w.youtube_url IS NOT NULL AND w.youtube_url != '' AND (s.slug IS NULL OR p.id IS NULL OR p.external_id LIKE '${PLACEHOLDER}%')`).all()).results || [];
  const out = { attached: [], pending: [], refused: [] };
  for (const r of rows) {
    const vid = ytVideoId(r.youtube_url);
    if (!vid) continue;
    const t = await repoint(db, r.word, vid, nowMs);
    (t.error ? out.refused : t.status === 'pending' ? out.pending : out.attached).push(r.word);
  }
  return out;
}

// Words are registered before the upload with no URL, and nothing sent the URL afterwards, so /qwen, /gpt and /dots
// counted on their placeholders, not their videos (t_f0f941d1f5f348f7). The hourly feed run reads each video's
// description: a registered word with no URL yet, named as jonmac.ai/<word> by exactly one feed video, is tied to that
// video through attachVideo (same guards: never moved off another real video). Left alone (ambiguous): a word named by
// 2+ feed videos, and every word of a video whose description names 2+ open words (a cross-promo "next week: jonmac.ai/x"
// must not take another video's word). Shorts are skipped: a Short promoting the long video carries the same word.
export const descriptionWords = (text) => [...new Set([...String(text || '').matchAll(/(?<![\w.-])jonmac\.ai\/([a-z0-9-]{2,40})(?![a-z0-9-])/gi)].map((m) => m[1].toLowerCase()))];
export async function tieWordsFromFeed(db, videos, nowMs = Date.now(), { max = 5, canRun = () => true } = {}) {
  const named = (videos || []).filter((v) => v?.id && !v.short).map((v) => ({ id: v.id, words: descriptionWords(v.description) }));
  const out = { attached: [], pending: [], refused: [], ambiguous: [] };
  const names = [...new Set(named.flatMap((v) => v.words))].slice(0, 90);
  if (!names.length) return out;
  const open = new Set(((await db.prepare(`SELECT word FROM skool_words WHERE (youtube_url IS NULL OR youtube_url = '') AND word IN (${names.map(() => '?').join(', ')})`)
    .bind(...names).all()).results || []).map((r) => r.word));
  const owners = new Map(), crowded = new Set();
  for (const v of named) {
    const mine = v.words.filter((w) => open.has(w));
    if (mine.length > 1) mine.forEach((w) => crowded.add(w));
    for (const w of mine) owners.set(w, new Set([...(owners.get(w) || []), v.id]));
  }
  for (const word of [...owners.keys()].sort()) {
    const vids = [...owners.get(word)];
    if (vids.length !== 1 || crowded.has(word)) { out.ambiguous.push(word); continue; }
    if (out.attached.length + out.pending.length >= max || !canRun()) break; // the rest waits for the next hour
    const r = await attachVideo(db, word, `https://www.youtube.com/watch?v=${vids[0]}`, nowMs);
    (!r.ok ? out.refused : r.status === 'pending' ? out.pending : out.attached).push(word);
  }
  return out;
}

function authFail(request, env) {
  if (!env.LINK_REGISTER_TOKEN) return no('Link registration is switched off (LINK_REGISTER_TOKEN not set)', 503);
  const m = /^Bearer\s+(\S+)$/i.exec(request.headers.get('Authorization') || '');
  if (!m || !timingSafeEqualString(m[1], env.LINK_REGISTER_TOKEN)) return no('Bad or missing token', 401);
  return null;
}

export async function wordsApi(request, env, nowMs = Date.now()) {
  const fail = authFail(request, env);
  if (fail) return fail;
  if (!env.DB) return no('Database missing', 503);
  const one = /^\/track\/api\/words\/([^/]+)$/.exec(new URL(request.url).pathname);
  if (one) { // PATCH /track/api/words/<word> {"youtube_url"}: tie the word to its uploaded video
    if (request.method !== 'PATCH') return no('Method not allowed', 405);
    const b = await request.json().catch(() => null);
    const word = one[1].trim().toLowerCase();
    if (!WORD_RE.test(word)) return no('Word: 2 to 31 lower-case letters or numbers, starting with a letter, no dashes', 400);
    const r = await attachVideo(env.DB, word, b?.youtube_url, nowMs);
    return r.ok ? json(r) : no(r.error, r.status);
  }
  if (request.method === 'GET') {
    const words = await loadWords(env.DB);
    let made = {};
    try { made = Object.fromEntries(((await env.DB.prepare('SELECT word, created_at FROM skool_words').all()).results || []).map((r) => [r.word, r.created_at])); } catch { /* no table yet */ }
    const list = Object.entries(words).map(([word, w]) => ({ word, title: w.title, youtube_url: w.youtube_url || null, builtin: Object.hasOwn(SHORT_LINKS, word), created_at: made[word] || null, links: videoLinks(word, words) }));
    return json({ ok: true, words: list });
  }
  if (request.method !== 'POST') return no('Method not allowed', 405);
  const b = await request.json().catch(() => null);
  if (!b || typeof b !== 'object') return no('Body must be JSON: {"word","title","youtube_url"}', 400);
  const word = String(b.word ?? '').trim().toLowerCase();
  const title = String(b.title ?? '').trim().slice(0, 200);
  const yt = String(b.youtube_url ?? '').trim();
  if (!WORD_RE.test(word)) return no('Word: 2 to 31 lower-case letters or numbers, starting with a letter, no dashes', 400);
  if (!title) return no('Title is required', 400);
  if (yt && !YT_RE.test(yt)) return no('YouTube URL must be a youtube.com or youtu.be video link', 400);
  const words = await loadWords(env.DB);
  if (Object.hasOwn(words, word)) {
    if (words[word].title !== title) return no(`"${word}" is already the word for "${words[word].title}"`, 409);
    // Same word again: tie any link added since it was registered (e.g. <word>igreels) to its Track piece.
    try { await trackWord(env.DB, word, title, words[word].youtube_url, nowMs); } catch (err) { return no(`jonmac.ai/${word} links could not all be tied to a Track piece (${err.message})`, err.status || 500); }
    // A video URL for a word made before the upload: tie the word to that video (idempotent).
    let video = yt ? await attachVideo(env.DB, word, yt, nowMs) : null;
    if (video && !video.ok && video.status !== 404) return no(video.error, video.status);
    if (video && !video.ok) video = null; // a built-in word (code seed, no skool_words row): nothing to tie
    return json({ ok: true, word, created: false, links: videoLinks(word, words), ...(video ? { video } : {}) });
  }
  const routes = await listRoutes(env);
  const why = await wordRefusal(env, word, words, routes);
  if (why) return no(why, 409);
  // Every short link is a tracked link (t_ed1892c74ff14862): all six are tied to a Track piece first, or the word is refused.
  try {
    await trackWord(env.DB, word, title, yt, nowMs);
  } catch (err) {
    console.error('word not tracked', word, err.message);
    return no(`Not made: jonmac.ai/${word} could not be tied to a Track piece (${err.message})`, err.status || 500);
  }
  await env.DB.prepare(CREATE).run();
  const r = await env.DB.prepare('INSERT OR IGNORE INTO skool_words (word, title, youtube_url, created_at) VALUES (?, ?, ?, ?)')
    .bind(word, title, yt || null, new Date(nowMs).toISOString()).run();
  if (!r.meta?.changes) { // a parallel register won the race
    const row = await env.DB.prepare('SELECT title FROM skool_words WHERE word = ?').bind(word).first();
    if (row?.title !== title) return no(`"${word}" is already the word for "${row?.title}"`, 409);
    return json({ ok: true, word, created: false, links: videoLinks(word, { [word]: row }) });
  }
  const { route, warning } = await ensureSlugRoute(env, word, routes, wordPattern(word));
  return json({ ok: true, word, created: true, links: videoLinks(word, { [word]: { title } }), route, ...(warning ? { warning } : {}) }, 201);
}

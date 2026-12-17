// Skool root links get their own Cloudflare route (Jon 2026-11-21): jonmac.ai/<slug> -> this worker, made when the link is
// added on /track. The apex site (worker "elevateapp", route jonmac.ai/*) owns every other path, so a slug is refused when it
// is one of our own paths, matches another worker's route, or is a real page on the apex site.
// Secret CF_ROUTES_TOKEN = a Cloudflare API token with Zone > Workers Routes > Edit on jonmac.ai; var CF_ZONE_ID.
// Routes are only written when var ROUTES_LIVE is "1" (production only); previews and tests run dry.
// `wrangler deploy` replaces the worker's route list with wrangler.jsonc's, which drops API-made routes: the 10-minute cron
// and the first request a new version serves put any missing slug route back (syncSlugRoutes / syncOnNewVersion).

export const HOST = 'jonmac.ai';
export const SCRIPT = 'jonmac-command-center';
const API = 'https://api.cloudflare.com/client/v4';
export const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,38}[a-z0-9]$/;
// This worker's own paths (wrangler.jsonc routes and src/worker.js) plus names that must never become a short link.
// Social bio links (src/skool.js SOCIAL), built in: wildcard routes in wrangler.jsonc, no slug route.
export const SOCIAL_SLUGS = ['ig', 'tt', 'x', 'fb', 'li', 'youtube', 'ig2', 'igai', 'igdaily', 'igmore', 'igdoes', 'igreels']; // ig* = one per Instagram account (src/skool.js SOCIAL_CAMPAIGN)
// One-word video links (Jon 2026-11-24: "remove /s and make the tracking links as short as possible with one word").
// Built in like the social links: jonmac.ai/<word> shows the email lander, clicks and leads are stored under the word,
// Skool gets utm_source=youtube&utm_medium=video&utm_campaign=<word> (same tags as a /track video link). No skool_links row
// needed. This list is only the seed: new words are registered as data (POST /track/api/words, src/skoolwords.js, D1 skool_words).
// title = the video, for /track and the emails.
export const SHORT_LINKS = {
  neon: { title: 'Gemini 4 Neon' }, // the live video, was jonmac.ai/s/gemini-4-neon
  google: { title: 'i-spent-10-hours-blind-testing-gemini-4-neon-vs' }, // same as its D1 skool_words row, so jonmac.ai/google* works if that read fails
};
// Each platform gets its own link (Jon 2026-11-24: "each platform needs its own tracking link never use the same link"):
// <word> = YouTube, <word>x = X, <word>li, <word>fb, <word>ig, <word>tt. Skool gets utm_source=<platform>, utm_campaign=<word>.
export const SHORT_PLATFORMS = { '': ['youtube', 'YouTube'], x: ['x', 'X'], li: ['linkedin', 'LinkedIn'], fb: ['facebook', 'Facebook'], ig: ['instagram', 'Instagram'], tt: ['tiktok', 'TikTok'] };
// Plus a word's Instagram link for one account's comment DM (t_79df0d2d752b40cc), e.g. jonmac.ai/vaultigdaily = @jonmacdaily:
// same Skool tags as <word>ig, its own Track row (POST /track/api/words ties it, also for a word already registered).
export const IG_ACCOUNT_SUFFIXES = { igreels: 'Instagram @jonmacreels', igdaily: 'Instagram @jonmacdaily', igai: 'Instagram @jonmac.ai' };
export const WORD_IG_ACCOUNTS = { designrepos: ['igreels'], vault: ['igdaily'], videorepos: ['igai'], uncensored: ['igdaily'], animrepos: ['igreels'], secondbrain: ['igdaily'], textcad: ['igdaily'], motionrepos: ['igai'], faceless: ['igai'], animate: ['igreels'], editor: ['igreels'], collage: ['igreels'], style: ['igreels'], blender: ['igreels'], trace: ['igai'], watch: ['igai'], upgrade: ['igdaily'], capcut: ['igreels'], explainer: ['igreels'], falcon: ['igai'], colab: ['igdaily'], capture: ['igreels'], headshot: ['igai'], layers: ['igdaily'], reels: ['igreels'], mcpclone: ['igai'], offline: ['igdaily'], gamedev: ['igreels'], distill: ['igai'], human: ['igdaily'], pixel: ['igreels'], scene: ['igai'], graph: ['igdaily'], tabs: ['igreels'], cartoon: ['igai'], report: ['igdaily'] };
export const suffixesOf = (word) => ({ ...SHORT_PLATFORMS, ...Object.fromEntries((WORD_IG_ACCOUNTS[word] || []).map((s) => [s, ['instagram', IG_ACCOUNT_SUFFIXES[s]]])) });
// Account-link-only words (t_db73daa86711447a): the bare word is another app's page (jonmac.ai/watch = Viral View), so the word
// is never registered (no jonmac.ai/<word>* route, no <word>/x/li/fb/ig/tt links). Only its WORD_IG_ACCOUNTS links exist, each
// with its own exact route in wrangler.jsonc (jonmac.ai/watchigai). { word: { title } }, title = the video.
export const ACCOUNT_ONLY_WORDS = { watch: { title: 'Give Claude eyes' } };
// slug -> { word, platform, title (for /track), video (the video's own title, for the emails) }
// accountOnly: also the ACCOUNT_ONLY_WORDS links (watchigai), tied to Track by migration 0063. SHORT_VARIANTS stays the seed only.
const variant = (word, s, suffix, [platform, name]) => [word + suffix, { word, platform, title: `${s.title} - ${name}`, video: s.title }];
export const variantsOf = (words, accountOnly = true) => Object.fromEntries([
  ...(accountOnly ? Object.entries(ACCOUNT_ONLY_WORDS) : []).filter(([word]) => !Object.hasOwn(words, word)).flatMap(([word, s]) =>
    (WORD_IG_ACCOUNTS[word] || []).map((suffix) => variant(word, s, suffix, ['instagram', IG_ACCOUNT_SUFFIXES[suffix]]))),
  ...Object.entries(words).flatMap(([word, s]) => Object.entries(suffixesOf(word)).map(([suffix, p]) => variant(word, s, suffix, p))),
]);
export const SHORT_VARIANTS = variantsOf(SHORT_LINKS, false);
// A video's six links: { youtube: 'https://jonmac.ai/neon', x: 'https://jonmac.ai/neonx', ... }. words = the merged list (loadWords).
export const videoLinks = (word, words = SHORT_LINKS) => Object.hasOwn(words, word)
  ? Object.fromEntries(Object.entries(SHORT_PLATFORMS).map(([suffix, [platform]]) => [platform, `https://${HOST}/${word}${suffix}`])) : null;
// Words registered through POST /track/api/words (src/skoolwords.js) live in D1 table skool_words; the code seed above is
// merged in and wins, so neon works with an empty or missing table. { word: { title, youtube_url } }.
export const WORD_RE = /^[a-z][a-z0-9]{1,30}$/;
// failed = the read threw (table missing, or D1 down for a moment): the root-link router then forwards an unknown slug to
// Skool instead of a 404, so a registered word like /gemini never 404s on a failed read.
async function readWords(db) {
  const out = {};
  let failed = false;
  if (db) {
    try {
      const { results } = await db.prepare('SELECT word, title, youtube_url FROM skool_words').all();
      for (const r of results || []) if (WORD_RE.test(r.word)) out[r.word] = { title: r.title, youtube_url: r.youtube_url || null };
    } catch { failed = true; /* table not made yet, or D1 down: the seed only */ }
  }
  return { words: { ...out, ...SHORT_LINKS }, failed };
}
export async function loadWords(db) { return (await readWords(db)).words; }
// Per request: the words and their variants, read from D1 once.
const perRequest = new WeakMap();
export async function shortWords(request, env) {
  if (!env?.DB) return { words: SHORT_LINKS, variants: variantsOf(SHORT_LINKS) };
  if (request && perRequest.has(request)) return perRequest.get(request);
  const p = readWords(env.DB).then(({ words, failed }) => ({ words, variants: variantsOf(words), failed }));
  if (request) perRequest.set(request, p);
  return p;
}
export const wordPattern = (word) => `${HOST}/${word}*`; // a word's wildcard route, like jonmac.ai/neon*
// A Callix vanity path's route, jonmac.ai/<path>* (so /<path>?fbclid=.. and /<path>/ reach us); worker.js passes any
// longer path under it to the main site unchanged.
export const vanityPattern = (path) => `${HOST}/${path}*`;
export const SHORT_SLUGS = Object.keys(SHORT_VARIANTS);
export const BUILT_IN_SLUGS = [...SOCIAL_SLUGS, ...SHORT_SLUGS]; // wildcard routes in wrangler.jsonc, never a slug route
// Slugs whose wrangler route was widened to <slug>*: worker.js passes any other path under them to the main site.
export const WIDE_SLUG_ROUTES = ['ai-agents-hacking', 'astra-seedance', 'astra-ugc-ads', 'astra62-test', 'fable52-motion', 'jonmacbiz', 'macframes', 'mythos52', 'watchigai'];
// Literal paths worker.js prefix-matches and passes to the main site (APEX) before any root link: jonmac.ai/joinus is
// the apex site's, never a link of ours. worker.js adds SOCIAL_SLUGS, WIDE_SLUG_ROUTES, SIGNUP_PATHS and the words.
export const APEX_PREFIXES = ['skool', 'reviewer-vault', 'join', 'vca', 'mf', 'hq', 'agenthq', 'chat', 'dfy', 'call', 'checkout', 'threads', 'resources', 'r/', 'apply'];
export const RESERVED = new Set(['l', 't', 'traffic', 'dashboard', 'dashboard-2', 'dash', 'jacq', 'scripts', 'v', 's', 'track', 'go', 'monitor', 'twilio', 'api', 'www', 'skool', 'reviewer-vault', 'join', 'vca', 'mf', 'hq', 'agenthq', 'chat', 'dfy', 'call', 'checkout', 'threads', 'resources', 'r', 'apply', 'demo', ...BUILT_IN_SLUGS]);
// Other workers' routes on the zone (GET /zones/{zone}/workers/routes, 2026-11-21). Used when the live list can't be read,
// and always alongside it, so a slug is never let through just because the API was down.
export const OTHER_ROUTES = [
  'jonmac.ai/search', 'jonmac.ai/search/*', 'jonmac.ai/yt*', 'jonmac.ai/team*', 'jonmac.ai/batch', 'jonmac.ai/batch/*',
  'jonmac.ai/yt2', 'jonmac.ai/yt2/*', 'jonmac.ai/api/review/*', 'jonmac.ai/review*', 'jonmac.ai/tasks*', 'jonmac.ai/farm',
  'jonmac.ai/farm/*', 'jonmac.ai/watch', 'jonmac.ai/watch/*', 'jonmac.ai/frame', 'jonmac.ai/frame/*', 'jonmac.ai/sign',
  'jonmac.ai/sign/', 'jonmac.ai/sign/*', 'jonmac.ai/generator', 'jonmac.ai/generator/*', 'jonmac.ai/agency*', 'jonmac.ai/clone*',
].map((pattern) => ({ pattern, script: 'other' }));
const SYNC_KEY = 'routes_synced_version';

const live = (env) => env?.ROUTES_LIVE === '1';
const patternOf = (slug) => `${HOST}/${slug}`;
const globRe = (p) => new RegExp(`^${p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`);

async function cf(env, path, init = {}) {
  const r = await fetch(`${API}/zones/${env.CF_ZONE_ID}/workers/routes${path}`, {
    ...init, headers: { Authorization: `Bearer ${env.CF_ROUTES_TOKEN}`, 'Content-Type': 'application/json' },
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.success === false) throw new Error(`Cloudflare routes API ${r.status}: ${(j.errors || []).map((e) => e.message).join('; ') || 'no detail'}`);
  return j.result;
}

// The zone's route list, or null off production, without a token, or when the API fails.
export async function listRoutes(env) {
  if (!live(env) || !env.CF_ROUTES_TOKEN || !env.CF_ZONE_ID) return null;
  try { return await cf(env, ''); } catch (err) { console.error('list routes', err.message); return null; }
}

// The other worker whose route would catch jonmac.ai/<slug>, or null. The apex catch-all (jonmac.ai/*) is checked through APEX instead.
export function routeClash(routes, slug) {
  const url = patternOf(slug);
  for (const r of routes || []) {
    if (!r?.pattern || r.script === SCRIPT || r.pattern === `${HOST}/*`) continue;
    if (globRe(r.pattern).test(url)) return r.pattern;
  }
  return null;
}

// Why the slug can't be a root link, or null. routes = the live zone list (null: the checked-in list only).
export async function slugRefusal(env, slug, routes) {
  if (!SLUG_RE.test(slug)) return 'Slug: 2 to 40 lower-case letters, numbers or dashes';
  if (BUILT_IN_SLUGS.includes(slug)) return `jonmac.ai/${slug} is already a built-in short link`;
  if (RESERVED.has(slug)) return `"${slug}" is a dashboard path`;
  return routeRefusal(env, slug, routes);
}
// Why jonmac.ai/<path> can't get its own route to this worker (a slug, or a Callix vanity path), or null: another
// worker's route catches it, or it is a real page on the apex site.
export async function routeRefusal(env, path, routes) {
  const clash = routeClash(OTHER_ROUTES, path) || routeClash(routes, path);
  if (clash) return `"${path}" is taken by another app on jonmac.ai (${clash})`;
  if (!env?.APEX) return live(env) ? 'Could not check the jonmac.ai site (APEX binding missing)' : null;
  try {
    const r = await env.APEX.fetch(new Request(`https://${patternOf(path)}`, { redirect: 'manual', signal: AbortSignal.timeout(5000) }));
    if (r.status !== 404) return `jonmac.ai/${path} is already a page on the site`;
  } catch (err) {
    return 'Could not check the jonmac.ai site, try again';
  }
  return null;
}

// Makes the route jonmac.ai/<slug> -> this worker if it isn't there. Never throws: {route, warning?}.
export async function ensureSlugRoute(env, slug, routes, pattern = patternOf(slug)) {
  if (!live(env)) return { route: 'dry-run', pattern, warning: 'route not created: dry run (not production)' };
  if (!env.CF_ROUTES_TOKEN || !env.CF_ZONE_ID) return { route: 'none', pattern, warning: 'route not created: token missing' };
  try {
    const list = routes || await cf(env, '');
    if (list.some((r) => r.pattern === pattern && r.script === SCRIPT)) return { route: 'exists', pattern };
    await cf(env, '', { method: 'POST', body: JSON.stringify({ pattern, script: SCRIPT }) });
    return { route: 'created', pattern };
  } catch (err) {
    console.error('route create', slug, err.message);
    return { route: 'none', pattern, warning: `route not created: ${err.message}` };
  }
}

// Removes this worker's route for the slug (no delete API for links yet). {route: 'removed' | 'absent' | 'dry-run'}.
export async function removeSlugRoute(env, slug, pattern = patternOf(slug)) {
  if (!live(env) || !env.CF_ROUTES_TOKEN || !env.CF_ZONE_ID) return { route: 'dry-run', pattern };
  const hit = (await cf(env, '')).find((r) => r.pattern === pattern && r.script === SCRIPT);
  if (!hit) return { route: 'absent', pattern };
  await cf(env, `/${encodeURIComponent(hit.id)}`, { method: 'DELETE' });
  return { route: 'removed', pattern };
}

// Re-creates every missing slug route (a deploy drops them). Slugs that now clash are skipped, never routed.
export async function syncSlugRoutes(env) {
  if (!live(env) || !env.CF_ROUTES_TOKEN || !env.CF_ZONE_ID || !env.DB) return { created: [], skipped: [] };
  const routes = await cf(env, '');
  const have = new Set(routes.filter((r) => r.script === SCRIPT).map((r) => r.pattern));
  const { results } = await env.DB.prepare('SELECT slug FROM skool_links').all();
  const created = [], skipped = [];
  for (const { slug } of results || []) {
    if (have.has(patternOf(slug)) || BUILT_IN_SLUGS.includes(slug)) continue; // old ig/tt rows: the wildcard route covers them
    const why = await slugRefusal(env, slug, routes);
    if (why) { skipped.push(slug); console.error('route sync skipped', slug, why); continue; }
    // One failed create (e.g. a duplicate from a parallel sync) must not stop the rest.
    try { await cf(env, '', { method: 'POST', body: JSON.stringify({ pattern: patternOf(slug), script: SCRIPT }) }); }
    catch (err) { skipped.push(slug); console.error('route sync create failed', slug, err.message); continue; }
    created.push(slug);
  }
  // Registered one-word links: their wildcard route (jonmac.ai/<word>*). Seed words are in wrangler.jsonc.
  let words = [];
  try { words = (await env.DB.prepare('SELECT word FROM skool_words').all()).results || []; } catch { /* no table yet */ }
  for (const { word } of words) {
    const pattern = wordPattern(word);
    if (!WORD_RE.test(word) || Object.hasOwn(SHORT_LINKS, word) || have.has(pattern)) continue;
    const clash = routeClash(OTHER_ROUTES, word) || routeClash(routes, word);
    if (clash) { skipped.push(word); console.error('route sync skipped word', word, clash); continue; }
    try { await cf(env, '', { method: 'POST', body: JSON.stringify({ pattern, script: SCRIPT }) }); }
    catch (err) { skipped.push(word); console.error('route sync create failed', word, err.message); continue; }
    created.push(word);
  }
  // Callix smart-link vanity paths (src/traffic/links.js): one jonmac.ai/<path>* route each. Archived links keep theirs
  // (TDD 4.3: old posts keep working).
  const { vanityClash } = await import('./traffic/links.js'); // links.js imports this file
  let paths = [];
  try { paths = (await env.DB.prepare("SELECT path FROM tt_links WHERE kind = 'smart' AND host = ? AND path IS NOT NULL").bind(HOST).all()).results || []; } catch { /* no table yet */ }
  for (const { path } of paths) {
    if (have.has(vanityPattern(path))) continue;
    // Checked again: a path under 3 characters or one a later page, link or route starts with would get a wide route.
    const why = await vanityClash(env.DB, path, routes) || await routeRefusal(env, path, routes);
    if (why) { skipped.push(path); console.error('route sync skipped path', path, why); continue; }
    try { await cf(env, '', { method: 'POST', body: JSON.stringify({ pattern: vanityPattern(path), script: SCRIPT }) }); }
    catch (err) { skipped.push(path); console.error('route sync create failed', path, err.message); continue; }
    created.push(path);
  }
  return { created, skipped };
}

// Once per isolate: if this version hasn't synced the slug routes yet, do it in the background (the deploy's own
// /dash/version check is usually that first request, so routes come back seconds after a deploy, not at the next cron).
let checked = false;
export function syncOnNewVersion(env, ctx) {
  if (checked || !live(env) || !env.CF_ROUTES_TOKEN || !env.DB || !ctx?.waitUntil) return;
  checked = true;
  const version = env.CF_VERSION_METADATA?.id;
  if (!version) return;
  ctx.waitUntil((async () => {
    const row = await env.DB.prepare('SELECT value FROM skool_settings WHERE key = ?').bind(SYNC_KEY).first();
    if (row?.value === version) return;
    await syncSlugRoutes(env);
    const at = new Date().toISOString();
    await env.DB.prepare('INSERT INTO skool_settings (key, value, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at')
      .bind(SYNC_KEY, version, at).run();
  })().catch((err) => console.error('route sync on new version', err.message)));
}
export const _resetVersionCheck = () => { checked = false; };

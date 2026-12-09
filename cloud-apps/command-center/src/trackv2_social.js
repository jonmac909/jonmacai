// Track: new posts on every platform but YouTube (card t_e861fbc04f194a42). Each 10-minute tick reads the newest posts
// Zernio knows (made through Zernio, or synced from the platform) and, hourly, the public TikTok page. A new post becomes
// a piece with its /go link and starting tags; its views follow from the daily collectors. The platform list comes from
// Zernio's connected accounts, so a newly connected platform works with no code change. YouTube: discoverYouTube.
// Health: one tr_collectors row per platform (feed_<code>), blocked with the ids of any post missing from Track, or with
// the click Jon must make. Read-only on every source.
import { PLATFORM_LABEL, platformCode, safeTarget } from './trackv2.js';
import { autoTags, Blocked, chromeOwned, ensurePieces, meter, nativeId, parseTikTokEmbed, piecesCost, postFormat, samePosts, setCollector, TT_USER, ZERNIO, ZERNIO_PLATFORMS } from './trackv2_collect.js';

export const SOCIAL_FEED = 'social_feed';
export const SOCIAL_EVERY_MS = 9 * 60e3; // every 10-minute tick
export const TT_EVERY_MS = 55 * 60e3; // the public TikTok page: hourly
export const SOCIAL_DAYS = 7; // posts published in the last 7 days
export const PENDING_MS = 60 * 60e3; // a published post may lack its link this long before it counts as missing
export const SOCIAL_BUDGET = 100; // its own D1 query cap (feed 100 + social 100 + daily 400 per tick)
const KNOWN = ['ig', 'tt', 'li', 'fb', 'x', 'th'];
const PAGES = 3;
const TIMEOUT_MS = 8000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const iso = (ms) => new Date(ms).toISOString();
const row = (code) => `feed_${code}`;
const codeOf = (p) => { const s = String(p || '').toLowerCase(); return Object.hasOwn(ZERNIO_PLATFORMS, s) ? ZERNIO_PLATFORMS[s] : platformCode(s); };
const label = (code, names) => PLATFORM_LABEL[code] || names.get(code) || code;

// One Zernio post (source=zernio: a list of platforms; source=external: one platform) as Track pieces, one per platform
// it is live on. pending = live, but Zernio has no link for it yet.
export function zernioPosts(p) {
  const targets = Array.isArray(p.platforms) && p.platforms.length ? p.platforms : [p];
  const media = p.mediaType || ((p.mediaItems || []).length > 1 ? 'carousel' : p.mediaItems?.[0]?.type);
  const out = [];
  for (const t of targets) {
    const status = t.status || p.status || 'published';
    const code = codeOf(t.platform || p.platform);
    if (!code || code === 'yt' || status !== 'published' || t.removedFromPlatformAt || t.isOwner === false || String(p.mediaProductType || '').toUpperCase() === 'AD') continue;
    const posted = t.publishedAt || p.publishedAt || p.scheduledFor || null;
    const url = safeTarget(t.platformPostUrl || p.platformPostUrl);
    const id = nativeId(code, t.platformPostId || (targets.length === 1 ? p.platformPostId : ''), url);
    const text = String(t.customContent || p.content || '');
    const acct = t.accountUsername || t.accountId?.username || t.accountId?.displayName || null;
    out.push({ at: posted || p.createdAt, pending: !id || (code === 'tt' && !url), ref: id || `zernio:${p._id || 'unknown'}`, text, piece: { platform: code, external_id: id, url, account: acct ? String(acct).replace(/^@/, '') : null,
      title: text.split('\n')[0].slice(0, 200) || null, thumbnail: p.thumbnailUrl || p.mediaItems?.[0]?.thumbnail?.url || null, posted_at: posted,
      format: postFormat(code, p.mediaProductType || t.platformSpecificData?.contentType, media) } });
  }
  return out;
}

async function zernioRead(env, fetchFn, nowMs) {
  const get = async (path) => {
    const res = await fetchFn(`${ZERNIO}${path}`, { headers: { Authorization: `Bearer ${String(env.ZERNIO_API_KEY).trim()}` }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (res.status === 401) throw new Blocked('Zernio key refused (401)');
    if (!res.ok) throw new Error(`Zernio ${path.split('?')[0]} answered ${res.status}`);
    return res.json();
  };
  const acc = (await get('/accounts')).accounts;
  if (!Array.isArray(acc)) throw new Error('Zernio /accounts had no list');
  const accounts = acc.map((a) => ({ code: codeOf(a.platform), name: String(a.platform || ''), id: String(a._id || a.id || ''), active: a.isActive !== false && !a.needsReconnection, type: String(a.accountType || a.metadata?.accountType || a.metadata?.connectionType || '') })).filter((a) => a.code);
  // A platform whose Zernio sync is failing gives no new native posts: that must not read as "all in Track".
  const stuck = new Map();
  let healthError = null;
  try {
    const list = (await get('/accounts/health')).accounts;
    if (!Array.isArray(list)) throw new Error('Zernio /accounts/health had no list');
    for (const h of list) {
      const code = codeOf(h.platform), s = h.analyticsSync?.status;
      if (!code) continue;
      if (h.needsReconnect) for (const a of accounts) { if (a.id && a.id === String(h.accountId)) a.active = false; }
      if (s === 'failing' || s === 'stalled') stuck.set(code, `Zernio's sync is ${s}, so posts made on the platform itself cannot be seen`);
      else if (h.analyticsOff) stuck.set(code, `Zernio's reading is off (${String(h.analyticsOff.code || 'no reason').slice(0, 60)}), so posts made on the platform itself cannot be seen`);
    }
  } catch (err) { if (err instanceof Blocked) throw err; healthError = String(err?.message || err).slice(0, 120); }
  const posts = [], cut = [];
  const since = nowMs - SOCIAL_DAYS * 864e5;
  for (const source of ['zernio', 'external']) {
    for (let page = 1; ; page++) {
      const q = new URLSearchParams({ source, fromDate: iso(since - 864e5).slice(0, 10), toDate: iso(nowMs + 864e5).slice(0, 10), limit: '100', page: String(page) });
      const j = await get(`/posts?${q}`);
      if (!Array.isArray(j.posts)) throw new Error(`Zernio /posts (${source}) had no list`);
      for (const p of j.posts) posts.push(...zernioPosts(p));
      if (!j.posts.length || page >= (j.pagination?.pages || 1)) break;
      if (page >= PAGES) { cut.push(source); break; }
    }
  }
  return { accounts, stuck, healthError, posts: posts.filter((x) => !(Date.parse(x.piece.posted_at) < since)), cut };
}

async function tiktokRead(fetchFn, nowMs) {
  const res = await fetchFn(`https://www.tiktok.com/embed/@${TT_USER}`, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`TikTok public page answered ${res.status}`);
  const vids = parseTikTokEmbed(await res.text());
  if (!vids?.length) throw new Error('TikTok public page had no videos');
  return vids.slice(0, 50).map((v) => ({ pending: false, ref: v.id, text: v.desc || '', piece: { platform: 'tt', external_id: v.id, account: TT_USER, title: v.desc,
    url: `https://www.tiktok.com/@${TT_USER}/video/${v.id}`, posted_at: v.posted_at, format: 'short' } }));
}

export async function discoverSocial(env, { fetchFn = globalThis.fetch, nowMs = Date.now(), force = false, socialBudget = SOCIAL_BUDGET } = {}) {
  if (!env?.DB) return null;
  const saved = await env.DB.prepare('SELECT cursor FROM tr_collectors WHERE name = ?').bind(SOCIAL_FEED).first();
  let st = {};
  try { st = JSON.parse(saved?.cursor || '{}') || {}; } catch { /* start over */ }
  const key = !!String(env.ZERNIO_API_KEY || '').trim();
  const due = (at, every) => force || !at || nowMs - Date.parse(at) >= every;
  const doZernio = due(st.zernio_at, key ? SOCIAL_EVERY_MS : TT_EVERY_MS);
  const doTt = due(st.tt_at, TT_EVERY_MS);
  if (!doZernio && !doTt) return null;
  if (doZernio) st.zernio_at = iso(nowMs);
  if (doTt) st.tt_at = iso(nowMs);
  try {
    return await socialRun(env, meter(env.DB, socialBudget), fetchFn, nowMs, st, { key, doZernio, doTt });
  } catch (err) {
    const why = String(err?.message || err);
    // Stamped, so a failing run is shown and waits for its next turn.
    await setCollector(env.DB, SOCIAL_FEED, { status: 'blocked', reason: `failed: ${why.slice(0, 200)}`, error: why.slice(0, 300), cursor: st }, nowMs);
    throw err;
  }
}

async function socialRun(env, db, fetchFn, nowMs, st, { key, doZernio, doTt }) {
  let z = null;
  if (doZernio) {
    st.z_error = null;
    if (!key) st.z_error = 'no Zernio key in the Worker';
    else try { z = await zernioRead(env, fetchFn, nowMs); } catch (err) { st.z_error = String(err?.message || err).slice(0, 160); }
  }
  let tt = null;
  if (doTt) {
    try { tt = await tiktokRead(fetchFn, nowMs); st.tt_error = null; } catch (err) { st.tt_error = String(err?.message || err).slice(0, 160); }
  }
  // One post once, even when both Zernio lists or the TikTok page give it: same id or same link.
  const all = [], seen = new Set();
  for (const x of [...(z?.posts || []), ...(tt || [])]) {
    const ids = [x.ref && `${x.piece.platform} id ${x.ref}`, x.piece.url && `${x.piece.platform} url ${x.piece.url}`].filter(Boolean);
    if (ids.some((k) => seen.has(k))) continue;
    for (const k of ids) seen.add(k);
    all.push(x);
  }
  const ready = all.filter((x) => !x.pending).sort((a, b) => (Date.parse(b.piece.posted_at) || 0) - (Date.parse(a.piece.posted_at) || 0));
  const have = await samePosts(db, ready.map((x) => x.piece));
  const keyOf = (x) => `${x.piece.platform} ${x.piece.external_id}`;
  const fresh = ready.filter((x) => !have.has(keyOf(x)));
  const counts = { pieces: 0, links: 0, tagged: 0 };
  const room = () => db.left() - 70; // kept back for the recheck and the status rows
  const added = [];
  // New posts get a piece and link; a known post only fills in an empty tag set. As many as fit, newest first.
  for (let i = 0, n; i < fresh.length; i += n) {
    n = Math.min(fresh.length - i, 20);
    while (n > 0 && piecesCost(n) + 10 > room()) n--;
    if (!n) break; // the rest: next tick
    const part = fresh.slice(i, i + n);
    const made = await ensurePieces(db, part.map((x) => x.piece), nowMs);
    counts.pieces += made.size;
    counts.links += [...made.values()].filter((m) => m.made).length;
    for (const x of part) if (made.has(keyOf(x))) added.push(`${x.piece.platform}:${x.piece.external_id}`);
  }
  const after = await samePosts(db, ready.map((x) => x.piece));
  const bare = ready.filter((x) => after.get(keyOf(x))?.bare);
  for (let i = 0, n; i < bare.length; i += n) {
    n = Math.min(bare.length - i, 20, room());
    if (n < 1) break; // the rest: next tick
    const part = bare.slice(i, i + n);
    const done = await db.batch(part.map((x) => db.prepare("UPDATE tr_pieces SET tags = ?, updated_at = ? WHERE id = ? AND (tags IS NULL OR tags = '{}')")
      .bind(JSON.stringify(autoTags(x.text || x.piece.title, after.get(keyOf(x)).format || x.piece.format)), iso(nowMs), after.get(keyOf(x)).id)));
    counts.tagged += done.reduce((n, r) => n + (r?.meta?.changes || 0), 0);
  }

  // Health, per platform: what was checked against what Track now holds.
  const names = new Map((z?.accounts || []).map((a) => [a.code, a.name]));
  const rows = (await db.prepare("SELECT name, reason, cursor FROM tr_collectors WHERE name LIKE 'feed\\_%' ESCAPE '\\'").all()).results || [];
  const codes = new Set([...KNOWN, ...names.keys(), ...all.map((x) => x.piece.platform), ...rows.map((r) => r.name.slice(5))]);
  codes.delete('yt');
  const feeds = {};
  const now = iso(nowMs);
  for (const code of codes) {
    if (code !== 'tt' && !doZernio) continue;
    if (chromeOwned(rows.find((r) => r.name === row(code)))) continue; // the daily Chrome collector's row: left as it is
    const mine = all.filter((x) => x.piece.platform === code);
    const missing = mine.filter((x) => (x.pending ? nowMs - (Date.parse(x.at) || 0) > PENDING_MS && !(code === 'tt' && !st.tt_error) : !after.has(keyOf(x)))).map((x) => x.ref);
    // A source not read this tick never clears a flag it raised: the flag stays until its post is in Track.
    if (!z || (code === 'tt' && !tt)) {
      let prev = [];
      try { prev = JSON.parse(rows.find((r) => r.name === row(code))?.cursor || '{}').missing || []; } catch { /* none */ }
      prev = prev.filter((ref) => !missing.includes(ref) && !after.has(`${code} ${ref}`));
      const got = prev.length ? await samePosts(db, prev.map((ref) => ({ platform: code, external_id: ref }))) : new Map();
      missing.push(...prev.filter((ref) => !got.has(`${code} ${ref}`) && !(code === 'tt' && tt && ref.startsWith('zernio:'))));
    }
    const name = label(code, names);
    const acc = (z?.accounts || []).filter((a) => a.code === code);
    const viaPage = code === 'tt' && !st.tt_error;
    let error = null, ask = null;
    if (st.z_error) error = `not read: ${st.z_error}`;
    else if (doZernio && !acc.length) ask = `needs Jon: zernio.com, Accounts, Connect, ${name} (not connected, so new posts cannot be seen)`;
    else if (doZernio && !acc.some((a) => a.active)) ask = `needs Jon: zernio.com, Accounts, Reconnect ${name} (its sign-in expired)`;
    else if (z?.cut.length) error = `more posts than one run reads (${z.cut.join(', ')}): the oldest were not checked`;
    else if (z?.stuck.has(code)) error = z.stuck.get(code);
    const ttNote = code === 'tt' && st.tt_error ? `public page not read: ${st.tt_error}` : null;
    const notes = [code === 'li' && acc.length && !acc.some((a) => /org|company|page/i.test(a.type)) && 'LinkedIn shows Zernio no posts made on a personal profile: only posts made in Zernio are seen',
      z?.healthError && `account health not read: ${z.healthError}`].filter(Boolean).join('; ');
    const ok = !missing.length && ((!error && !ask) || viaPage);
    const reason = missing.length ? `${missing.length} post(s) missing from Track: ${missing.slice(0, 10).join(', ')}`
      : !ok ? error || ask
      : [`every new post is in Track (${mine.length} checked${viaPage && (error || ask) ? ', from the public TikTok page' : ''})`, ttNote, notes].filter(Boolean).join('; ');
    feeds[code] = { checked: mine.length, missing, connected: !ask && !error, status: ok ? 'live' : 'blocked' };
    await setCollector(db, row(code), { status: ok ? 'live' : 'blocked', reason, error: ok ? ttNote : reason, ok, items: mine.length, cursor: { checked: mine.length, missing, checked_at: now } }, nowMs);
  }
  const bad = Object.values(feeds).reduce((n, f) => n + f.missing.length, 0);
  await setCollector(db, SOCIAL_FEED, { status: st.z_error ? 'blocked' : 'live', reason: st.z_error ? `Zernio ${st.z_error}` : `${ready.length} recent post(s) read, ${added.length} new, ${bad} missing`,
    error: st.z_error || st.tt_error || null, ok: !st.z_error, items: ready.length, cursor: st }, nowMs);
  return { counts, added, feeds, error: [st.z_error, st.tt_error].filter(Boolean).join('; ') || null };
}

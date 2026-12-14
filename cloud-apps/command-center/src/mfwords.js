// macframes.io/<word> (card t_42ccb9cee22e4145, Jon 12-12): the jonmac.ai/<word> video links, sent to the macframes.io VSL
// page instead of Skool. Same words, same utm convention and the same click table as src/skool.js skoolRedirect:
// - one skool_clicks row per GET (dest = 'macframes'; jonmac.ai rows keep dest NULL), the same team and bot flags
//   (trackv2.js insertClick + clickFlags + neighbour rules). Unlike jonmac.ai, a bot is stored flagged (never counted)
//   and ?qc=1 is stored as a test row (is_test = 1, team = 1). A prefetch is no click.
// - only a registered link is a click, as on jonmac.ai: a social bio slug, a word (seed or D1 skool_words, any platform
//   variant) or a skool_links slug. Any other path (a scanner's /feed, /rss, /sign-in, a typo) still lands on the VSL
//   page but stores no click (card t_49e0a34bacd44dd7: those rows showed as YouTube clicks on MacFrames Sales). A failed
//   skool_words or skool_links read stores the click, so a real link is never lost to a D1 hiccup.
// - then 302 to macframes.io/?v=<word>&utm_source=youtube&utm_medium=video&utm_campaign=<word> (a tag already on the link
//   wins; every other param rides along). The page view keeps source youtube and the word (mf_visits.word), and so does
//   the lead's first touch (mf_lead_touch.first_word) and its booking.
// Only a path nothing else on macframes.io answers reaches here (src/b2b.js macframesSite, just before the 404), and site
// names in any case (/Booked, /API) are never a word.
import { SLUG_RE, SHORT_VARIANTS, shortWords, RESERVED as JM_RESERVED, BUILT_IN_SLUGS, OTHER_ROUTES } from './skoolroutes.js';
import { SOCIAL, SOCIAL_CAMPAIGN, isSocial, isShort } from './skool.js';
import { insertClick, cfCity } from './trackv2.js';
import { isPrefetch, edgeCols } from './trackfilter.js';
import { isTeam, countError } from './mftrack.js';

const RESERVED = new Set(['go', 'home', 'booked', 'spec', 'privacy', 'terms', 'apply', 'api', 'media', 'demo', 'dash', 'dashboard', 'admin', 'login',
  'assets', 'static', 'favicon', 'robots', 'sitemap', 'index', 'www', 'mf', 'track', 'cal', 'book', 'call',
  'pay', 'plan', // the Commas checkout links (src/b2b.js MF_CHECKOUTS)
  // jonmac.ai's own reserved names (dashboard, jacq, scripts, monitor, hq, ...) stay a 404 here too; its built-in words are words.
  ...[...JM_RESERVED].filter((w) => !BUILT_IN_SLUGS.includes(w))]);
// Other workers' jonmac.ai routes (review*, yt*, search, ...): never a jonmac.ai word, so never one here either.
const OTHER_RE = OTHER_ROUTES.map((r) => new RegExp(`^${r.pattern.replace(/^jonmac\.ai\//, '').replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`));
const isOther = (w) => OTHER_RE.some((re) => re.test(w) || re.test(`${w}/`));
const NO_STORE = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

// The word of a macframes.io path (one segment, an optional trailing slash, any case), or null.
export function mfWordOf(path) {
  const m = /^\/([^/]{1,120})\/?$/.exec(String(path || ''));
  if (!m) return null;
  let w;
  try { w = decodeURIComponent(m[1]).toLowerCase(); } catch { return null; }
  return SLUG_RE.test(w) && !RESERVED.has(w) && !isOther(w) ? w : null;
}

export async function mfWordLink(request, env, ctx, url, word) {
  let V = SHORT_VARIANTS;
  let wordsFailed = !env?.DB;
  try { if (env?.DB) { const sw = await shortWords(request, env); V = sw.variants || V; wordsFailed = !!sw.failed; } } catch { wordsFailed = true; /* seed words only */ }
  const social = isSocial(word); const short = !social && isShort(word, V);
  const to = new URL('https://macframes.io/');
  to.searchParams.set('v', word);
  const sp = url.searchParams;
  const tag = (k, v) => to.searchParams.set(k, sp.get(k) || v);
  tag('utm_source', social ? SOCIAL[word] : short ? V[word].platform : 'youtube');
  tag('utm_medium', social ? 'social' : 'video');
  tag('utm_campaign', social ? SOCIAL_CAMPAIGN[word] || 'bio' : short ? V[word].word : word);
  for (const [k, v] of sp) if (k !== 'v' && !to.searchParams.has(k)) to.searchParams.append(k, v);
  const res = new Response(null, { status: 302, headers: { Location: to.href, ...NO_STORE } });
  if (request.method !== 'GET' || !env?.DB || isPrefetch(request)) return res;
  if (!social && !short && !wordsFailed) { // (a failed words read skips this check and keeps the click: it may be a registered word)
    let known = true; // a failed read keeps the click
    try { known = !!(await env.DB.prepare('SELECT slug FROM skool_links WHERE slug = ?').bind(word).first()); } catch { /* keep */ }
    if (!known) return res;
  }
  try {
    const qc = sp.has('qc');
    let ref = null;
    try { const r = new URL(request.headers.get('Referer') || ''); ref = (r.host + r.pathname).slice(0, 200); } catch { /* none */ }
    const row = {
      slug: word, at: new Date().toISOString(), referrer: ref, country: typeof request.cf?.country === 'string' ? request.cf.country.slice(0, 2) : null,
      ip: (request.headers.get('CF-Connecting-IP') || '').slice(0, 64) || null, ua: (request.headers.get('User-Agent') || '').slice(0, 300),
      team: qc || isTeam(request, url) ? 1 : null, visitor_id: null, city: cfCity(request), ...edgeCols(request), dest: 'macframes', is_test: qc ? 1 : 0,
    };
    const p = insertClick(env.DB, 'skool_clicks', row, undefined, /* before migration 0080 every try fails (dest kept): dropped and counted, never stored as a jonmac.ai click */ social ? SOCIAL[word] : short ? V[word].platform : 'youtube').catch((err) => countError(env, err));
    if (ctx?.waitUntil) ctx.waitUntil(p);
  } catch (err) { console.error('mf word click', String(err?.message || err).slice(0, 120)); }
  return res;
}

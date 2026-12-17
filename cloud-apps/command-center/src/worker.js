import { handleApi } from './api.js';
import { handleCron, trackCollectRoute, trackIngestRoute } from './cron.js';
import { META_RUN_PATHS, metaJobRoute } from './traffic/ads_meta.js';
import { TRACK_COLLECT_PATH, TRACK_INGEST_PATH } from './trackv2_collect.js';
import { routeHost, withHost } from './previewhost.js';
import { readSession } from './auth.js';
import { withTeamCookie } from './trackfilter.js';
import { handleCall } from './call.js';
import { reviewProxy } from './videoreview.js';
import { reviewHook } from './reviewhook.js';
import { trackRedirect } from './track.js';
import { agenthqRedirect, callRedirect, chatRedirect, checkoutRedirect, dfyRedirect, goRedirect, hqRedirect, resourcesRedirect, threadsRedirect } from './trackv2.js';
import { addonsPage, viralGuidePage } from './resources.js';
import { hubPage, guideRoute } from './guides.js';
import { skoolRedirect, skoolHome, handleTracker, isBuiltIn } from './skool.js';
import { waDashPage } from './whatsapp.js';
import { syncOnNewVersion, SOCIAL_SLUGS, WIDE_SLUG_ROUTES, APEX_PREFIXES, shortWords } from './skoolroutes.js';
import { runSequence, SEQ_CRON } from './skoolseq.js';
import { FILE_PREFIX, serveProofFile, uploadProofFile } from './prooffiles.js';
import { MONITOR, handleMonitor } from './monitor.js';
import { handleTwilioAnswer, ROUTE as TWILIO_ANSWER } from './twilioanswer.js';
import { signupRoute, SIGNUP_PATHS } from './signup.js';
import { withOptinVisit, withFreeWordVisit } from './optinvisits.js';
// Root tracker links whose wrangler.jsonc route is <slug>* (so ?utm_source= links reach us); other paths under them pass to the main site.
import { handleTraffic, isTrafficPath } from './traffic/index.js';
import { runTrafficCron } from './traffic/jobs.js';
import { linkRedirect, underVanity, vanityLinks } from './traffic/links.js';
import { routeB2B, sendDueReminders, retryFailedCancels, macframesSite, MF_HOSTS } from './b2b.js';
import { sendDueSms } from './sms_flow.js';
import { emilyCallsApi, PAGE_PATH as EMILY_PAGE, API_PATH as EMILY_API } from './emily_calls.js';
import { runFollowups, handleInboundEmail, FOLLOWUP_CRON } from './b2b_followup.js';

export { CallRelay } from './call.js';
export { GpuMonitor } from './monitor.js';

const PREFIX = '/dashboard';
const D2 = '/dashboard-2';
const D3 = '/dash';
const JACQ = '/jacq';
const REVIEWER_VAULT = '/reviewer-vault';
// Unlisted /join page (t_a12b9d05b25d43c4): static clone in public/join, noindex; only its own css, fonts and images.
const JOIN = '/join';
const JOIN_FILE = /^\/(join\.css|fonts\/[\w.-]+\.woff2|img\/[\w.-]+\.(?:webp|svg))$/;
// Its two follow-on pages (t_76e0d387ea5b4529): /join/bridge and /join/confirm, clones of the EcomDegree bridge and confirm pages.
// t_9001841635d14e24 adds /join/booking and /join/booked/elevation, clones of the EcomDegree booking and booked pages.
const JOIN_PAGE = /^\/(bridge|confirm|booking|booked\/elevation)(?:\/|\/index\.html)?$/;
// /join/v2 (t_b49e6ea3e1074312): the Dec 9 version, its own copy in public/join/v2; /join (v1) stays as it is.
const JOIN_V2_FILE = /^\/v2\/(join\.css|fonts\/[\w.-]+\.woff2|img\/[\w.-]+\.(?:webp|svg))$/;
// Unlisted /vca page (t_8b251a89b3fe46f2): clone of the One Peak Creative VCA sales page in public/vca, noindex;
// only its own css, script and the assets under /vca/a/ (images, fonts, short clips, its two HLS videos).
const VCA = '/vca';
const VCA_FILE = /^\/(vca\.css|vca\.js|a\/(?:[\w-]+\/){0,3}[\w.-]+\.(?:jpe?g|png|webp|mp4|ts|m3u8|woff2|css|js))$/;
// Unlisted MacFrames UI mockup test preview (Jon 2026-12-10): static copy in public/mf, noindex; only its page and its 12 thumbs.
const MF = '/mf';
const MF_FILE = /^\/thumbs\/[\w-]+\.jpg$/;
const MF_THUMB_CACHE = 'public, max-age=86400';
const REVIEWER_VAULT_FILE = /^\/files\/(gemini-4-neon-5-jobs-kit\.zip|token-saver-multimodel-setup\.zip|smb-retainer-pricing-calculator\.html)$/;

async function asset(request, env, assetPath) {
  const assetUrl = new URL(request.url);
  assetUrl.pathname = assetPath;
  const response = await env.ASSETS.fetch(new Request(assetUrl, request));
  const headers = new Headers(response.headers);
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  if (/\.(html|js|css)$/.test(assetPath)) headers.set('Cache-Control', 'no-cache');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// Video files of /vca: its mp4 clips and every HLS file (playlists and segments), all under 2 MB each.
const VCA_MEDIA_TYPE = { mp4: 'video/mp4', m3u8: 'application/vnd.apple.mpegurl', ts: 'video/mp2t' };
// Fetched from the assets binding uncompressed: compressed playlists break native HLS players (Safari, Chromium), which
// ask for byte ranges and cannot decode a range of a gzip or brotli body.
async function mediaAsset(request, env, assetPath) {
  const headers = new Headers(request.headers);
  headers.set('Accept-Encoding', 'identity');
  headers.delete('Range');
  return byteRange(request, await asset(new Request(request, { headers }), env, assetPath), VCA_MEDIA_TYPE[assetPath.split('.').pop()]);
}

// Safari plays video only when the server answers byte ranges (206). The assets binding answers a Range with the whole
// file, so /vca's video files are sliced here. One range only; anything else gets the whole file. Never compressed:
// no Content-Encoding, and no-transform keeps the edge from compressing it on the way out.
async function byteRange(request, response, type) {
  const headers = new Headers(response.headers);
  headers.set('Accept-Ranges', 'bytes');
  headers.delete('Content-Encoding');
  const cache = headers.get('Cache-Control');
  if (!/no-transform/i.test(cache || '')) headers.set('Cache-Control', cache ? `${cache}, no-transform` : 'no-transform');
  if (type && response.ok) headers.set('Content-Type', type);
  const m = /^bytes=(\d*)-(\d*)$/.exec((request.headers.get('Range') || '').trim());
  // HEAD: the binding sends no body to slice, so a HEAD only learns that ranges are accepted.
  if (request.method !== 'GET' || response.status !== 200) return new Response(response.body, { status: response.status, headers });
  const body = new Uint8Array(await response.arrayBuffer());
  headers.set('Content-Length', String(body.length));
  if (!m || (m[1] === '' && m[2] === '')) return new Response(body, { status: 200, headers });
  const size = body.length;
  const start = m[1] === '' ? Math.max(0, size - Number(m[2])) : Number(m[1]);
  const end = m[1] === '' || m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1);
  if (start >= size || start > end) {
    headers.set('Content-Range', `bytes */${size}`);
    headers.delete('Content-Length');
    return new Response(null, { status: 416, headers });
  }
  headers.set('Content-Range', `bytes ${start}-${end}/${size}`);
  headers.set('Content-Length', String(end - start + 1));
  return new Response(body.slice(start, end + 1), { status: 206, headers });
}

const notFound = () => new Response('Not found', { status: 404 });
// A dashboard page: signed in gets the page plus the jm_team cookie (its later clicks on our links are never counted
// on Track, src/trackfilter.js); signed out gets the sign-in page.
// The main site (APEX) answers this request as it is: same method, headers and body.
async function apexPass(request, env) {
  try { return await env.APEX.fetch(request); } catch (err) { console.error('apex pass-through', err.message); return new Response('Bad gateway', { status: 502 }); }
}
async function signedInPage(request, env, page, login) {
  return (await readSession(request, env)) ? withTeamCookie(request, await asset(request, env, page)) : asset(request, env, login);
}
// The asset a path could reach: decoded, with repeated slashes and dot segments folded.
function assetTarget(p) {
  try { return new URL(decodeURIComponent(p).replace(/[\\/]+/g, '/'), 'https://a').pathname; } catch { return p; }
}
// Dashboards 2 and 3 serve their two pages and their own css and js, nothing else.
const D2_FILE = /^\/(login\.html|css\/[\w-]+\.css|js\/(?:[\w-]+\/)*[\w-]+\.js|img\/bots\/[a-z]+\.webp)$/;

// /scripts: Jon's private script review pages. Kept out of git (paid course text): they live in R2
// under private/scripts/ and are served only with a dashboard session. Allowlist names only, so no listing or traversal.
const SCRIPTS = '/scripts';
const SCRIPTS_FILE = /^\/(index\.html|course-\d{1,2}\.html|counts\.json)$/;
const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
async function serveScripts(request, env, path) {
  if (!(await readSession(request, env))) {
    return new Response(null, { status: 302, headers: { Location: new URL('/dash/', request.url).toString(), ...PRIVATE_HEADERS } });
  }
  if (path === '/') path = '/index.html';
  const obj = SCRIPTS_FILE.test(path) ? await env.UPLOADS.get(`private/scripts${path}`) : null;
  if (!obj) return new Response('Not found', { status: 404, headers: PRIVATE_HEADERS });
  const type = path.endsWith('.json') ? 'application/json' : 'text/html; charset=utf-8';
  return new Response(obj.body, { headers: { 'Content-Type': type, ...PRIVATE_HEADERS } });
}

// {commit, deployedAt} from the version metadata the deploy sets. Nothing else is exposed.
function versionResponse(env) {
  const m = env.CF_VERSION_METADATA || {};
  const commit = /^[0-9a-f]{7,40}$/i.test(m.tag || '') ? m.tag.toLowerCase() : null;
  const t = m.timestamp ? new Date(m.timestamp) : null;
  const deployedAt = t && !isNaN(t) ? t.toISOString() : null;
  return new Response(JSON.stringify({ commit, deployedAt }), {
    status: commit && deployedAt ? 200 : 503,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' },
  });
}

const worker = {
  // Every 200 GET on jonmac.ai/free-<word> (the video's free starter page, card t_59b5938ff9ed49e0) is logged for Track,
  // whichever route serves it (src/optinvisits.js withFreeWordVisit); every other response passes unchanged.
  async fetch(request, env, ctx) {
    return withFreeWordVisit(request, env, ctx, await worker.route(request, env, ctx));
  },
  async route(request, env, ctx) {
    syncOnNewVersion(env, ctx); // once per isolate: a new version puts back the Skool slug routes its deploy dropped
    const url = new URL(request.url);
    // Only the separate preview Worker (wrangler --env preview, its own D1) answers on workers.dev.
    if (url.hostname.endsWith('.workers.dev') && env.PREVIEW !== '1') return new Response('Not found', { status: 404 });
    // macframes.io and www (Worker custom domains): only the MacFrames funnel, before any other route (src/b2b.js macframesSite).
    // A preview Worker may answer as macframes.io for the TST-14 link compare (X-Preview-Host, src/previewhost.js); real hosts ignore it.
    const host = routeHost(request, url, env);
    if (MF_HOSTS.has(host.replace(/\.$/, ''))) return macframesSite(request, env, ctx, withHost(url, host)); // a trailing-dot Host (macframes.io.) too
    // Track v2 collectors' own invocation, called by the cron through the SELF service binding (src/cron.js).
    if (url.pathname === TRACK_COLLECT_PATH) return trackCollectRoute(request, env);
    if (url.pathname === TRACK_INGEST_PATH) return trackIngestRoute(request, env);
    if (META_RUN_PATHS.has(url.pathname)) return metaJobRoute(request, env); // Callix ING-ADS-META run once (src/traffic/ads_meta.js)
    if (isTrafficPath(url.pathname)) return handleTraffic(request, env, ctx, url); // Callix / traffic app and API (src/traffic/README.md)
    if (url.pathname.startsWith('/v/')) return trackRedirect(request, env, ctx);
    // Track v2 short links jonmac.ai/go/<platform>-<id> (src/trackv2.js).
    if (url.pathname.startsWith('/l/')) return linkRedirect(request, env, ctx, url); // Callix smart links jonmac.ai/l/<code> (src/traffic/links.js)
    if (url.pathname.startsWith('/go/')) return goRedirect(request, env, ctx);
    if (url.pathname === '/hq') return hqRedirect(request, env, ctx); // AgentHQ DFY checkout, tracked; every other path under the hq* route is the main site's
    if (url.pathname === '/agenthq') return agenthqRedirect(request, env, ctx); // same as /hq, own piece
    if (url.pathname === '/chat') return chatRedirect(request, env, ctx); // WhatsApp chat (Skool DMs), tracked; every other path under the chat* route (/chatgpt) is the main site's
    if (url.pathname === '/dfy') return dfyRedirect(request, env, ctx); // DFY offer Google Doc, tracked; every other path under the dfy* route is the main site's
    if (url.pathname === '/call') return callRedirect(request, env, ctx); // Jon's Cal.com booking page, tracked; every other path under the call* route is the main site's (/dashboard/call is unaffected)
    if (url.pathname === '/checkout') return checkoutRedirect(request, env, ctx); // Commas close link (Skool DM sales), tracked; every other path under the checkout* route is the main site's
    if (url.pathname === '/threads') return threadsRedirect(request, env, ctx); // Threads bio (@jonmacofficial), tracked; every other path under the threads* route is the main site's
    // Free guides page and its one-link-per-account /r/<code> (t_4aa9d1b07c5c4708); other paths under them go to the main site below.
    // Every email opt-in page view (GET, 200) is logged in optin_visits and gets the jm_vid cookie (src/optinvisits.js, t_910aa610e8bd4128).
    if (url.pathname === '/resources' || url.pathname === '/resources/') return withOptinVisit(request, env, ctx, await hubPage(request, env)); // same hub as /free (t_8595ac15ec2d46bf), keeps ?src=
    if (url.pathname === '/resources/viral' || url.pathname === '/resources/viral/') return withOptinVisit(request, env, ctx, await viralGuidePage(request, env));
    if (url.pathname === '/resources/addons' || url.pathname === '/resources/addons/') return withOptinVisit(request, env, ctx, await addonsPage(request, env)); // ADDONS reel (remake-2)
    if (url.pathname.startsWith('/r/')) { const r = await resourcesRedirect(request, env, ctx); if (r) return r; }
    { const g = await guideRoute(request, env); if (g) return withOptinVisit(request, env, ctx, g); } // /free/<slug> guide pages; /resources/<slug> moves there (a 301: not logged)
    // Skool short links and the /track page (src/skool.js).
    if (url.pathname.startsWith('/s/')) return skoolRedirect(request, env, ctx);
    if (url.pathname === '/skool' || url.pathname === '/skool/') return skoolHome(request, env, ctx); // jonmac.ai/skool -> AI Video Lab
    // Video description pages /free, /waitlist, /sponsor (t_fdf764ab90b54efd, src/signup.js); other paths under their wildcard routes go to the main site below.
    { const page = await signupRoute(request, env, ctx); if (page) return withOptinVisit(request, env, ctx, page); } // GET /free, /waitlist logged; POST and /sponsor unchanged
    // Unlisted Reviewer Bonus Vault (Jon 2026-11-27): static page + 3 allowlisted downloads, X-Robots-Tag noindex.
    if (url.pathname === REVIEWER_VAULT || url.pathname.startsWith(`${REVIEWER_VAULT}/`)) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD', 'X-Robots-Tag': 'noindex, nofollow' } });
      }
      const sub = assetTarget(url.pathname.slice(REVIEWER_VAULT.length) || '/');
      if (sub === '/' || sub === '/index.html') return asset(request, env, `${REVIEWER_VAULT}/index.html`);
      if (REVIEWER_VAULT_FILE.test(sub)) return asset(request, env, `${REVIEWER_VAULT}${sub}`);
      return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex, nofollow' } });
    }
    if (url.pathname === JOIN || url.pathname.startsWith(`${JOIN}/`)) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD', 'X-Robots-Tag': 'noindex, nofollow' } });
      }
      const sub = assetTarget(url.pathname.slice(JOIN.length) || '/');
      if (sub === '/' || sub === '/index.html') return asset(request, env, `${JOIN}/index.html`);
      const page = JOIN_PAGE.exec(sub);
      if (page) return asset(request, env, `${JOIN}/${page[1]}/index.html`);
      if (JOIN_FILE.test(sub)) return asset(request, env, `${JOIN}${sub}`);
      if (sub === '/v2' || sub === '/v2/' || sub === '/v2/index.html') return asset(request, env, `${JOIN}/v2/index.html`);
      if (JOIN_V2_FILE.test(sub)) return asset(request, env, `${JOIN}${sub}`);
      return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex, nofollow' } });
    }
    if (url.pathname === VCA || url.pathname.startsWith(`${VCA}/`)) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD', 'X-Robots-Tag': 'noindex, nofollow' } });
      }
      const sub = assetTarget(url.pathname.slice(VCA.length) || '/');
      if (sub === '/' || sub === '/index.html') return asset(request, env, `${VCA}/index.html`);
      if (VCA_FILE.test(sub)) return /\.(mp4|m3u8|ts)$/.test(sub) ? mediaAsset(request, env, `${VCA}${sub}`) : asset(request, env, `${VCA}${sub}`);
      return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex, nofollow' } });
    }
    // /mf -> /mf/ so the page's relative thumbs/ paths resolve under /mf/; any other /mf... path falls through to the main site below.
    if (url.pathname === MF || url.pathname.startsWith(`${MF}/`)) {
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD', 'X-Robots-Tag': 'noindex, nofollow' } });
      }
      if (url.pathname === MF) {
        url.pathname = `${MF}/`;
        return new Response(null, { status: 308, headers: { Location: url.toString(), 'X-Robots-Tag': 'noindex, nofollow' } });
      }
      const sub = assetTarget(url.pathname.slice(MF.length));
      if (sub === '/' || sub === '/index.html') return asset(request, env, `${MF}/index.html`);
      if (MF_FILE.test(sub)) {
        const res = await asset(request, env, `${MF}${sub}`);
        if (res.ok || res.status === 304) res.headers.set('Cache-Control', MF_THUMB_CACHE); // a 304 must not reset the browser's stored max-age
        return res;
      }
      return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex, nofollow' } });
    }
    if (url.pathname === '/track' || url.pathname.startsWith('/track/')) return handleTracker(request, env, ctx);
    // MacFrames B2B funnel (src/b2b.js): /apply, /demo/<slug>, /api/b2b/*; its CRM page is /dash/b2b below.
    { const b2b = await routeB2B(request, env, ctx, url); if (b2b) return b2b; }
    // Dashboard 2 (docs/dashboard-2.md): its own pages under public/d2; data comes from /dashboard/api/d2.
    if (url.pathname === D2) {
      url.pathname = `${D2}/`;
      return Response.redirect(url.toString(), 308);
    }
    if (url.pathname.startsWith(`${D2}/`)) {
      const path = url.pathname.slice(D2.length);
      if (path === '/' || path === '/index.html') return signedInPage(request, env, '/d2/index.html', '/d2/login.html');
      return D2_FILE.test(path) ? asset(request, env, `/d2${path}`) : notFound();
    }
    // Public deploy check: exactly this path, answered before any sign-in. Commit = the deploy's version tag (wrangler deploy --tag <sha>).
    if (url.pathname === `${D3}/version` && (request.method === 'GET' || request.method === 'HEAD')) return versionResponse(env);
    // Dashboard 3 (docs/dashboard-3.md): its own pages under public/d3; data from /dashboard/api/d2 and /dashboard/api/d3.
    // Exact matches only, so /dashboard and /dashboard-2 never land here.
    if (url.pathname === D3) {
      url.pathname = `${D3}/`;
      return Response.redirect(url.toString(), 308);
    }
    if (url.pathname.startsWith(`${D3}/`)) {
      const path = url.pathname.slice(D3.length);
      // The Cards page is a hash route inside Dashboard 3; /dash/cards is its plain address: signed out goes to sign-in, signed in to the page.
      if (path === '/cards' || path === '/cards/') {
        const to = (await readSession(request, env)) ? `${D3}/#cards` : `${D3}/`;
        return new Response(null, { status: 302, headers: { Location: new URL(to, request.url).toString(), ...PRIVATE_HEADERS } });
      }
      if (path === '/' || path === '/index.html') return signedInPage(request, env, '/d3/index.html', '/d3/login.html');
      if (path === '/whatsapp' || path === '/whatsapp/') return waDashPage(request, env); // WhatsApp welcome daily list (src/whatsapp.js); signed out -> /dash/
      if (path === '/b2b' || path === '/b2b/') return signedInPage(request, env, '/d3/b2b.html', '/d3/login.html'); // B2B CRM (src/b2b.js)
      // Read-only Emily calls view (src/emily_calls.js): attempts, connected, duration, outcome, recordings. GET only.
      if (path === EMILY_PAGE || path === `${EMILY_PAGE}/`) return signedInPage(request, env, '/d3/emily-calls.html', '/d3/login.html');
      if (path === EMILY_API || path.startsWith(`${EMILY_API}/`)) return emilyCallsApi(request, env, path);
      return D2_FILE.test(path) ? asset(request, env, `/d3${path}`) : notFound();
    }
    // jonmac.ai/jacq (card t_9f5156f3507742d6): the detailed Budget page, same sign-in as /dash; its css and js are /dash's.
    if (url.pathname === JACQ || url.pathname === `${JACQ}/`) return signedInPage(request, env, '/d3/jacq.html', '/d3/login.html');
    // Ana phones Jon: Twilio's keypad answer in, Ana's poll out (src/twilioanswer.js).
    if (url.pathname === TWILIO_ANSWER || url.pathname.startsWith(`${TWILIO_ANSWER}/`)) return handleTwilioAnswer(request, env);
    // Live GPU Monitor (src/monitor.js): signed-in page and data, pusher-only POST.
    if (url.pathname === MONITOR || url.pathname.startsWith(`${MONITOR}/`)) return handleMonitor(request, env, asset);
    if (url.pathname === SCRIPTS) {
      url.pathname = `${SCRIPTS}/`;
      return new Response(null, { status: 308, headers: { Location: url.toString(), ...PRIVATE_HEADERS } });
    }
    if (url.pathname.startsWith(`${SCRIPTS}/`)) return serveScripts(request, env, url.pathname.slice(SCRIPTS.length));
    if (url.pathname === PREFIX) {
      url.pathname = `${PREFIX}/`;
      return Response.redirect(url.toString(), 308);
    }
    if (url.pathname !== PREFIX && !url.pathname.startsWith(`${PREFIX}/`)) {
      // Skool short links at the root, jonmac.ai/<slug> (Jon 2026-11-21): only after every route above, only known slugs.
      const m = /^\/([a-z0-9][a-z0-9-]{0,38}[a-z0-9])$/i.exec(url.pathname);
      const { words, variants, failed } = await shortWords(request, env); // one-word video links: code seed + D1 skool_words
      if (isBuiltIn(url.pathname.slice(1).replace(/\/$/, '').toLowerCase(), variants)) return skoolRedirect(request, env, ctx); // social bio links and one-word video links, no DB row needed
      if (m && env.DB) {
        let known = null;
        let dbDown = failed; // a failed read must never turn a real link into a 404: forward to Skool instead (t_ed1892c74ff14862)
        try { known = await env.DB.prepare('SELECT slug FROM skool_links WHERE slug = ?').bind(m[1].toLowerCase()).first(); } catch { dbDown = true; }
        // D1 down: a path under a vanity link's route (links.js keeps a copy) is that link's or the main site's, never Skool's.
        if (known || (dbDown && !underVanity(await vanityLinks(env.DB), url.pathname))) return skoolRedirect(request, env, ctx);
      }
      // The built-in routes are wildcards (jonmac.ai/x* so /x?fbclid=1 reaches us); any other path under them is the main site's, unchanged.
      if (env.APEX && [...SOCIAL_SLUGS, ...APEX_PREFIXES, ...WIDE_SLUG_ROUTES, ...SIGNUP_PATHS, ...Object.keys(words)].some((s) => url.pathname.toLowerCase().startsWith(`/${s}`))) return apexPass(request, env);
      // Callix smart-link vanity paths (F7 AC2): only after every existing link and route above missed. Only /<path> and
      // /<path>/ are the link; any other path under its route (jonmac.ai/<path>*) is the main site's, unchanged.
      if (env.DB) {
        const hit = await linkRedirect(request, env, ctx, url, { vanity: true }).catch(() => null);
        if (hit) return hit;
        // Under a vanity route, or D1 can't say (only a vanity route brings a longer path this far): the main site's.
        if (env.APEX && underVanity(await vanityLinks(env.DB), url.pathname) !== false) return apexPass(request, env);
      }
      return new Response('Not found', { status: 404 });
    }
    if (url.pathname.startsWith(FILE_PREFIX)) return serveProofFile(request, env);
    if (url.pathname === `${PREFIX}/api/v1/files`) return uploadProofFile(request, env);
    if (url.pathname.startsWith(`${PREFIX}/api/call/`)) return handleCall(request, env);
    if (url.pathname.startsWith(`${PREFIX}/api/review-hook/`)) return reviewHook(request, env, ctx);
    if (url.pathname === `${PREFIX}/review` || url.pathname.startsWith(`${PREFIX}/review/`) || url.pathname.startsWith(`${PREFIX}/api/review/`)) {
      return reviewProxy(request, env, ctx);
    }
    if (url.pathname.startsWith(`${PREFIX}/api/`)) return handleApi(request, env, ctx);

    let assetPath = url.pathname.slice(PREFIX.length) || '/';
    if (/^\/(d[23]|monitor|reviewer-vault|join|vca|mf|mf-join|traffic)(\/|$)/i.test(assetTarget(assetPath))) return notFound(); // Dashboard 2's and 3's files only behind /dashboard-2 and /dash, the monitor's behind /monitor
    if (assetPath === '/') assetPath = '/index.html';
    if (assetPath === '/call') assetPath = '/call.html';
    if (assetPath === '/privacy') assetPath = '/privacy.html'; // public: Google's consent screen links here
    const html = assetPath === '/index.html' || assetPath === '/login.html' || assetPath === '/call.html';
    if (html && assetPath !== '/login.html') return signedInPage(request, env, assetPath, '/login.html');
    return asset(request, env, assetPath);
  },
  // Replies to jon@macframes.io (Cloudflare Email Routing): a "yes" confirms the lead, every reply is forwarded to Jon.
  async email(message, env, ctx) {
    try { await handleInboundEmail(message, env, ctx); } catch (err) { console.error('inbound email', String(err?.message || err).slice(0, 160)); }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runTrafficCron(env, ctx, event?.cron).catch((err) => console.error('traffic jobs', String(err?.message || err).slice(0, 160)))); // off until tt_settings jobs_enabled = '1'
    // The Skool email sequence has its own 15-minute trigger (src/skoolseq.js); the booking follow-ups the 1-minute one
    // (src/b2b_followup.js); everything else runs on the 10-minute one.
    if (event?.cron === SEQ_CRON) ctx.waitUntil(runSequence(env));
    else if (event?.cron === FOLLOWUP_CRON) ctx.waitUntil(runFollowups(env).catch((err) => console.error('followups', String(err?.message || err).slice(0, 160))));
    else {
      ctx.waitUntil(handleCron(env, ctx));
      ctx.waitUntil(sendDueReminders(env).catch((err) => console.error('b2b reminders', err.message))); // no-op unless SEND_ENABLED and keys
    ctx.waitUntil(retryFailedCancels(env).catch((err) => console.error('setter cancels', err.message))); // no-op unless a Telnyx cancel failed
    ctx.waitUntil(sendDueSms(env).catch((err) => console.error('sms due', err.message))); // queued SMS bubbles (next 9:00 bursts); no rows = no request
    }
  },
};
export default worker;

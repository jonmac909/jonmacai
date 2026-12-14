// macframes.io/join* (card t_14c344135a054ed5, Jon 2026-12-14): MacFrames versions of the six jonmac.ai/join* pages, same
// layout and copy structure, reworked for the MacFrames AI Content Machine offer. Static files in public/mf-join, unlisted,
// noindex. Only the six pages and their own css, fonts and images answer; every other /join path is a 404. The URL space
// mirrors jonmac.ai/join (macframes.io/join/<x> serves public/mf-join/<x>), so the pages keep their /join/... asset links.
// jonmac.ai/join* (public/join, worker.js) is untouched.
export const MF_JOIN = '/join';
const PAGE = /^\/(bridge|confirm|booking|booked\/elevation)(?:\/|\/index\.html)?$/;
const FILE = /^\/(?:v2\/)?(?:join\.css|fonts\/[\w.-]+\.woff2|img\/[\w.-]+\.(?:webp|svg|png))$/;
const ROBOTS = 'noindex, nofollow';

export const isMfJoin = (p) => p === MF_JOIN || p.startsWith(`${MF_JOIN}/`);

// The asset a path could reach: decoded, with repeated slashes and dot segments folded (as worker.js assetTarget).
function target(p) {
  try { return new URL(decodeURIComponent(p).replace(/[\\/]+/g, '/'), 'https://a').pathname; } catch { return null; }
}

async function serve(request, env, file) {
  const u = new URL(request.url); u.pathname = `/mf-join${file}`;
  const r = await env.ASSETS.fetch(new Request(u, request));
  const headers = new Headers(r.headers);
  headers.set('X-Robots-Tag', ROBOTS);
  if (/\.(html|js|css)$/.test(file)) headers.set('Cache-Control', file.endsWith('.html') ? 'no-cache, no-transform' : 'no-cache'); // no-transform on HTML: Cloudflare injects no analytics beacon (css stays compressed)
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers });
}

export async function mfJoinRoute(request, env, p) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD', 'X-Robots-Tag': ROBOTS } });
  const sub = target(p.slice(MF_JOIN.length) || '/');
  if (sub === '/' || sub === '/index.html') return serve(request, env, '/index.html');
  if (sub === '/v2' || sub === '/v2/' || sub === '/v2/index.html') return serve(request, env, '/v2/index.html');
  const page = sub && PAGE.exec(sub);
  if (page) return serve(request, env, `/${page[1]}/index.html`);
  if (sub && FILE.test(sub)) return serve(request, env, sub);
  return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': ROBOTS, 'Content-Type': 'text/plain; charset=utf-8' } });
}

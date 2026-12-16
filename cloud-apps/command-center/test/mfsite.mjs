// The /apply pages moved to macframes.io (Jon 2026-12-10): jonmac.ai/apply, /apply/booked and /apply/spec now 301 there.
// Page tests that used to fetch them on jonmac.ai fetch the same page on macframes.io (/, /booked, /spec) through the
// host's own entry (src/b2b.js macframesSite); every other path still goes through routeB2B on the given base.
import { routeB2B, macframesSite, readConfig, bookedVslSrc } from '../src/b2b.js';
import { bookedPage, MF_PATHS } from '../src/b2b_pages.js';
import { bookedView } from '../src/b2b_followup.js';

// macframes.io/booked 302s to /prep?booked=1 since 2026-12-16 (src/b2b.js bookedRedirect). Its page (bookedPage) stays in
// src, so the tests that read it get the render the route used to give: config from the DB, the /booked video source,
// bookedView(lead, start) and the HTML headers. BOOKED_PAGE: /booked or /booked/ with or without a query (not /booked/video.mp4).
export const BOOKED_PAGE = /^\/booked\/?(?=[?#]|$)/;
export async function bookedRes(env = {}, path = '/booked') {
  const url = new URL(`https://macframes.io${path}`);
  const cfg = await readConfig(env.DB);
  const view = await bookedView(env, url.searchParams.get('lead'), url.searchParams.get('start')).catch(() => ({}));
  return new Response(bookedPage({ ...cfg, THANKS_VSL_URL: bookedVslSrc(cfg, env) }, MF_PATHS, view), { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff' } });
}

const MOVED = /^\/apply(\/booked|\/spec)?\/?(?=[?#]|$)/;

export function b2bCall(base, path, init, env, ctx) {
  const m = MOVED.exec(path);
  if (m) {
    if (m[1] === '/booked') return bookedRes(env, `/booked${path.slice(m[0].length)}`);
    // the old homepage (the /apply page) is served at /home since the root became the /go page (Jon 2026-12-12)
    const href = `https://macframes.io${m[1] || '/home'}${path.slice(m[0].length)}`;
    return macframesSite(new Request(href, init), env, ctx, new URL(href));
  }
  const href = `${base}${path}`;
  return routeB2B(new Request(href, init), env, ctx, new URL(href));
}

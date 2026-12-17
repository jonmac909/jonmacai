// The /apply pages moved to macframes.io (Jon 2026-12-10): jonmac.ai/apply, /apply/booked and /apply/spec now 301 there.
// Page tests that used to fetch them on jonmac.ai fetch the same page on macframes.io (/, /booked, /spec) through the
// host's own entry (src/b2b.js macframesSite); every other path still goes through routeB2B on the given base.
import { routeB2B, macframesSite } from '../src/b2b.js';

const MOVED = /^\/apply(\/booked|\/spec)?\/?(?=[?#]|$)/;

export function b2bCall(base, path, init, env, ctx) {
  const m = MOVED.exec(path);
  if (m) {
    // the old homepage (the /apply page) is served at /home since the root became the /go page (Jon 2026-12-12)
    const href = `https://macframes.io${m[1] || '/home'}${path.slice(m[0].length)}`;
    return macframesSite(new Request(href, init), env, ctx, new URL(href));
  }
  const href = `${base}${path}`;
  return routeB2B(new Request(href, init), env, ctx, new URL(href));
}

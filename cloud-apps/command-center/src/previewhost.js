// TST-14 link compare on a preview (card t_a2a30b7660d24d8f): a workers.dev preview Worker has one hostname, so it can
// never be macframes.io. A preview Worker (env.PREVIEW "1", its own *.workers.dev host) may be asked to answer as
// macframes.io with the X-Preview-Host header, so scripts/link-inventory.mjs can compare macframes.io routes there too.
// jonmac.ai, macframes.io and any other real host ignore the header; so does a workers.dev host without PREVIEW "1".
export const PREVIEW_HOST_HEADER = 'X-Preview-Host';
const ALLOWED = new Set(['macframes.io', 'www.macframes.io']);

export function routeHost(request, url, env) {
  if (!url.hostname.endsWith('.workers.dev') || env?.PREVIEW !== '1') return url.hostname;
  const want = String(request.headers.get(PREVIEW_HOST_HEADER) || '').trim().toLowerCase();
  return ALLOWED.has(want) ? want : url.hostname;
}

// A copy of url answering as host (the funnel builds its redirects from url, so they read macframes.io as on prod).
export function withHost(url, host) {
  if (url.hostname === host) return url;
  const u = new URL(url.href);
  u.hostname = host;
  return u;
}

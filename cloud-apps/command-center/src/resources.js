// jonmac.ai/resources (t_4aa9d1b07c5c4708): one link-in-bio page of free guides, one per live reel comment word, then the
// free Skool. Every account links here through its own /r/<code> (src/trackv2.js RESOURCE_LINKS). ?src=<code> picks the
// guide links for that platform (jonmac.ai/<word><suffix>, src/skoolroutes.js SHORT_PLATFORMS), so a guide click keeps its source.
// Only guides that exist go here: MOTION is live (STYLE is off, 12-01). Add a word only when its reel and link are live.
export const GUIDES = [
  { word: 'motion', title: 'Rebuild any motion graphic with Claude', line: 'So this is the full step by step from my MOTION reel, where I get Claude to rebuild a motion graphic.' },
];
const SUFFIX = { ig: 'ig', tt: 'tt', yts: '', yt: '', ytai: '' };
const SKOOL_SOURCE = { ig: 'instagram', tt: 'tiktok', yts: 'youtube', yt: 'youtube', ytai: 'youtube' };
const HEAD = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' };

export function resourcesHtml(src) {
  const s = Object.hasOwn(SUFFIX, src) ? src : '';
  const skool = new URL('https://www.skool.com/jonmac/about');
  skool.searchParams.set('utm_source', SKOOL_SOURCE[s] || 'web');
  skool.searchParams.set('utm_medium', 'resources');
  skool.searchParams.set('utm_campaign', s || 'resources');
  const items = GUIDES.map((g) => `<a class="item" href="https://jonmac.ai/${g.word}${SUFFIX[s] || ''}">
<span class="word">${g.word.toUpperCase()}</span><span class="t">${g.title}</span><span class="l">${g.line}</span><span class="go">Grab the free guide</span></a>`).join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Free AI guides - Jon Mac</title><meta name="description" content="All the free AI guides from Jon Mac's reels, plus AI Income Lab, his free Skool community.">
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0d0d10;color:#f2f2f4;line-height:1.45}
main{max-width:520px;margin:0 auto;padding:40px 18px 56px}h1{font-size:28px;margin:0 0 6px}.sub{color:#b4b4bd;margin:0 0 28px}
h2{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#8d8d98;margin:0 0 12px}
.item{display:block;text-decoration:none;color:inherit;background:#18181d;border:1px solid #2a2a31;border-radius:14px;padding:16px 18px;margin:0 0 12px}
.item:hover{border-color:#5b5bf0}.word{display:inline-block;font-size:12px;font-weight:700;letter-spacing:.06em;background:#2b2b6b;color:#c9c9ff;border-radius:6px;padding:2px 8px;margin:0 0 8px}
.t{display:block;font-weight:700;font-size:18px}.l{display:block;color:#b4b4bd;margin:4px 0 10px}.go{color:#8f8fff;font-weight:600}
.skool{margin-top:34px;background:#1d1d42;border:1px solid #3a3a8a;border-radius:16px;padding:20px 18px;text-align:center}
.skool p{margin:0 0 14px;color:#d6d6e6}.btn{display:inline-block;background:#5b5bf0;color:#fff;text-decoration:none;font-weight:700;border-radius:10px;padding:12px 22px}
</style></head><body><main>
<h1>Jon Mac</h1>
<p class="sub">So if you commented a word on one of my reels, your free guide is right here. Every guide, all in one spot.</p>
<h2>Free guides</h2>
${items}
<section class="skool"><p>And if you want more, come hang out in AI Income Lab. It's my free Skool community, and I share everything I'm building with AI in there.</p>
<a class="btn" href="${skool.href.replace(/&/g, '&amp;')}">Join AI Income Lab, it's free</a></section>
</main></body></html>`;
}

export function resourcesPage(request) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  const src = (new URL(request.url).searchParams.get('src') || '').toLowerCase();
  return new Response(request.method === 'HEAD' ? null : resourcesHtml(src), { headers: HEAD });
}

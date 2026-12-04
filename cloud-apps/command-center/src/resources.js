// jonmac.ai/resources (t_4aa9d1b07c5c4708): one link-in-bio page of free guides, one per live reel comment word, then the
// Skool community. Every account links here through its own /r/<code> (src/trackv2.js RESOURCE_LINKS). ?src=<code> picks the
// guide links for that platform (jonmac.ai/<word><suffix>, src/skoolroutes.js SHORT_PLATFORMS), so a guide click keeps its source.
// Only guides that exist go here: MOTION is live (STYLE is off, 12-01). Add a word only when its reel and link are live.
export const GUIDES = [
  { word: 'motion', title: 'Rebuild any motion graphic with Claude', line: 'So this is the full step by step from my MOTION reel, where I get Claude to rebuild a motion graphic.' },
];
const SUFFIX = { ig: 'ig', tt: 'tt', yts: '', yt: '', ytai: '' };
const SKOOL_SOURCE = { ig: 'instagram', tt: 'tiktok', yts: 'youtube', yt: 'youtube', ytai: 'youtube' };
const HEAD = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=300' };
const CSS = `*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0d0d10;color:#f2f2f4;line-height:1.45}
main{max-width:520px;margin:0 auto;padding:40px 18px 56px}h1{font-size:28px;margin:0 0 6px}.sub{color:#b4b4bd;margin:0 0 28px}
h2{font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#8d8d98;margin:0 0 12px}
.item{display:block;text-decoration:none;color:inherit;background:#18181d;border:1px solid #2a2a31;border-radius:14px;padding:16px 18px;margin:0 0 12px}
.item:hover{border-color:#5b5bf0}.word{display:inline-block;font-size:12px;font-weight:700;letter-spacing:.06em;background:#2b2b6b;color:#c9c9ff;border-radius:6px;padding:2px 8px;margin:0 0 8px}
.t{display:block;font-weight:700;font-size:18px}.l{display:block;color:#b4b4bd;margin:4px 0 10px}.go{color:#8f8fff;font-weight:600}
.skool{margin-top:34px;background:#1d1d42;border:1px solid #3a3a8a;border-radius:16px;padding:20px 18px;text-align:center}
.skool p{margin:0 0 14px;color:#d6d6e6}.btn{display:inline-block;background:#5b5bf0;color:#fff;text-decoration:none;font-weight:700;border-radius:10px;padding:12px 22px}`;

export function resourcesHtml(src) {
  const s = Object.hasOwn(SUFFIX, src) ? src : '';
  const skool = new URL('https://www.skool.com/jonmac/about');
  skool.searchParams.set('utm_source', SKOOL_SOURCE[s] || 'web');
  skool.searchParams.set('utm_medium', 'resources');
  skool.searchParams.set('utm_campaign', s || 'resources');
  // The button goes through jonmac.ai/skool (click logged on the web piece 'skool'), which keeps these tags: same Skool URL.
  const items = GUIDES.map((g) => `<a class="item" href="https://jonmac.ai/${g.word}${SUFFIX[s] || ''}">
<span class="word">${g.word.toUpperCase()}</span><span class="t">${g.title}</span><span class="l">${g.line}</span><span class="go">Grab the free guide</span></a>`).join('\n');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Free AI guides - Jon Mac</title><meta name="description" content="All the free AI guides from Jon Mac's reels, plus AI Income Lab, his Skool community.">
<style>
${CSS}
</style></head><body><main>
<h1>Jon Mac</h1>
<p class="sub">So if you commented a word on one of my reels, your free guide is right here. Every guide, all in one spot.</p>
<h2>Free guides</h2>
${items}
<section class="skool"><p>And if you want more, come hang out in AI Income Lab. It's my Skool community, and I share everything I'm building with AI in there.</p>
<a class="btn" href="/skool${skool.search.replace(/&/g, '&amp;')}">Join AI Income Lab</a></section>
</main></body></html>`;
}

export function resourcesPage(request) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  const src = (new URL(request.url).searchParams.get('src') || '').toLowerCase();
  return new Response(request.method === 'HEAD' ? null : resourcesHtml(src), { headers: HEAD });
}

// jonmac.ai/resources/viral (t_992e682a338240d7): the VIRAL reel's guide, word for word (fixtures/viral-guide.md). Its button goes
// through the tracked /skool (src/skool.js skoolHome): the click is a tr_clicks row on the web piece 'skool' whose referrer is
// jonmac.ai/resources/viral, and Skool gets this guide's own UTM tags. Not in GUIDES: there is no jonmac.ai/viral short link.
const VIRAL_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Find out why a video went viral with Claude Code</title><meta name="description" content="Give Claude Code a video link. It pulls the video, measures the cuts, grabs a frame from every shot, scores the hook, maps the pacing and writes why it worked.">
<style>
${CSS}
main.g{max-width:680px}.g h1{line-height:1.2;margin:0 0 14px}.g h2{margin:32px 0 12px}.g p,.g li{font-size:17px}.g ol{padding-left:24px}.g li{margin:0 0 8px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#18181d;border:1px solid #2a2a31;border-radius:14px;padding:16px 18px;margin:0 0 12px;font:15px/1.5 ui-monospace,Consolas,monospace}
button{background:#2b2b6b;color:#c9c9ff;border:0;border-radius:10px;padding:10px 18px;font:inherit;font-weight:700;cursor:pointer}[role=status]{margin-left:12px}
</style></head><body><main class="g">
<h1>Find out why a video went viral with Claude Code</h1>
<p>Give Claude Code a video link. It pulls the video, measures the cuts, grabs a frame from every shot, scores the hook, maps the pacing and writes why it worked.</p>
<h2>How to run it</h2>
<ol>
<li>Open Claude Code in an empty folder.</li>
<li>Paste the prompt below and put your video link on the first line.</li>
<li>If it asks to install a tool, read what it is and say yes if you're happy with it.</li>
</ol>
<h2>The prompt</h2>
<pre>Break down why this video went viral: PASTE_LINK

1. Download the video into this folder with yt-dlp. If yt-dlp or ffmpeg is missing, ask me before you install it.
2. Find every hard cut with ffmpeg scene detection. Tell me the number of cuts, the typical (median) shot length and the cuts per minute.
3. Save one frame from every shot, put them on a contact sheet and look at it.
4. Look closely at the first 10 seconds. Score the hook out of 10 and be honest about why.
5. Compare the cuts per minute in the first, middle and last third.
6. Write three reasons it worked and three things I can use in my own video.

Only say what you can see or measure. If you did not check something, say so.</pre>
<button type="button" onclick="const b=this,p=document.querySelector('pre'),s=b.nextElementSibling;(async function(){try{await navigator.clipboard.writeText(p.textContent);b.textContent='Copied';s.textContent=''}catch{getSelection().selectAllChildren(p);b.textContent='Copy';s.textContent='Press Ctrl+C or Cmd+C, or hold the text and tap Copy'}})()">Copy</button><span role="status"></span>
<h2>What I got on Gangnam Style</h2>
<p>120 hard cuts, a typical shot of 1.5 seconds and a 6 out of 10 for the hook. Your numbers can differ a bit depending on how the cuts are detected.</p>
<section class="skool"><p>Join my community to get my skills, prompts, templates and more</p>
<a class="btn" href="/skool?utm_source=instagram&amp;utm_medium=resources&amp;utm_campaign=viral-guide">Join AI Income Lab</a></section>
</main></body></html>`;

export function viralGuidePage(request) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  return new Response(request.method === 'HEAD' ? null : VIRAL_HTML, { headers: HEAD });
}

// jonmac.ai/resources/addons (ADDONS DM, reel remake-2): the five add-ons from the ADDONS reel, one line each, taken only from that
// reel's script and claims. Same tracked /skool button as the VIRAL guide, with its own utm_campaign. Not in GUIDES (no short link).
export const ADDONS = [
  { name: 'Claude Mem', url: 'https://github.com/thedotmack/claude-mem', line: "It saves notes on what Claude does, so next time you open the project Claude gets that context back and you're not starting from zero." },
  { name: 'Find Skills', url: 'https://github.com/vercel-labs/skills', line: 'Describe the job you need done, and it looks through an open skills directory, shows you what fits and can install your pick.' },
  { name: 'MarkItDown, from Microsoft', url: 'https://github.com/microsoft/markitdown', line: "It converts PowerPoint, Excel and Word files to Markdown, which is plain text Claude can read, and it's light on tokens." },
  { name: 'Claude Code Setup, built by Anthropic', url: 'https://github.com/anthropics/claude-plugins-official/tree/main/plugins/claude-code-setup', line: 'It looks over your codebase and suggests hooks, skills and subagents that suit it.' },
  { name: 'Agent Skills, by Addy Osmani', url: 'https://github.com/addyosmani/agent-skills', line: "It gives Claude a working engineer's process, so you plan, build, test, review and ship." },
];
const ADDONS_SUB = 'So if you commented ADDONS on my reel, here are the five add-ons that make Claude Code more useful. Tap any one to open it on GitHub.';
const ADDONS_HTML = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>5 Claude Code add-ons</title><meta name="description" content="${ADDONS_SUB}">
<style>
${CSS}
</style></head><body><main>
<h1>5 Claude Code add-ons</h1>
<p class="sub">${ADDONS_SUB}</p>
${ADDONS.map((a, i) => `<a class="item" href="${a.url}"><span class="word">${i + 1}</span><span class="t">${a.name}</span><span class="l">${a.line}</span><span class="go">Open on GitHub</span></a>`).join('\n')}
<section class="skool"><p>Join my community to get my skills, prompts, templates and more</p>
<a class="btn" href="/skool?utm_source=instagram&amp;utm_medium=resources&amp;utm_campaign=addons">Join AI Income Lab</a></section>
</main></body></html>`;

export function addonsPage(request) {
  if (!['GET', 'HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  return new Response(request.method === 'HEAD' ? null : ADDONS_HTML, { headers: HEAD });
}

// Schema check for one free guide (content/guides/*.json, card t_8595ac15ec2d46bf). Returns an error string, or null when valid.
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,59}$/;
const WORD_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const str = (x, max) => typeof x === 'string' && x.trim().length > 0 && x.length <= max;
export function validateGuide(g) {
  if (!g || typeof g !== 'object') return 'not an object';
  if (!SLUG_RE.test(g.slug || '')) return 'bad slug';
  if (['viral', 'addons'].includes(g.slug)) return 'slug taken by an old /resources page';
  if (!Array.isArray(g.words) || g.words.some((w) => !WORD_RE.test(String(w)))) return 'words must be lowercase words';
  if (!str(g.category, 40)) return 'missing category';
  if (!str(g.title, 140)) return 'missing title';
  if (!str(g.description, 400)) return 'missing description';
  if (!(Number.isFinite(g.readMinutes) && g.readMinutes > 0 && g.readMinutes < 120)) return 'bad readMinutes';
  if (!str(g.tldr, 1200)) return 'missing tldr';
  if (!Array.isArray(g.sections) || !g.sections.length || g.sections.length > 40) return 'sections must be a non-empty list';
  for (const [i, s] of g.sections.entries()) {
    if (!str(s?.heading, 160)) return `section ${i + 1}: missing heading`;
    if (typeof s.body !== 'string' || s.body.length > 20000) return `section ${i + 1}: bad body`;
    if (s.code !== undefined && !(s.code && typeof s.code.text === 'string' && s.code.text.length <= 20000 && (s.code.label === undefined || typeof s.code.label === 'string'))) return `section ${i + 1}: bad code`;
  }
  if (g.shortLink !== undefined && !WORD_RE.test(String(g.shortLink))) return 'shortLink must be one lowercase word';
  if (/—/.test(JSON.stringify(g))) return 'em dash in copy';
  return null;
}

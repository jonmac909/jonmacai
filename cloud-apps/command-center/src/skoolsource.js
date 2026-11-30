// Skool's "Joined from" (t_ba3f6a651f894329): the members page carries it as member.metadata.attrComp ("external",
// "skool", "direct") and attrSrcComp (a host such as "youtube.com", or a Skool place such as "discovery_search_group_link").
// Stored raw in tr_skool_members.joined_from as "<attrComp>:<attrSrcComp>". A sale with no click, email or answer match
// takes its platform from it, always labelled an estimate: Skool names the site, never the video.
import { PLATFORM_LABEL } from './trackv2.js';

export function joinedFromRaw(md) {
  const comp = String(md?.attrComp || '').trim().toLowerCase().slice(0, 40);
  const src = String(md?.attrSrcComp || '').trim().toLowerCase().slice(0, 120);
  return comp || src ? `${comp}:${src}` : null;
}

const HOSTS = [[/(^|\.)(youtube\.com|youtu\.be)$/, 'yt'], [/(^|\.)instagram\.com$/, 'ig'], [/(^|\.)tiktok\.com$/, 'tt'],
  [/(^|\.)(x\.com|twitter\.com|t\.co)$/, 'x'], [/(^|\.)(linkedin\.com|lnkd\.in)$/, 'li'], [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, 'fb'],
  [/(^|\.)threads\.(net|com)$/, 'th']];
const host = (s) => String(s || '').replace(/^[a-z]+:\/\//, '').split(/[/?#]/)[0].replace(/^www\./, '');

// { code: tr_platforms code or null, label } for a stored joined_from, or null when Skool gave nothing.
export function joinedFrom(raw) {
  if (!raw) return null;
  const i = raw.indexOf(':');
  const comp = i < 0 ? raw : raw.slice(0, i), src = i < 0 ? '' : raw.slice(i + 1);
  const h = host(src);
  const hit = HOSTS.find(([re]) => re.test(h));
  if (hit) return { code: hit[1], label: PLATFORM_LABEL[hit[1]] };
  if (comp === 'skool') return { code: null, label: 'Skool network' };
  if (comp === 'direct') return { code: null, label: 'Direct' };
  if (/(^|\.)google\./.test(h)) return { code: null, label: 'Google' };
  return h ? { code: null, label: h } : comp ? { code: null, label: comp } : null;
}

// /track group (src/skool.js PLATFORMS) to its tr_platforms code.
export const GROUP_CODE = { youtube: 'yt', instagram: 'ig', tiktok: 'tt', x: 'x', linkedin: 'li', facebook: 'fb' };

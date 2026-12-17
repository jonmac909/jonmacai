// Copy for the jonmac.ai/free-<word> emails (card t_a7c0ca69a1a64e77; Jon's voice, from the 12-17 funnel brief, no price).
// Email 0 goes out at sign-up with the prompt + checklist; days 1-7 one a day (src/freeseq.js). The community is
// "AI Agents Lab" only. Every Skool link is the tracked https://jonmac.ai/<word>?p=email<N> (302s to Skool), never a bare
// skool.com link. Footer: business + postal address + why + one-click unsubscribe, as the 7-day Skool sequence.
import { esc } from './site.js';
import { POSTAL_ADDRESS } from './skoolmail.js';

export const COMMUNITY = 'AI Agents Lab';
export const LINK_ORIGIN = 'https://jonmac.ai';
export const freeLink = (word, day) => `${LINK_ORIGIN}/${encodeURIComponent(word)}?p=email${day}`;

// Day 4 names what is inside the Lab. Elle still confirms the Lab names: change only this line when she does.
export const DAY4_BODY = 'Numbered Labs from Start to Scale. Agent builds, skill files, prompt packs, real examples from my own channels. New stuff every time I post a video.';

// {topic} is filled in. paras: the body; cta: the button text (and the plain-text link label).
export const FREE_EMAILS = [
  { subject: 'Your {topic} starter prompt + checklist', cta: `Get the full files in ${COMMUNITY}`,
    paras: ['Here it is. Copy the prompt below into Claude, then work down the checklist.'],
    after: [`This is the starter version. The exact agents, skill files and full prompts I used in the video are inside ${COMMUNITY}:`] },
  { subject: 'Did the {topic} prompt work?', cta: `See what's inside ${COMMUNITY}`,
    paras: [`Quick check-in. Did you run the starter prompt yet? If it got you 80% there, the last 20% is the skill files. That's what I put inside ${COMMUNITY}.`] },
  { subject: "The part I didn't show in the video", cta: 'Grab the full setup',
    paras: [`Every video I make is cut down. The full setup, the files, the prompts I tweak between takes, all of it lives in ${COMMUNITY}. Grab it here:`] },
  { subject: '1,100+ people building agents with me', cta: `Join ${COMMUNITY}`,
    paras: [`Over 1,100 people are inside ${COMMUNITY} building the same stuff you just watched. Ask questions, get unstuck, copy what works.`] },
  { subject: "What's inside (no fluff)", cta: `Look inside ${COMMUNITY}`, paras: [DAY4_BODY] },
  { subject: 'Stop rebuilding from scratch', cta: 'Get the exact files',
    paras: ['Most people spend a weekend rebuilding what I already built. Skip that. The exact files are waiting for you.'] },
  { subject: 'Quick question', cta: `My files in ${COMMUNITY}`,
    paras: [`What are you trying to build with AI right now? Hit reply and tell me. And if you want my files for it, they're in ${COMMUNITY}:`] },
  { subject: 'Last one from me on this', cta: `See you inside ${COMMUNITY}`,
    paras: [`This is the last email in this series. If you want the exact agents, skill files and prompts from the video, ${COMMUNITY} is where they live. See you inside.`] },
];
export const FREE_LAST_DAY = FREE_EMAILS.length - 1; // 7

const fill = (s, topic) => String(s).replace(/\{topic\}/g, topic);
const para = (p) => `<p style="margin:0 0 16px">${String(p).split('\n').map(esc).join('<br>')}</p>`;

// One email: { subject, text, html, link }. content = { word, topic, prompt, checklist[] } (checklist only used by email 0).
export function renderFreeEmail(day, { word, topic = '', prompt = '', checklist = [], unsubUrl, business }) {
  const e = FREE_EMAILS[day];
  if (!e) throw new Error(`No free email for day ${day}`);
  const t = String(topic || 'AI').trim();
  const link = freeLink(word, day);
  const paras = e.paras.map((p) => fill(p, t));
  const steps = day === 0 ? (Array.isArray(checklist) ? checklist : []).map(String) : [];
  const after = (e.after || []).map((p) => fill(p, t));
  const why = `You're getting this because you asked for the free ${t} starter on jonmac.ai/free-${word}.`;
  const text = [
    ...paras,
    ...(day === 0 ? [`THE PROMPT\n\n${prompt}`, `THE CHECKLIST\n\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`] : []),
    ...after, `${e.cta}: ${link}`, 'Jon', '--', `${business}\n${POSTAL_ADDRESS}`, why, `Unsubscribe in one click: ${unsubUrl}`,
  ].join('\n\n');
  const block = day === 0
    ? `<p style="margin:0 0 6px;font-weight:bold">The prompt</p>
<pre style="white-space:pre-wrap;word-wrap:break-word;margin:0 0 18px;padding:14px;background:#f4f6fa;border-radius:8px;font-family:Menlo,Consolas,monospace;font-size:14px;line-height:1.5">${esc(prompt)}</pre>
<p style="margin:0 0 6px;font-weight:bold">The checklist</p>
<ol style="margin:0 0 18px;padding-left:22px">${steps.map((s) => `<li style="margin:0 0 6px">${esc(s)}</li>`).join('')}</ol>`
    : '';
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#ffffff">
<div style="max-width:560px;margin:0 auto;padding:24px 16px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.55;color:#1f1f1f">
${paras.map(para).join('\n')}
${block}${after.map(para).join('\n')}
<p style="margin:0 0 20px"><a href="${esc(link)}" style="display:inline-block;background:#f8d481;color:#202124;text-decoration:none;font-weight:bold;padding:12px 18px;border-radius:8px">${esc(e.cta)}</a></p>
<p style="margin:0 0 16px">Jon</p>
<hr style="border:0;border-top:1px solid #dddddd;margin:28px 0 12px">
<p style="margin:0 0 8px;font-size:12px;line-height:1.5;color:#6b6b6b">${esc(business)}<br>${esc(POSTAL_ADDRESS)}</p>
<p style="margin:0;font-size:12px;line-height:1.5;color:#6b6b6b">${esc(why)} <a href="${esc(unsubUrl)}" style="color:#6b6b6b">Unsubscribe in one click</a>.</p>
</div></body></html>`;
  return { subject: fill(e.subject, t), text, html, link };
}

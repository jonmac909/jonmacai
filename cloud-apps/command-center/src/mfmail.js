// Which Resend account and sender a MacFrames email goes out on.
// One Resend account (Jon 2026-12-12, card t_9a7a472fe4bb43bf): every email goes out on RESEND_API_KEY, the jon@thejonmac.com
// account that Viral View uses. The partners@ account key RESEND_API_KEY_MACFRAMES is never sent with any more.
// The MacFrames senders below (MF_LEAD for leads, MF_FROM for notes to Jon) stay switched on by the var MF_SENDER = 'on'
// (wrangler.jsonc) or, as before, by the RESEND_API_KEY_MACFRAMES secret existing; it only picks the sender now, never the key.
// Both From domains (thejonmac.com, mail.macframes.io) must be verified on the jon@ account before this goes live.
// With neither set every MacFrames path behaves as before the MacFrames account: RESEND_API_KEY and the sender it used.
// 'mf:' provider ids and 'resend mf ...' errors still mark mail sent with the MacFrames senders (the delivery poll skips them).
// MF_FROM: notes to Jon (alerts, forwarded replies) on the MacFrames account, so Jon never gets mail "from himself".
export const MF_FROM = 'Jon Mac <jon@mail.macframes.io>';
export const MF_REPLY_TO = 'jon@macframes.io';
// Lead-facing emails on the MacFrames account (Email 1, Email 2, moved email, reminders, setter "booked" email), Jon
// 2026-12-12: From his warmed-up Google Workspace address; reply-to both that Gmail (where he answers) and jon@macframes.io
// (the Worker reads it: a "yes" confirms the lead; handleInboundEmail does not forward a reply Jon already got directly).
// Needs thejonmac.com verified on the MacFrames Resend account. Revert to the old sender with this one line:
//   export const MF_LEAD = { from: MF_FROM, replyTo: MF_REPLY_TO };
export const MF_LEAD = { from: 'Jon Mac <jon@thejonmac.com>', replyTo: ['jon@thejonmac.com', MF_REPLY_TO] };
// The follow-up sender on the shared account (b2b_followup.js re-exports these).
export const DEFAULT_FROM = 'Jon Mac <jon@replies.jonmac.ai>';
export const DEFAULT_REPLY_TO = 'jon@macframes.io';
// provider_id prefix for emails sent on the MacFrames account (b2b_followup): tells the delivery poll to skip them.
export const MF_ID_PREFIX = 'mf:';

const addrOf = (s) => (/<([^>]+)>/.exec(String(s || '')) || [null, String(s || '')])[1].trim().toLowerCase();
// Senders the MacFrames account may use: its own domain (mail.macframes.io) and Jon's Google Workspace (thejonmac.com).
const isMfDomain = (from) => /@mail\.macframes\.io$/.test(addrOf(from));
export const isMfSender = (from) => isMfDomain(from) || /@thejonmac\.com$/.test(addrOf(from));

// cfg: b2b_config values (FOLLOWUP_FROM, FOLLOWUP_REPLY_TO). legacy: what this path sent on the shared account; omitted
// fields mean the follow-up defaults (FOLLOWUP_FROM || DEFAULT_FROM, FOLLOWUP_REPLY_TO || DEFAULT_REPLY_TO).
// opts.internal: a note to Jon (alert, forwarded reply). On the MacFrames account it stays on mail.macframes.io (a
// FOLLOWUP_FROM on that domain still applies); everything else goes to a lead and uses MF_LEAD (FOLLOWUP_FROM on either
// sender domain overrides the From, FOLLOWUP_REPLY_TO the reply-to). The legacy path ignores opts.
// Returns { key, from, replyTo, account: 'mf' | 'shared' }. key is null when no key is set. replyTo may be an array.
export const mfSenders = (env) => env?.MF_SENDER === 'on' || !!env?.RESEND_API_KEY_MACFRAMES;
export function mfMail(env, cfg = {}, legacy = {}, opts = {}) {
  if (mfSenders(env)) {
    const key = env.RESEND_API_KEY || null; // the jon@ account, never RESEND_API_KEY_MACFRAMES
    if (opts.internal) {
      return { key, from: isMfDomain(cfg.FOLLOWUP_FROM) ? String(cfg.FOLLOWUP_FROM) : MF_FROM, replyTo: null, account: 'mf' };
    }
    return {
      key,
      from: isMfSender(cfg.FOLLOWUP_FROM) ? String(cfg.FOLLOWUP_FROM) : MF_LEAD.from,
      replyTo: cfg.FOLLOWUP_REPLY_TO || MF_LEAD.replyTo,
      account: 'mf',
    };
  }
  return {
    key: env?.RESEND_API_KEY || null,
    from: legacy.from !== undefined ? legacy.from : (cfg.FOLLOWUP_FROM || DEFAULT_FROM),
    replyTo: legacy.replyTo !== undefined ? legacy.replyTo : (cfg.FOLLOWUP_REPLY_TO || DEFAULT_REPLY_TO),
    account: 'shared',
  };
}

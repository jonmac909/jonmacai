// Live GPU Monitor web page (jonmac.ai/monitor). GPU1's pusher (D:\gpu-monitor\monitor_push.py) posts the latest
// sample of GPU1 and GPU2 every ~3 s; the GpuMonitor Durable Object keeps only the latest one per machine.
// The page polls /monitor/api/data with a dashboard session. A machine whose last sample is older than
// STALE_MS shows "offline since <last seen>". The worker alone decides live/offline (its own clock) and formats
// every time in Kelowna time (pacific(): UTC-7 all year from Nov 2026); the page only displays what it gets.
import { readSession, timingSafeEqualString } from './auth.js';
import { pacific } from './channels.js';

export const MONITOR = '/monitor';
export const STALE_MS = 30 * 1000; // pusher sends every ~3 s; a push can take up to 8 s plus GPU2's 1.5 s read
export const MAX_PUSH_BYTES = 64 * 1024;
export const MACHINES = ['gpu1', 'gpu2'];
// Qwen Local on/off switch: the page stores one pending command, GPU1's pusher gets it in the push answer and
// either acks it (ack = id) or reports the wanted end state ('on'/'off') in a later push. A command still pending
// after 10 minutes expires: same as CMD_MAX_AGE_S = 600 in GPU1's qwen_switch.py, which ignores older commands.
export const QWEN_CMD_TTL_MS = 10 * 60 * 1000;
export const QWEN_STATES = ['off', 'starting', 'on', 'stopping'];
export const QWEN_ACTIONS = ['on', 'off'];
// GPU1 switches (card t_958c1ccef5db415e): Muse Local works exactly like Qwen Local (same auth, pending window, ack).
// GPU1's pusher refuses one On while the other model is on: one RTX 5090.
export const SWITCHES = ['qwen', 'muse'];
// Qwen on Jon's MacBook Pro (llama-server, LaunchAgent com.jonmac.warmind-llama). The page stores what Jon wants
// (desired on/off). The Mac's switch script (~/warmind/qwen-switch.sh, every 10 s) reads it with its own device secret
// MBP_QWEN_SECRET (never the GPU1 push secret), applies one of two fixed actions and reports what it sees (actual).
export const MBP_DESIRED = ['on', 'off'];
export const MBP_ACTUAL = ['on', 'off', 'starting', 'error'];
export const MBP_STALE_MS = 45 * 1000; // the Mac reports every 10 s; 45 s covers a slow run (8 s curl timeouts)
export const MBP_STUCK_MS = 5 * 60 * 1000; // a change the Mac has not finished after 5 minutes shows as an error
export const MAX_MBP_BYTES = 1024;
const MBP_PERSIST_MS = 20 * 1000; // stored report lags at most 20 s, inside MBP_STALE_MS, so a cold start never flashes offline
// Memory holds the live sample and exact last-seen; storage is only read on a cold start (deploy or eviction).
// Persisting every 10 s keeps a cold-start copy well inside STALE_MS, so a restart never flashes a live machine offline.
const PERSIST_MS = 10 * 1000;
const NO_STORE = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...NO_STORE } });
const text = (body, status) => new Response(body, { status, headers: { 'Content-Type': 'text/plain', ...NO_STORE } });

// Shape a pushed sample to known fields only: numbers stay numbers, strings are capped, nothing else is kept.
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v, n = 120) => (typeof v === 'string' ? v.slice(0, n) : '');
const arr = (v, n) => (Array.isArray(v) ? v.slice(0, n) : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
// Second line of defence after the pusher's own scrub: no path, link, address, token or process id is kept.
const SCRUB = [
  [/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, '[link]'],
  [/\b[A-Za-z]:[\\/][^\s,;)\]]*/g, '[path]'],
  [/\\\\[^\s,;)\]]+/g, '[path]'],
  [/(?<![\w.])~?\/(?:[\w.~-]+\/)+[\w.~-]*/g, '[path]'],
  [/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, '[addr]'],
  [/\bBearer\s+\S+/gi, 'Bearer [hidden]'],
  [/\b(token|secret|password|passwd|api[_-]?key|access[_-]?key|auth)\s*[:=]\s*\S+/gi, '$1=[hidden]'],
  [/\b[A-Za-z0-9_-]{32,}\b/g, '[hidden]'],
  [/\bpids?\s*[:=#]?\s*\d+/gi, 'pid'],
];
export function scrub(v, n = 120) {
  let t = str(v, 4 * n);
  for (const [re, to] of SCRUB) t = t.replace(re, to);
  return t.trim().slice(0, n);
}
// Per machine the running tasks, split into GPU and CPU: friendly name, CPU %, GPU memory, start time (seconds).
// GPU1's Qwen Local state, or null when the pusher sends none (older pushers). VRAM comes as bytes (vram, the
// pusher's shape) or MiB (vram_mb) and is kept as bytes. note (or error) may hold a failure text, so it is scrubbed.
// ack is a command id (uuid), so it is kept with str(), not scrub() (scrub hides 32+ character tokens).
export function shapeQwen(q) {
  if (!q || typeof q !== 'object' || Array.isArray(q) || !QWEN_STATES.includes(q.state)) return null;
  const bytes = num(q.vram) ?? (num(q.vram_mb) === null ? null : q.vram_mb * 1048576);
  return {
    state: q.state,
    vram: bytes === null ? null : Math.max(0, Math.round(bytes)),
    ack: typeof q.ack === 'string' && q.ack ? str(q.ack, 64) : null,
    note: scrub(typeof q.note === 'string' && q.note ? q.note : q.error, 200) || null,
  };
}
// The push answer's command: want is what the pusher reads, action is the same value (first contract).
const cmdOut = (c, now) => ({ id: c.id, want: c.action, action: c.action, age_s: Math.max(0, Math.floor((now - c.at) / 1000)) });
const task = (t) => ({ name: scrub(obj(t).name, 80), cpu: num(obj(t).cpu), vram: num(obj(t).vram), started: num(obj(t).started) });
export function shapeSample(s) {
  s = obj(s);
  const g = obj(s.gpu);
  const h = obj(s.host);
  const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, num(o[k])]));
  return {
    gpu: {
      name: scrub(g.name, 80), driver: str(g.driver, 40),
      ...pick(g, ['util', 'mem_util', 'vram_used', 'vram_total', 'temp', 'power_w', 'power_limit_w', 'fan', 'core_mhz', 'mem_mhz', 'encoder', 'decoder']),
    },
    host: pick(h, ['cpu', 'ram_used', 'ram_total', 'ram_pct']),
    disks: arr(s.disks, 12).map((d) => ({ label: str(obj(d).label, 12), free: num(obj(d).free), total: num(obj(d).total) })),
    tasks: { gpu: arr(obj(s.tasks).gpu, 10).map(task).filter((t) => t.name), cpu: arr(obj(s.tasks).cpu, 10).map(task).filter((t) => t.name) },
    processes: arr(s.processes, 10).map((p) => ({ name: scrub(obj(p).name, 60), type: scrub(obj(p).type, 12), vram: num(obj(p).vram) })),
    services: arr(s.services, 12).map((v) => ({ name: scrub(obj(v).name, 40), state: scrub(obj(v).state, 20) })),
    jobs: scrub(s.jobs, 400),
    queued: scrub(s.queued, 400),
    loaded: scrub(s.loaded, 200),
    sampled_at: num(s.sampled_at),
    qwen: shapeQwen(s.qwen),
    muse: shapeQwen(s.muse),
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// A moment as Kelowna text, e.g. { date: 'Nov 16', clock: '9:46:58 a.m.' }. Day and minute come from pacific();
// seconds are the same in every whole-hour zone.
export function kelownaTime(ms) {
  const { day, time } = pacific(ms);
  const [, mo, d] = day.split('-').map(Number);
  const [h, mi] = time.split(':');
  const sec = String(new Date(ms).getUTCSeconds()).padStart(2, '0');
  const clock = `${Number(h) % 12 || 12}:${mi}:${sec} ${Number(h) < 12 ? 'a.m.' : 'p.m.'}`;
  return { date: `${MONTHS[mo - 1]} ${d}`, clock, text: `${MONTHS[mo - 1]} ${d}, ${clock}` };
}

// Last time the machine was really seen: when its sample arrived, or when the sample was taken if that is older
// (a frozen GPU2 agent keeps handing the pusher the same old sample). sampled_at is in seconds.
export function lastSeen(entry) {
  const sampled = num(entry.sample?.sampled_at);
  return sampled ? Math.min(entry.received_at, sampled * 1000) : entry.received_at;
}

// Tasks get their Kelowna start time and how long they have run (the page never does time maths).
export function withTimes(sample, now) {
  if (!sample || !sample.tasks) return sample;
  const add = (t) => {
    if (!num(t.started)) return t;
    const mins = Math.max(0, Math.floor((now - t.started * 1000) / 60000));
    return { ...t, started_text: kelownaTime(t.started * 1000).clock, running_text: mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min` };
  };
  return { ...sample, tasks: { gpu: sample.tasks.gpu.map(add), cpu: sample.tasks.cpu.map(add) } };
}

// What the page gets: per machine the latest sample, or offline with the time it was last seen.
export function machineView(entry, now) {
  // 'waiting': no sample has ever arrived, so the page shows a neutral "Waiting for data", never Offline.
  if (!entry || !num(entry.received_at)) return { state: 'waiting', online: false, offline_since: null, offline_since_text: null, sample: null };
  const seen = lastSeen(entry);
  const online = now - seen <= STALE_MS;
  return {
    state: online ? 'live' : 'offline',
    online,
    last_seen: new Date(seen).toISOString(),
    age_s: Math.max(0, Math.round((now - seen) / 1000)),
    offline_since: online ? null : new Date(seen).toISOString(),
    offline_since_text: online ? null : kelownaTime(seen).text,
    sample: withTimes(entry.sample, now) || null,
  };
}

// What the page shows for the MacBook Pro Qwen card. The worker alone judges every state and time.
// state: on | off | starting | stopping | error | offline (no report for MBP_STALE_MS) | waiting (never reported).
// next = what the one button sends; pending = a change the Mac has not finished yet (button disabled).
export function mbpQwenView(rec, now) {
  const desired = MBP_DESIRED.includes(rec?.desired) ? rec.desired : null;
  const r = rec?.report;
  const view = { desired, actual: null, health: null, state: 'waiting', next: desired === 'on' ? 'off' : 'on', pending: false, online: false, offline_since_text: null, report_text: null, note: null };
  if (!r || !num(r.received_at)) return view;
  view.actual = r.actual;
  view.health = r.health;
  view.report_text = kelownaTime(r.received_at).clock;
  view.next = (desired || (r.actual === 'on' || r.actual === 'starting' ? 'on' : 'off')) === 'on' ? 'off' : 'on';
  if (now - r.received_at > MBP_STALE_MS) return { ...view, state: 'offline', offline_since_text: kelownaTime(r.received_at).text };
  view.online = true;
  let state = r.actual;
  if (desired === 'on' && r.actual === 'off') state = 'starting'; // the Mac starts it on its next run
  if (desired === 'off' && r.actual !== 'off') state = 'stopping';
  // Pending until the Mac first reports the wanted state after the press (reached_at); a later restart or crash
  // shows as Starting/Error with the button free, never as a stuck change.
  let pending = !!desired && !num(rec.reached_at) && state !== 'error';
  let note = null;
  if (pending && num(rec.desired_at) && now - rec.desired_at > MBP_STUCK_MS) {
    pending = false;
    state = 'error';
    note = desired === 'on' ? 'Did not turn on within 5 minutes' : 'Did not turn off within 5 minutes';
  } else if (state === 'error') note = 'The Qwen server stopped with an error on the Mac';
  return { ...view, state, pending, note };
}

// The Mac's report, shaped to known values only.
export function shapeMbpReport(b) {
  b = obj(b);
  if (!MBP_ACTUAL.includes(b.actual)) return null;
  return { actual: b.actual, health: b.health === 'ok' ? 'ok' : 'fail' };
}

export class GpuMonitor {
  constructor(ctx) {
    this.ctx = ctx;
    this.latest = {}; // machine -> {received_at, sample}
    this.persistedAt = {};
  }

  // MacBook Pro Qwen record: {desired, desired_at, report: {actual, health, received_at}}. Memory first, storage on a cold start.
  async mbp() {
    if (this.mbpRec === undefined) this.mbpRec = (await this.ctx.storage.get('mbp_qwen')) || {};
    return this.mbpRec;
  }

  async saveMbp(rec, now) {
    await this.ctx.storage.put('mbp_qwen', rec);
    this.mbpRec = rec;
    this.mbpPersistedAt = now;
  }

  async entry(m) {
    if (!this.latest[m]) {
      const saved = await this.ctx.storage.get(m);
      if (saved) this.latest[m] = saved;
    }
    return this.latest[m];
  }

  // The pending command of a GPU1 switch (qwen | muse), or null. An expired one is moved to '<k>_expired' so the page
  // can say so. Qwen's stays in this.cmd (as before), Muse's in this.museCmd.
  async swCmd(k, now) {
    const slot = k === 'qwen' ? 'cmd' : `${k}Cmd`;
    if (this[slot] === undefined) this[slot] = (await this.ctx.storage.get(`${k}_cmd`)) || null;
    if (this[slot] && now - this[slot].at > QWEN_CMD_TTL_MS) {
      await this.ctx.storage.put(`${k}_expired`, this[slot]);
      await this.ctx.storage.put(`${k}_cmd`, null);
      this[slot] = null;
    }
    return this[slot];
  }

  async setSwCmd(k, cmd) {
    await this.ctx.storage.put(`${k}_cmd`, cmd);
    this[k === 'qwen' ? 'cmd' : `${k}Cmd`] = cmd;
  }

  qwenCmd(now) { return this.swCmd('qwen', now); }
  setQwenCmd(cmd) { return this.setSwCmd('qwen', cmd); }

  // What the page shows for a switch card: GPU1's reported state (unknown while GPU1 is not live), VRAM in GB,
  // the pending command and whether the last one expired.
  async switchView(k, gpu1, now) {
    const pending = await this.swCmd(k, now);
    const q = gpu1 && gpu1.state === 'live' ? gpu1.sample?.[k] : null;
    const expired = !pending && !!(await this.ctx.storage.get(`${k}_expired`));
    return {
      state: q ? q.state : 'unknown',
      vram_gb: q && num(q.vram) !== null ? Math.round(q.vram / 1e8) / 10 : null,
      note: q ? q.note : null,
      pending: pending ? { id: pending.id, action: pending.action } : null,
      expired,
    };
  }

  qwenView(gpu1, now) { return this.switchView('qwen', gpu1, now); }

  async fetch(request) {
    const url = new URL(request.url);
    const now = Date.now();
    const sw = url.pathname.slice(1);
    if (SWITCHES.includes(sw) && request.method === 'POST') {
      const { action } = await request.json();
      const cmd = { id: crypto.randomUUID(), action, at: now };
      await this.setSwCmd(sw, cmd);
      await this.ctx.storage.put(`${sw}_expired`, null);
      return json({ ok: true, cmd: { id: cmd.id, action: cmd.action } });
    }
    if (url.pathname === '/mbp-qwen' && request.method === 'POST') {
      const { desired } = await request.json();
      await this.saveMbp({ ...(await this.mbp()), desired, desired_at: now, reached_at: null }, now);
      return json({ ok: true, mbp_qwen: mbpQwenView(this.mbpRec, now) });
    }
    if (url.pathname === '/mbp-qwen/device') {
      const rec = await this.mbp();
      if (request.method === 'POST') {
        const report = { ...(await request.json()), received_at: now };
        const old = rec.report;
        const reached = MBP_DESIRED.includes(rec.desired) && !num(rec.reached_at) && report.actual === rec.desired;
        const next = { ...rec, report, ...(reached ? { reached_at: now } : {}) };
        // Saved when the state changes or every MBP_PERSIST_MS; memory always holds the exact last report.
        if (reached || !old || old.actual !== report.actual || old.health !== report.health || !this.mbpPersistedAt || now - this.mbpPersistedAt >= MBP_PERSIST_MS) await this.saveMbp(next, now);
        else this.mbpRec = next;
      }
      return json({ desired: MBP_DESIRED.includes(this.mbpRec.desired) ? this.mbpRec.desired : null });
    }
    if (url.pathname === '/push' && request.method === 'POST') {
      const body = await request.json();
      for (const m of MACHINES) {
        if (!body[m]) continue;
        this.latest[m] = { received_at: now, sample: body[m] };
        if (!this.persistedAt[m] || now - this.persistedAt[m] >= PERSIST_MS) {
          await this.ctx.storage.put(m, this.latest[m]);
          this.persistedAt[m] = now; // only after the save worked, so a failed put is retried on the next push
        }
      }
      const out = { ok: true };
      for (const k of SWITCHES) {
        let cmd = await this.swCmd(k, now);
        const q = body.gpu1?.[k];
        // Done when acked, or when GPU1 reports the wanted end state in a push that arrived after the press.
        if (cmd && q && (q.ack === cmd.id || (q.state === cmd.action && now >= cmd.at))) {
          await this.setSwCmd(k, null);
          cmd = null;
        }
        out[`${k}_cmd`] = cmd ? cmdOut(cmd, now) : null;
      }
      return json(out);
    }
    if (url.pathname === '/data' && request.method === 'GET') {
      const machines = {};
      for (const m of MACHINES) machines[m] = machineView(await this.entry(m), now);
      const qwen = await this.qwenView(machines.gpu1, now);
      const muse = await this.switchView('muse', machines.gpu1, now);
      const mbp_qwen = mbpQwenView(await this.mbp(), now);
      return json({ now: new Date(now).toISOString(), updated_text: `Updated ${kelownaTime(now).clock} (Kelowna)`, stale_after_s: STALE_MS / 1000, machines, qwen, muse, mbp_qwen });
    }
    return text('Not found', 404);
  }
}

function stub(env) {
  return env.GPU_MONITOR.get(env.GPU_MONITOR.idFromName('monitor'));
}

async function push(request, env) {
  const secret = env.MONITOR_PUSH_SECRET || '';
  const auth = request.headers.get('Authorization') || '';
  if (secret.length < 32 || !timingSafeEqualString(auth, `Bearer ${secret}`)) return text('Unauthorized', 401);
  if (request.method !== 'POST') return text('Method not allowed', 405);
  if (Number(request.headers.get('Content-Length') || 0) > MAX_PUSH_BYTES) return text('Too large', 413);
  const raw = await request.text();
  if (raw.length > MAX_PUSH_BYTES) return text('Too large', 413);
  let body;
  try { body = JSON.parse(raw); } catch { return text('Bad JSON', 400); }
  body = obj(body);
  const keys = Object.keys(body);
  if (!keys.length || keys.some((k) => !MACHINES.includes(k))) return text('Unknown machine', 400);
  const clean = Object.fromEntries(keys.map((k) => [k, shapeSample(body[k])]));
  if (!env.GPU_MONITOR) return text('Monitor is not set up', 503);
  return stub(env).fetch(new Request('https://monitor/push', { method: 'POST', body: JSON.stringify(clean) }));
}

async function data(request, env) {
  if (!(await readSession(request, env))) return text('Sign in', 401);
  if (request.method !== 'GET') return text('Method not allowed', 405);
  if (!env.GPU_MONITOR) return text('Monitor is not set up', 503);
  return stub(env).fetch(new Request('https://monitor/data'));
}

// The page's Qwen and Muse On/Off buttons: same dashboard session as the page and /api/data, plus a same-origin check.
// The push secret never reaches the browser.
async function qwen(request, env, sw = 'qwen') {
  if (!(await readSession(request, env))) return text('Sign in', 401);
  if (request.method !== 'POST') return text('Method not allowed', 405);
  if (request.headers.get('Origin') !== new URL(request.url).origin) return text('Forbidden', 403);
  let body;
  try { body = obj(JSON.parse(await request.text())); } catch { return text('Bad JSON', 400); }
  if (!QWEN_ACTIONS.includes(body.action)) return text('Unknown action', 400);
  if (!env.GPU_MONITOR) return text('Monitor is not set up', 503);
  return stub(env).fetch(new Request(`https://monitor/${sw}`, { method: 'POST', body: JSON.stringify({ action: body.action }) }));
}

// The page's MacBook Pro Qwen button: same session and same-origin check as the GPU1 switch. Only on/off is stored.
async function mbpDesired(request, env) {
  if (!(await readSession(request, env))) return text('Sign in', 401);
  if (request.method !== 'POST') return text('Method not allowed', 405);
  if (request.headers.get('Origin') !== new URL(request.url).origin) return text('Forbidden', 403);
  let body;
  try { body = obj(JSON.parse(await request.text())); } catch { return text('Bad JSON', 400); }
  if (!MBP_DESIRED.includes(body.desired)) return text('Unknown value', 400);
  if (!env.GPU_MONITOR) return text('Monitor is not set up', 503);
  return stub(env).fetch(new Request('https://monitor/mbp-qwen', { method: 'POST', body: JSON.stringify({ desired: body.desired }) }));
}

// The Mac's switch script: GET = what Jon wants; POST = its report (answered with what Jon wants). Own device secret.
async function mbpDevice(request, env) {
  const secret = env.MBP_QWEN_SECRET || '';
  const auth = request.headers.get('Authorization') || '';
  if (secret.length < 32 || !timingSafeEqualString(auth, `Bearer ${secret}`)) return text('Unauthorized', 401);
  if (request.method !== 'GET' && request.method !== 'POST') return text('Method not allowed', 405);
  let init = { method: 'GET' };
  if (request.method === 'POST') {
    if (Number(request.headers.get('Content-Length') || 0) > MAX_MBP_BYTES) return text('Too large', 413);
    const raw = await request.text();
    if (raw.length > MAX_MBP_BYTES) return text('Too large', 413);
    let body;
    try { body = JSON.parse(raw); } catch { return text('Bad JSON', 400); }
    const report = shapeMbpReport(body);
    if (!report) return text('Unknown state', 400);
    init = { method: 'POST', body: JSON.stringify(report) };
  }
  if (!env.GPU_MONITOR) return text('Monitor is not set up', 503);
  return stub(env).fetch(new Request('https://monitor/mbp-qwen/device', init));
}

// Read-only summary for the pusher's own watchdog and for checks without a browser: per machine only live/offline,
// last seen and age (no samples). Same bearer secret as the push, so it is never open to the public.
async function status(request, env) {
  const secret = env.MONITOR_PUSH_SECRET || '';
  const auth = request.headers.get('Authorization') || '';
  if (secret.length < 32 || !timingSafeEqualString(auth, `Bearer ${secret}`)) return text('Unauthorized', 401);
  if (request.method !== 'GET') return text('Method not allowed', 405);
  if (!env.GPU_MONITOR) return text('Monitor is not set up', 503);
  const res = await stub(env).fetch(new Request('https://monitor/data'));
  const full = await res.json();
  const machines = Object.fromEntries(Object.entries(full.machines || {}).map(([m, v]) => [m, {
    state: v.state, online: v.online, last_seen: v.last_seen || null, age_s: v.age_s ?? null,
  }]));
  return json({ now: full.now, stale_after_s: full.stale_after_s, machines });
}

// Everything under /monitor. `asset(request, env, path)` is the worker's static-file helper.
export async function handleMonitor(request, env, asset) {
  const url = new URL(request.url);
  const path = url.pathname.slice(MONITOR.length);
  if (path === '') {
    url.pathname = `${MONITOR}/`;
    return new Response(null, { status: 308, headers: { Location: url.toString(), ...NO_STORE } });
  }
  if (path === '/api/push') return push(request, env);
  if (path === '/api/data') return data(request, env);
  if (path === '/api/status') return status(request, env);
  if (path === '/api/qwen') return qwen(request, env);
  if (path === '/api/muse') return qwen(request, env, 'muse');
  if (path === '/api/mbp-qwen') return mbpDesired(request, env);
  if (path === '/api/mbp-qwen/device') return mbpDevice(request, env);
  if (request.method !== 'GET' && request.method !== 'HEAD') return text('Not found', 404);
  if (path === '/' || path === '/index.html') {
    const page = (await readSession(request, env)) ? '/monitor/index.html' : '/login.html';
    const res = await asset(request, env, page);
    const headers = new Headers(res.headers);
    headers.set('Cache-Control', 'private, no-store');
    return new Response(res.body, { status: res.status, headers });
  }
  // The sign-in page's stylesheets (relative links), and nothing else.
  if (path === '/css/tokens.css' || path === '/css/components.css') return asset(request, env, path);
  return text('Not found', 404);
}

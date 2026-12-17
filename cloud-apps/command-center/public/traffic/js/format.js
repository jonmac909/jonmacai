// Callix / traffic formats, shared by the UI and the tests (TDD section 13; F83).

// Relative time (F83): "just now", "Ns ago", "Nm ago", "Nh ago", "Nd ago".
export function relTime(thenMs, nowMs = Date.now()) {
  const s = Math.max(0, Math.floor((nowMs - thenMs) / 1000));
  if (s < 5) return 'just now';
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

// Money (TST-06): $342,100.00 -> "$342.1K", 11.00 -> "$11", 1,250,000 -> "$1.3M"; cents only under $10 when not whole.
export function money(v) {
  const n = Number(v) || 0, sign = n < 0 ? '-' : '', a = Math.abs(n);
  const trim = (x) => x.toFixed(1).replace(/\.0$/, '');
  if (a >= 1e9) return `${sign}$${trim(a / 1e9)}B`;
  if (a >= 1e6) return `${sign}$${trim(a / 1e6)}M`;
  if (a >= 1e3) return `${sign}$${trim(a / 1e3)}K`;
  if (Number.isInteger(a) || a >= 10) return `${sign}$${Math.round(a)}`;
  return `${sign}$${a.toFixed(2)}`;
}

// ROAS (TST-06): 0.5 -> "0.5x", 3 -> "3x", 2.345 -> "2.35x".
export function roas(v) {
  const n = Number(v) || 0;
  return `${String(Math.round(n * 100) / 100)}x`;
}

export const initial = (name) => (String(name || '?').trim()[0] || '?').toUpperCase();

// Callix / traffic: days and times. Every day boundary is America/Vancouver (TDD section 12), DST included.
export const TZ = 'America/Vancouver';

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

// YYYY-MM-DD in Vancouver for an epoch-ms time (TST-02).
export function dayLocal(ms) {
  return dayFmt.format(new Date(ms));
}

// Hours in a Vancouver day (23 on the spring-forward day, 25 on the fall-back day).
export function hoursInDay(day) {
  const startOf = (d) => {
    // first ms whose dayLocal is d: search from 12:00 UTC the day before (Vancouver is UTC-7/-8)
    let lo = Date.parse(`${d}T00:00:00Z`), hi = lo + 12 * 3600e3;
    while (hi - lo > 1000) { const mid = Math.floor((lo + hi) / 2); if (dayLocal(mid) < d) lo = mid; else hi = mid; }
    return hi;
  };
  const next = new Date(Date.parse(`${day}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
  return Math.round((startOf(next) - startOf(day)) / 3600e3);
}

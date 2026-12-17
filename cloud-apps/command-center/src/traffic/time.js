// Callix / traffic: days and times (plus the shared table check). Every day boundary is America/Vancouver (TDD section 12), DST included.
export const TZ = 'America/Vancouver';

const dayFmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

// YYYY-MM-DD in Vancouver for an epoch-ms time (TST-02).
export function dayLocal(ms) {
  return dayFmt.format(new Date(ms));
}

// YYYY-MM-DD plus n days (calendar days, no time zone).
export const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

// First ms of a Vancouver day (00:00 PST or PDT): search from 00:00 UTC that day (Vancouver is UTC-7/-8).
export function dayStart(day) {
  let lo = Date.parse(`${day}T00:00:00Z`), hi = lo + 12 * 3600e3;
  while (hi - lo > 1) { const mid = Math.floor((lo + hi) / 2); if (dayLocal(mid) < day) lo = mid; else hi = mid; }
  return hi;
}

// Hours in a Vancouver day (23 on the spring-forward day, 25 on the fall-back day).
export function hoursInDay(day) {
  return Math.round((dayStart(addDays(day, 1)) - dayStart(day)) / 3600e3);
}

// D1 / SQLite: does the table exist (parts that ship in later migrations check first).
export async function hasTable(db, name) {
  return !!(await db.prepare("SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?").bind(name).first());
}

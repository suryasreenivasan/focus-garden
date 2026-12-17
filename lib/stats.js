// Pure functions that turn the session history into numbers for the popup and garden page.

const pad = (n) => String(n).padStart(2, '0');

/** Local calendar day, e.g. "2026-12-16". */
export function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Day key `offset` days away from `ts` (negative = earlier). Uses local noon to dodge DST edges. */
export function shiftDay(ts, offset) {
  const d = new Date(ts);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d.getTime();
}

export function computeStats(history, now = Date.now()) {
  const byDay = new Map();
  let totalMinutes = 0;
  let grown = 0;
  let wilted = 0;

  for (const s of history) {
    const key = dayKey(s.endedAt);
    const day = byDay.get(key) || { sessions: 0, minutes: 0, wilted: 0 };
    if (s.status === 'grown') {
      day.sessions += 1;
      day.minutes += s.minutes;
      totalMinutes += s.minutes;
      grown += 1;
    } else {
      day.wilted += 1;
      wilted += 1;
    }
    byDay.set(key, day);
  }

  const hasGrowth = (key) => (byDay.get(key)?.sessions || 0) > 0;

  // Current streak: consecutive days with at least one grown plant, ending today
  // (or yesterday, so the streak is not "lost" before you have studied today).
  let streak = 0;
  let cursor = hasGrowth(dayKey(now)) ? 0 : -1;
  while (hasGrowth(dayKey(shiftDay(now, cursor)))) {
    streak += 1;
    cursor -= 1;
  }

  // Best streak ever.
  const days = [...byDay.keys()].filter(hasGrowth).sort();
  let best = 0;
  let run = 0;
  let prev = null;
  for (const key of days) {
    const ts = new Date(`${key}T12:00:00`).getTime();
    run = prev !== null && dayKey(shiftDay(prev, 1)) === key ? run + 1 : 1;
    best = Math.max(best, run);
    prev = ts;
  }

  const today = byDay.get(dayKey(now)) || { sessions: 0, minutes: 0, wilted: 0 };
  return { byDay, totalMinutes, grown, wilted, streak, bestStreak: best, today };
}

/** The last `n` days (oldest first) with their totals, for the bar chart. */
export function lastDays(byDay, n, now = Date.now()) {
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const ts = shiftDay(now, -i);
    const key = dayKey(ts);
    out.push({ key, ts, ...(byDay.get(key) || { sessions: 0, minutes: 0, wilted: 0 }) });
  }
  return out;
}

export function formatMinutes(min) {
  min = Math.round(min);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function formatClock(ms) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** "12 minutes left" style phrase for screen readers. */
export function spokenTimeLeft(ms) {
  const min = Math.ceil(Math.max(0, ms) / 60000);
  return min <= 1 ? 'Less than a minute left' : `${min} minutes left`;
}

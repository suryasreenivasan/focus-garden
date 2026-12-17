// Shared storage helpers. Everything Focus Garden knows lives in chrome.storage.local
// on this computer: there is no server, account or analytics of any kind.

export const DEFAULT_BLOCKLIST = [
  'youtube.com',
  'tiktok.com',
  'instagram.com',
  'reddit.com',
  'x.com',
  'twitter.com',
  'facebook.com',
  'netflix.com',
  'twitch.tv',
];

export const DEFAULT_SETTINGS = {
  focusMinutes: 25,
  breakMinutes: 5,
  longBreakMinutes: 15,
  longBreakEvery: 4,
  autoStartBreak: false,
  blocklist: DEFAULT_BLOCKLIST,
};

export const PRESETS = [
  { id: 'sprint', label: 'Sprint', focus: 15, break: 3 },
  { id: 'classic', label: 'Classic', focus: 25, break: 5 },
  { id: 'deep', label: 'Deep', focus: 50, break: 10 },
];

export const LIMITS = { minFocus: 1, maxFocus: 180, minBreak: 1, maxBreak: 60 };

/**
 * Storage layout:
 *   settings   : DEFAULT_SETTINGS shape
 *   session    : null | { id, kind: 'focus'|'break', minutes, startedAt, endsAt, species, seed }
 *   history    : [{ id, species, seed, startedAt, endedAt, minutes, focusedMinutes, status: 'grown'|'wilted' }]
 *   cycle      : number of focus sessions finished since the last long break
 *   lastResult : null | { status: 'grown'|'wilted'|'breakOver', id?, nextBreak?, at }
 */
export async function loadAll() {
  const data = await chrome.storage.local.get(['settings', 'session', 'history', 'cycle', 'lastResult']);
  return {
    settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) },
    session: data.session || null,
    history: Array.isArray(data.history) ? data.history : [],
    cycle: data.cycle || 0,
    lastResult: data.lastResult || null,
  };
}

export async function saveSettings(patch) {
  const { settings } = await loadAll();
  const next = { ...settings, ...patch };
  await chrome.storage.local.set({ settings: next });
  return next;
}

/** Turn whatever the user typed ("https://www.YouTube.com/watch?v=1") into a bare domain. */
export function normalizeDomain(input) {
  let s = String(input || '').trim().toLowerCase();
  s = s.replace(/^[a-z]+:\/\//, '');
  s = s.split(/[/?#]/)[0];
  s = s.replace(/:\d+$/, '');
  s = s.replace(/^www\./, '');
  s = s.replace(/\.$/, '');
  if (!/^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(s)) return null;
  return s;
}

/** Host-permission patterns that cover a domain and all of its subdomains. */
export function originsFor(domain) {
  return [`*://*.${domain}/*`];
}

export function sendMessage(msg) {
  return chrome.runtime.sendMessage(msg);
}

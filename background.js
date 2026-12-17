// Focus Garden service worker: owns the timer, the site blocking and the history.
// Pages talk to it with chrome.runtime.sendMessage and read state from chrome.storage.

import { loadAll, originsFor } from './lib/store.js';
import { randomPlant, speciesName } from './lib/plants.js';

const ALARM_END = 'phase-end';
const ALARM_TICK = 'badge-tick';
const BLOCKED_PAGE = chrome.runtime.getURL('blocked.html');

// ---------- lifecycle ----------

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  const { settings } = await loadAll();
  await chrome.storage.local.set({ settings }); // write defaults on first run
  await reconcile();
  if (reason === 'install') chrome.tabs.create({ url: 'garden.html#welcome' });
});

chrome.runtime.onStartup.addListener(reconcile);

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === ALARM_END) await finishPhase();
  else if (alarm.name === ALARM_TICK) await updateBadge();
});

// If the block list changes mid-session, rebuild the rules straight away.
chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local' || !changes.settings) return;
  const before = changes.settings.oldValue?.blocklist || [];
  const after = changes.settings.newValue?.blocklist || [];
  if (before.join() === after.join()) return;
  const { session } = await loadAll();
  if (session?.kind === 'focus') await applyBlocking(session);
});

// Granting the host permission for a site upgrades its rule from "block" to the friendly page.
chrome.permissions.onAdded.addListener(async () => {
  const { session } = await loadAll();
  if (session?.kind === 'focus') await applyBlocking(session);
});

/** Bring rules, alarms and badge in line with what storage says (after a restart or update). */
async function reconcile() {
  const { session } = await loadAll();
  if (session && Date.now() >= session.endsAt) {
    await finishPhase();
    return;
  }
  await applyBlocking(session);
  if (session) {
    chrome.alarms.create(ALARM_END, { when: session.endsAt });
    chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });
  } else {
    await chrome.alarms.clearAll();
  }
  await updateBadge();
}

// ---------- messages from the popup / pages ----------

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const handlers = { start, giveUp, dismissResult };
  const fn = handlers[msg?.type];
  if (!fn) return false;
  fn(msg)
    .then((result) => sendResponse({ ok: true, result }))
    .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
  return true; // keep the channel open for the async reply
});

async function start({ kind = 'focus', minutes }) {
  const { session } = await loadAll();
  if (session) throw new Error('A session is already running.');
  minutes = Math.round(Number(minutes));
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 180) throw new Error('Pick between 1 and 180 minutes.');
  await startPhase(kind === 'break' ? 'break' : 'focus', minutes);
}

async function startPhase(kind, minutes) {
  const now = Date.now();
  const next = {
    id: `${now.toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    kind,
    minutes,
    startedAt: now,
    endsAt: now + minutes * 60_000,
    ...(kind === 'focus' ? randomPlant() : {}),
  };
  await chrome.storage.local.set({ session: next, lastResult: null });
  chrome.alarms.create(ALARM_END, { when: next.endsAt });
  chrome.alarms.create(ALARM_TICK, { periodInMinutes: 1 });
  await applyBlocking(next);
  await updateBadge();
  return next;
}

/** Stop the current phase early. Giving up on focus wilts the plant; ending a break is free. */
async function giveUp() {
  const { session, history } = await loadAll();
  if (!session) return null;
  const now = Date.now();
  let lastResult = { status: 'breakOver', at: now };
  if (session.kind === 'focus') {
    history.push({
      id: session.id,
      species: session.species,
      seed: session.seed,
      startedAt: session.startedAt,
      endedAt: now,
      minutes: session.minutes,
      focusedMinutes: Math.round((now - session.startedAt) / 60_000),
      status: 'wilted',
    });
    lastResult = { status: 'wilted', id: session.id, at: now };
  }
  await chrome.storage.local.set({ session: null, history, lastResult });
  await endPhaseCleanup();
  return lastResult;
}

async function dismissResult() {
  await chrome.storage.local.set({ lastResult: null });
}

/** Called when the timer runs out (alarm) or on startup if it ran out while Chrome was closed. */
async function finishPhase() {
  const { session, history, settings, cycle } = await loadAll();
  if (!session) {
    await endPhaseCleanup();
    return;
  }
  const now = Date.now();
  if (session.kind === 'focus') {
    history.push({
      id: session.id,
      species: session.species,
      seed: session.seed,
      startedAt: session.startedAt,
      endedAt: Math.min(now, session.endsAt),
      minutes: session.minutes,
      focusedMinutes: session.minutes,
      status: 'grown',
    });
    const nextCycle = cycle + 1;
    const long = nextCycle % settings.longBreakEvery === 0;
    const nextBreak = long ? settings.longBreakMinutes : settings.breakMinutes;
    await chrome.storage.local.set({
      session: null,
      history,
      cycle: long ? 0 : nextCycle,
      lastResult: { status: 'grown', id: session.id, nextBreak, long, at: now },
    });
    await endPhaseCleanup();
    notify(
      `Your ${speciesName(session.species).toLowerCase()} has grown!`,
      `${session.minutes} minutes of focus done. Time for a ${nextBreak}-minute ${long ? 'long ' : ''}break.`,
    );
    if (settings.autoStartBreak) await startPhase('break', nextBreak);
  } else {
    await chrome.storage.local.set({ session: null, lastResult: { status: 'breakOver', at: now } });
    await endPhaseCleanup();
    notify('Break is over', 'Ready to grow another plant?');
  }
}

async function endPhaseCleanup() {
  await chrome.alarms.clearAll();
  await applyBlocking(null);
  await updateBadge();
}

// ---------- blocking ----------

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Session rules (cleared automatically if Chrome restarts, then rebuilt by reconcile()).
 * For sites the user has granted access to, the request is redirected to our blocked page.
 * Without that permission Chrome only lets us cancel the request, so those get a plain block.
 */
async function applyBlocking(session) {
  const existing = await chrome.declarativeNetRequest.getSessionRules();
  const removeRuleIds = existing.map((r) => r.id);
  const addRules = [];
  const redirected = [];

  if (session?.kind === 'focus') {
    const { settings } = await loadAll();
    let id = 1;
    for (const domain of settings.blocklist) {
      const granted = await chrome.permissions.contains({ origins: originsFor(domain) });
      if (granted) {
        redirected.push(domain);
        addRules.push({
          id: id++,
          priority: 1,
          action: { type: 'redirect', redirect: { regexSubstitution: `${BLOCKED_PAGE}#\\0` } },
          condition: {
            regexFilter: `^https?://([^/?#@]*\\.)?${escapeRe(domain)}([:/?#].*)?$`,
            resourceTypes: ['main_frame'],
          },
        });
      } else {
        addRules.push({
          id: id++,
          priority: 1,
          action: { type: 'block' },
          condition: { requestDomains: [domain], resourceTypes: ['main_frame'] },
        });
      }
    }
  }

  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds, addRules });

  // Tabs already sitting on a blocked site get reloaded so the block takes effect now.
  if (redirected.length) {
    const tabs = await chrome.tabs.query({ url: redirected.flatMap(originsFor) }).catch(() => []);
    for (const tab of tabs) chrome.tabs.reload(tab.id).catch(() => {});
  }
}

// ---------- badge & notifications ----------

async function updateBadge() {
  const { session } = await loadAll();
  if (!session) {
    await chrome.action.setBadgeText({ text: '' });
    await chrome.action.setTitle({ title: 'Focus Garden' });
    return;
  }
  const min = Math.max(0, Math.ceil((session.endsAt - Date.now()) / 60_000));
  await chrome.action.setBadgeText({ text: `${min}m` });
  await chrome.action.setBadgeBackgroundColor({ color: session.kind === 'focus' ? '#2f6b3a' : '#3a5f8a' });
  await chrome.action.setBadgeTextColor?.({ color: '#ffffff' });
  await chrome.action.setTitle({
    title: `Focus Garden: ${session.kind === 'focus' ? 'focusing' : 'on a break'}, ${min} min left`,
  });
}

function notify(title, message) {
  chrome.notifications.create({
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/icon-128.png'),
    title,
    message,
    priority: 1,
  });
}

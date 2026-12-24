// The moving helper.
//
// Up to version 1.7, people loaded Focus Garden from this folder. A browser ties an unpacked extension's
// data to the folder it was loaded from, so a new version in another folder started with an empty garden.
// Since 1.8 the game lives in extension/ and has an id of its own, which finds its garden from any folder.
//
// Whoever updates an older copy in place gets this helper in the old spot. It can still read the old
// garden, and hands it over as soon as the new copy is there. It never deletes anything by itself.
//
// Two things matter for the update to work, and they are easy to break:
// - This file keeps the name it had in 1.7. Now and then a browser starts it too early, and it only gets
//   over that under a name the old version knew. (See reviveBackground() in extension/lib/store.js)
// - It isn't a module, so it can't import anything. 1.7 had a module, and that's how the browser notices
//   the new file if you put it in and only restart. Otherwise it goes on running the old one.

const VERSION = '1.8.0'; // the same as in manifest.json
const GARDEN_ID = 'hlopmmjelmkpimagfbfohooapngpgaej'; // the game, see extension/lib/move.js
const PAGE = chrome.runtime.getURL('moving/move.html');
const OLD_PAGE = chrome.runtime.getURL('garden.html'); // the garden, up to version 1.7
const NAPPING = chrome.runtime.getURL('blocked.html'); // a website that was blocked then, with its address after a #
const PIECE = 3 * 1024 * 1024; // how much of a song fits into one message

let installed = false; // did the browser say that these files are new?

chrome.runtime.onInstalled.addListener(async ({ reason, previousVersion }) => {
  if (reason === 'chrome_update') return; // only the browser itself is new
  installed = true;
  // The same version again? Then it was probably "Load unpacked" with this folder, and not with the one inside it.
  // Unless we did that ourselves, which leaves a note.
  const { reopen } = await chrome.storage.local.get('reopen');
  await chrome.storage.local.remove('reopen');
  await chrome.storage.session.set({ sameFolder: previousVersion === VERSION && !reopen });
  await wakeUp(reopen || await napping());
  const { at } = await look();
  if (at !== 'moved') await openPage();
});

/** Every time the browser starts: does a garden still have to move? */
async function begin() {
  if ((await chrome.storage.session.get('awake')).awake) return;
  await chrome.storage.session.set({ awake: true });
  if ((await chrome.storage.local.get('ran')).ran === VERSION) {
    const { at, old } = await look();
    if (old && !['moved', 'kept'].includes(at)) await openPage();
    return;
  }
  // These files are new, so onInstalled comes any moment and does the rest. If it doesn't, you put them in and only
  // restarted the browser, and then the old script is still running as well. Loading everything properly ends that.
  await chrome.storage.local.set({ ran: VERSION });
  await new Promise((r) => setTimeout(r, 1000));
  if (installed) return;
  const { reopen = [] } = await chrome.storage.local.get('reopen');
  const tabs = await napping(); // it closes those, too (the same as loadAnew() in extension/lib/store.js)
  await chrome.storage.local.set({ reopen: [...tabs, ...reopen.filter((old) => !tabs.some((t) => t.url === old.url))] });
  chrome.runtime.reload();
}
// If the very first question fails, the browser was too early. Then the next tab you switch to starts this file again.
begin().catch(() => {});
chrome.tabs.onActivated.addListener(() => napping().then(wakeUp).catch(() => {}));
chrome.runtime.onStartup.addListener(() => {}); // so that it does start with the browser
chrome.alarms.onAlarm.addListener(() => look()); // the page asks every second, but it may be closed or asleep

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.type === 'version') sendResponse(VERSION);
  else if (msg?.type === 'look') look({ again: !!msg.again }).then(sendResponse);
  else if (msg?.type === 'showGarden') tell({ type: 'showGarden' }).then(() => sendResponse(true), () => sendResponse(false));
  else return false;
  return true;
});

// ---------- tabs ----------

/** Tabs that were napping when you updated, and the websites they belong to. */
async function napping() {
  const tabs = await chrome.tabs.query({ url: `${NAPPING}*` });
  return tabs.map(({ id, url }) => ({ id, url: url.slice(NAPPING.length + 1) })).filter(({ url }) => /^https?:\/\//i.test(url));
}

/** Nothing here blocks websites any more, so those tabs go back to where they were. If one got closed, it opens again. */
async function wakeUp(tabs) {
  for (const { id, url } of tabs) await chrome.tabs.update(id, { url }).catch(() => chrome.tabs.create({ url, active: false })).catch(() => {});
}

const find = async (page) => (await chrome.tabs.query({ url: `${page}*` }))[0];

/** Open our page or bring it to the front, one call at a time, so two reasons at once don't open it twice. */
let opening = Promise.resolve();
function openPage({ active = true } = {}) {
  opening = opening.then(async () => {
    let tab = await find(PAGE);
    if (!tab) {
      const old = await find(OLD_PAGE); // it doesn't work any more, so ours takes its place
      tab = await (old ? chrome.tabs.update(old.id, { url: PAGE, active }) : chrome.tabs.create({ url: PAGE, active }));
      for (let i = 0; i < 50 && !(await find(PAGE)); i++) await new Promise((r) => setTimeout(r, 100));
    }
    if (!active) return;
    await chrome.tabs.update(tab.id, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
  }).catch(() => {});
  return opening;
}

/** Say something to the new copy. Gives back undefined when it isn't there (yet), or doesn't answer. */
async function tell(msg) {
  const silence = new Promise((r) => setTimeout(r, msg.type === 'hello' ? 5000 : 30_000));
  const res = await Promise.race([chrome.runtime.sendMessage(GARDEN_ID, msg).catch(() => undefined), silence]);
  if (res && !res.ok) throw new Error(res.error);
  return res?.result;
}

// ---------- the move ----------

let looking = null;
let halfway = null; // what there is to tell while your music is still on its way

/** See how things stand and do the next part of the move, one look at a time. The page shows what comes back. */
async function look({ again = false } = {}) {
  if (again) await looking;
  else if (halfway) return halfway;
  looking ??= step(again)
    .catch((err) => ({ at: 'trouble', old: true, error: String(err?.message || err) }))
    .then(remember)
    .finally(() => { looking = null; });
  return looking;
}

/**
 * at: 'waiting' (the new copy isn't there yet), 'busy' (a flower is growing in it), 'asking' (it has a garden of its
 * own, so it asks you), 'kept' (you kept that one), 'music' (only your own songs are still on their way) or 'moved'.
 * Without an old garden there's nothing to move: 'found', or 'outdated' if the copy that's there is an older version.
 */
async function step(again) {
  const garden = await chrome.storage.local.get(null); // the game only takes what belongs to a garden
  const old = !!garden.settings; // every version saved its settings right away, so without them there never was a garden here
  const { sameFolder } = await chrome.storage.session.get('sameFolder');
  const now = { old, sameFolder, version: VERSION };
  const hello = await tell({ type: 'hello' });
  if (!hello) return { ...now, at: 'waiting' };
  if (!old) return { ...now, at: VERSION.localeCompare(hello.version, 'en', { numeric: true }) > 0 ? 'outdated' : 'found', theirs: hello.version };
  let { state } = hello;
  if (state === 'ready' || again) {
    const songs = (await songsHere()).length;
    const answer = await tell({ type: 'moveIn', data: garden, songs, again });
    if (!answer) return { ...now, at: 'waiting' };
    ({ state } = answer);
  }
  if (state !== 'moved') return { ...now, at: state };
  const lost = await moveSongs((there, of) => { halfway = { ...now, at: 'music', there, of }; }).finally(() => { halfway = null; });
  return { ...now, at: 'moved', lost };
}

/** Keep the badge and the alarm in line with what's left to do. */
async function remember(now) {
  const { at: before } = await chrome.storage.local.get('at');
  if (now.at !== before) await chrome.storage.local.set({ at: now.at });
  if (now.at === 'moved' && before !== 'moved') await openPage({ active: false }); // it has the button to remove this old copy
  const done = ['moved', 'kept', 'found'].includes(now.at);
  await chrome.action.setBadgeText({ text: done ? '' : '1' });
  await chrome.action.setBadgeBackgroundColor({ color: '#ff8fab' });
  if (done || !now.old) await chrome.alarms.clearAll();
  else if (!(await chrome.alarms.get('look'))) await chrome.alarms.create('look', { periodInMinutes: 0.5 });
  return now;
}

/** Music you added yourself, oldest first, the way version 1.7 and older kept it. */
const songsHere = () => new Promise((resolve, reject) => {
  const db = indexedDB.open('focus-garden-music', 1);
  db.onupgradeneeded = () => db.result.createObjectStore('tracks', { keyPath: 'id' }); // there never was any
  db.onerror = () => reject(db.error);
  db.onsuccess = () => {
    const all = db.result.transaction('tracks').objectStore('tracks').getAll();
    all.onerror = () => reject(all.error);
    all.onsuccess = () => resolve(all.result.sort((a, b) => a.addedAt - b.addedAt));
    db.result.close(); // as soon as that's done
  };
});

const base64 = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.split(',')[1] || '');
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

/**
 * Music you added yourself. Songs that made it over are remembered, so a second look only brings the rest.
 * Gives back the names of songs that wouldn't come along; the garden doesn't have to wait for those.
 */
async function moveSongs(progress) {
  const all = await songsHere();
  if (!all.length) return [];
  const { since } = await tell({ type: 'hello' });
  let { songs } = await chrome.storage.local.get('songs');
  if (songs?.since !== since) songs = { since, done: [], lost: [] }; // it moved in anew, for example after the new copy was removed and loaded again
  for (const track of all) {
    if (songs.done.includes(track.id)) continue;
    progress(songs.done.length, all.length);
    try {
      await moveSong(track);
    } catch (err) {
      await tell({ type: 'hello' }).then((there) => { if (!there) throw err; }); // the new copy is gone, so the rest has to wait
      songs.lost.push(track.name);
    }
    songs.done.push(track.id);
    await chrome.storage.local.set({ songs });
  }
  return songs.lost;
}

async function moveSong({ id, name, addedAt, blob }) {
  const of = Math.max(1, Math.ceil(blob.size / PIECE));
  for (let index = 0; index < of; index++) {
    const part = await base64(blob.slice(index * PIECE, (index + 1) * PIECE));
    if (!(await tell({ type: 'song', id, name, addedAt, mime: blob.type, index, of, part }))) throw new Error('The new copy went away.');
  }
}

// The user's own music files, kept in this extension's IndexedDB. They never leave the browser.

const DB_NAME = 'focus-garden-music';
const STORE = 'tracks';
export const MAX_TRACK_BYTES = 80 * 1024 * 1024;

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run(mode, fn) {
  return openDB().then((db) => new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const result = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(result?.result ?? result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  }));
}

/** All tracks, oldest first. Pass withBlobs=false to get just names and sizes. */
export async function listTracks(withBlobs = false) {
  const all = await run('readonly', (s) => s.getAll());
  return all
    .sort((a, b) => a.addedAt - b.addedAt)
    .map((t) => (withBlobs ? t : { id: t.id, name: t.name, size: t.size }));
}

export async function addTrack(file) {
  if (!file.type.startsWith('audio/')) throw new Error(`${file.name} isn't an audio file.`);
  if (file.size > MAX_TRACK_BYTES) throw new Error(`${file.name} is too big (the limit is 80 MB per file).`);
  const track = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    name: file.name.replace(/\.[a-z0-9]+$/i, ''),
    size: file.size,
    addedAt: Date.now(),
    blob: file,
  };
  await run('readwrite', (s) => s.put(track));
  return track.id;
}

/** Music that moves in from an older copy keeps its id, so it can't arrive twice. */
export function putTrack({ id, name, addedAt, blob }) {
  return run('readwrite', (s) => s.put({ id, name, size: blob.size, addedAt, blob }));
}

export function removeTrack(id) {
  return run('readwrite', (s) => s.delete(id));
}

export function clearTracks() {
  return run('readwrite', (s) => s.clear());
}

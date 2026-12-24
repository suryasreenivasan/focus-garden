// The page of the moving helper: it asks background.js every second how the move is going, and shows it.

import { savedFile, inWords, summary, GARDEN_KEYS } from '../extension/lib/move.js';
import { plantSVG, PLANT_DEFS } from '../extension/lib/plants.js';
import { squishySVG } from '../extension/lib/squishies.js';
import { dayKey } from '../extension/lib/stats.js';
import { reviveBackground } from '../extension/lib/store.js';
import { burst, esc } from '../extension/lib/ui.js';

const $ = (id) => document.getElementById(id);
document.body.insertAdjacentHTML('afterbegin', PLANT_DEFS); // colour filters for rare blooms

const garden = await chrome.storage.local.get(GARDEN_KEYS); // it doesn't change here any more
const what = garden.settings ? summary(garden) : null;

const BUTTONS = {
  show: ['Open my garden', 'btn-primary', showGarden],
  question: ['Show me the question', 'btn-primary', showGarden],
  play: ['Start playing', 'btn-primary', showGarden],
  again: ['Move it over after all', 'btn-secondary', () => look(true)],
  remove: ['Remove this old copy', 'btn-secondary', remove],
  removeHelper: ['Remove this helper', 'btn-secondary', remove],
  save: ['Save my garden to a file', 'btn-ghost', save],
};

const DEEPER = 'One folder deeper: open your Focus Garden folder first, then choose the one called "extension" inside it.';

/** What the page says at each point of the move. `packed` is "7 plants, 365 coins and 2 pets", or your settings. */
const SCENES = {
  waiting: ({ packed, growing }) => ({
    title: 'Your garden is ready to move!',
    lead: `Focus Garden has a new home. There it finds your garden from any folder, so updating gets much easier. <strong>${packed}</strong> are packed and move over by themselves. It only needs one thing from you:`,
    steps: 'It\'s in your Focus Garden folder, the one you just updated.',
    waiting: 'Waiting for the new Focus Garden. Your garden moves as soon as it\'s there.',
    buttons: ['save'],
    fine: `Your garden stays safe right here until then, even if you close this page. Just don't remove this old copy yet.${growing ? ' And your flower? It keeps growing.' : ''}`,
  }),
  folder: () => ({
    title: 'Almost! One folder deeper',
    lead: 'You chose the whole Focus Garden folder. The game itself is in the folder called <strong>extension</strong> inside it. Do it once more with that one:',
    steps: 'It\'s inside the folder you just chose.',
    waiting: 'Waiting for Focus Garden…',
    buttons: [],
    fine: 'Do you have a garden from before? It\'s still in the copy you had. Update that one instead, in the folder it\'s in, and your garden moves over.',
  }),
  outdated: ({ version, theirs }) => ({
    title: 'Almost! One folder deeper',
    lead: `This is Focus Garden ${version}, and you still have ${theirs}. The new version is in the folder called <strong>extension</strong>, inside the one you just chose. Load that one and you're up to date:`,
    steps: 'It\'s inside the folder you just chose.',
    waiting: `Waiting for version ${version}…`,
    buttons: [],
    fine: 'Your garden comes along by itself. There\'s nothing to delete.',
  }),
  found: () => ({
    title: 'That\'s the one!',
    lead: 'Focus Garden is ready. This was only the moving helper, and you don\'t need it.',
    buttons: ['play', 'removeHelper'],
    go: 'away',
  }),
  busy: ({ packed }) => ({
    title: 'A flower is growing over there',
    lead: `Your new garden is busy with a focus session. <strong>${packed}</strong> wait right here and ask again when it's over.`,
    waiting: 'Waiting for the flower to bloom…',
    buttons: ['show'],
  }),
  asking: ({ packed }) => ({
    title: 'Which garden do you want to keep?',
    lead: `The new Focus Garden has a garden of its own already, so it asks you before <strong>${packed}</strong> move in.`,
    buttons: ['question'],
    fine: 'Nothing gets lost: this garden stays here until you remove this old copy.',
  }),
  kept: ({ packed }) => ({
    title: 'Your new garden stays',
    lead: `You kept the garden in the new Focus Garden. The old one with <strong>${packed}</strong> is still here.`,
    buttons: ['show', 'again', 'remove'],
    fine: 'Removing this old copy also deletes the old garden.',
  }),
  music: ({ packed, there, of }) => ({
    title: 'Your music is on its way',
    lead: `<strong>${packed}</strong> are in their new home already. Now the songs you added follow: <strong>${there} of ${of}</strong> ${there === 1 ? 'is' : 'are'} there.`,
    waiting: 'Moving your music. Please leave this old copy here until it\'s done.',
    buttons: ['show'],
    go: 'away',
  }),
  moved: ({ packed, lost }) => ({
    title: 'All moved!',
    lead: `<strong>${packed}</strong> are in their new home. ${lost.length ? `Only ${lost.join(', ')} wouldn't come along, so add ${lost.length === 1 ? 'that song' : 'those songs'} again under Music. After that you don't need this old copy any more.` : 'You don\'t need this old copy any more.'}`,
    buttons: ['show', 'remove'],
    fine: 'Your browser asks once more before it removes anything. From now on you can update from any folder, and your garden will be there.',
    go: 'away',
  }),
  trouble: ({ error }) => ({
    title: 'That didn\'t work yet',
    lead: `The move stopped halfway, but your garden is still safe right here. (${error})`,
    waiting: 'Trying again…',
    buttons: ['save'],
  }),
};

let shown = '';

function render(now) {
  const { at, old, error, sameFolder, lost } = now;
  const name = at === 'waiting' && !old ? 'folder' : at;
  const key = JSON.stringify(now);
  if (!SCENES[name] || key === shown) return;
  const first = !shown;
  shown = key;
  const packed = what && !what.empty ? inWords(what) : 'Your settings';
  const scene = SCENES[name]({ ...now, packed, growing: what?.growing, error: esc(error || ''), lost: (lost || []).map((s) => `"${esc(s)}"`) });
  document.title = `${scene.title} · Focus Garden`;
  $('title').textContent = scene.title;
  $('lead').innerHTML = scene.lead;
  $('steps').hidden = !scene.steps;
  $('which-folder').textContent = sameFolder ? DEEPER : scene.steps || '';
  $('which-folder').className = sameFolder ? 'note' : 'soft';
  $('waiting').hidden = !scene.waiting;
  $('waiting-for').textContent = scene.waiting || '';
  $('fine').textContent = scene.fine || '';
  $('buttons').replaceChildren(...scene.buttons.map((id) => {
    const [text, tone, action] = BUTTONS[id];
    const button = Object.assign(document.createElement('button'), { type: 'button', className: `btn ${tone}`, textContent: text });
    button.addEventListener('click', action);
    return button;
  }));
  $('load').innerHTML = what ? what.latest.map(plantSVG).join('') + what.friends.map((id) => squishySVG(id)).join('') : '';
  if (scene.go && !first && $('road').dataset.go !== scene.go) burst($('party'));
  $('road').dataset.go = scene.go || 'wait';
}

let done = false; // nothing will change by itself any more
async function look(again = false) {
  const now = await chrome.runtime.sendMessage({ type: 'look', again }).catch(() => null);
  if (!now?.at) return;
  done = ['moved', 'kept', 'found'].includes(now.at);
  render(now);
}

function showGarden() {
  chrome.runtime.sendMessage({ type: 'showGarden' });
}

function remove() {
  // Straight from the click, or the browser won't show its question. Saying no is fine: everything stays.
  chrome.management.uninstallSelf({ showConfirmDialog: true }).catch(() => {});
}

/** The same file as "Download my data" in the settings, in case you'd rather move your garden by hand. */
function save() {
  const text = savedFile(garden, '1.7.0'); // it was made by 1.7 or older
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: `focus-garden-${dayKey(Date.now())}.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

$('open-extensions').addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://extensions/' }).catch(() => { $('by-hand').hidden = false; });
});

reviveBackground(4000);
look();
setTimeout(() => shown || render({ at: 'waiting', old: !!what }), 1500); // no answer yet, but this is most likely how things stand
setInterval(() => done || look(), 1000);
document.addEventListener('visibilitychange', () => document.hidden || look());

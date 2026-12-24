// Moving a garden in: loading a saved one, choosing between two gardens, and the welcome afterwards.
// What may come in is checked in lib/move.js; background.js puts it in place.

import { savedFile, readSaved, summary, inWords, GARDEN_KEYS } from '../lib/move.js';
import { sendMessage, VERSION } from '../lib/store.js';
import { plantSVG } from '../lib/plants.js';
import { squishySVG } from '../lib/squishies.js';
import { dayKey } from '../lib/stats.js';
import { esc } from '../lib/ui.js';

const $ = (id) => document.getElementById(id);

let hooks;
let state;
let fromGuide = false; // opened from the guide: closing it goes back there
let asked = false; // the question from an older copy has been shown on this page
let asking = false; // and it's still open
let greeted = 0; // and so has the welcome for the garden that arrived at this time

// ---------- pictures ----------

const yard = ({ latest, friends }) => (latest.map(plantSVG).join('') || '<p>Nothing planted yet</p>') + friends.map((id) => squishySVG(id)).join('');

function card({ title, what, about, button, tone, choice }) {
  return `<li><h3>${title}</h3><div class="yard" aria-hidden="true">${yard(what)}</div>
    <p class="what"><strong>${esc(inWords(what))}</strong>${about ? `<br><span class="small muted">${esc(about)}</span>` : ''}</p>
    <button type="button" class="btn ${tone}" data-choice="${choice}">${button}</button></li>`;
}

// ---------- loading a saved garden ----------

function showSteps(error = '') {
  $('load-title').textContent = 'Load a saved garden';
  $('load-choose').hidden = false;
  $('load-check').hidden = true;
  $('load-error').textContent = error;
  $('load-file').value = '';
}

/** Show what's about to move in, next to the garden it would replace. `pick` gets what you chose: 'in' or 'keep'. */
async function compare({ title, intro, next, what, about, button, pick }) {
  const here = summary(await chrome.storage.local.get(GARDEN_KEYS));
  $('load-title').textContent = title;
  $('load-intro').textContent = here.empty ? '' : intro;
  $('load-intro').hidden = here.empty;
  $('load-gardens').innerHTML = (here.empty ? '' : card({ title: 'Here right now', what: here, about: here.growing ? 'A flower is growing' : '', button: 'Keep this one', tone: 'btn-secondary', choice: 'keep' }))
    + card({ title: next, what, about, button, tone: 'btn-primary', choice: 'in' });
  $('load-note').textContent = here.empty ? '' : 'Not sure? You can switch back in Settings until you close your browser.';
  $('load-failed').textContent = '';
  $('load-choose').hidden = true;
  $('load-check').hidden = false;
  const buttons = [...$('load-gardens').querySelectorAll('[data-choice]')];
  buttons.forEach((b) => b.addEventListener('click', async () => {
    buttons.forEach((x) => { x.disabled = true; });
    await pick(b.dataset.choice);
    buttons.forEach((x) => { x.disabled = false; });
  }));
}

/** Ask the background to do something. If it can't, say why right there. */
async function tell(msg) {
  const res = await sendMessage(msg).catch((err) => ({ error: err.message }));
  if (res?.ok) return true;
  $('load-failed').textContent = res?.error || 'That didn\'t work. Please try again.';
  return false;
}

async function openFile(file) {
  if (!file) return;
  let saved;
  try {
    if (file.size > 10_000_000) throw new Error('That file is too big to be a saved garden.');
    saved = readSaved(await file.text(), VERSION);
  } catch (err) {
    showSteps(err.message);
    return;
  }
  const day = saved.savedAt && new Date(saved.savedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
  compare({
    title: 'Found your garden!',
    intro: 'You already have a garden here. Which one do you want to keep?',
    next: 'In the file',
    what: saved.summary,
    about: day ? `Saved on ${day}` : '',
    button: 'Move this one in',
    pick: async (choice) => {
      if (choice === 'keep') $('load').close();
      else await tell({ type: 'loadGarden', data: saved.data }); // the welcome takes over from here
    },
  });
}

/** An older copy wants to hand over its garden, but there is one here too. */
function askAboutOffer() {
  const { offer } = state;
  if (!offer) return;
  hooks.openPanel('load');
  asked = asking = true;
  compare({
    title: 'Your old garden is here!',
    intro: 'There are two gardens now. Which one do you want to keep?',
    next: 'Your old garden',
    what: summary(offer.data),
    about: 'From your older copy of Focus Garden',
    button: 'Move this one in',
    pick: async (choice) => {
      if (!(await tell({ type: 'answerOffer', yes: choice === 'in' })) || choice === 'in') return;
      $('load').close();
      hooks.toast('<span>This garden stays. Your old one is still safe in the older copy.</span>');
    },
  });
}

// ---------- the welcome ----------

function welcomeHome({ from, songs, at }) {
  greeted = at;
  const what = summary(state);
  $('arrived-yard').innerHTML = yard(what);
  const music = songs ? ` The ${songs === 1 ? 'song you added is' : `${songs} songs you added are`} coming too.` : '';
  $('arrived-what').innerHTML = `<strong>${what.empty ? 'Your settings' : esc(inWords(what))}</strong> moved in.${what.growing ? ' Your flower kept growing on the way.' : ''}${music}`;
  $('arrived-note').textContent = from === 'copy'
    ? 'You don\'t need the old copy any more. Its tab has a button to remove it.'
    : 'Music you added yourself isn\'t in the file, so add it again under Music. If your old copy is still in this browser, you can remove it on the extensions page: it\'s the one with the lower version number.';
  hooks.openPanel('arrived');
}

// ---------- on every change ----------

export function renderMoving(now, missingSites) {
  state = now;
  const empty = summary(state).empty;
  $('tour-move').hidden = !empty;
  $('swap-back').hidden = !state.otherGarden;
  $('arrived-perm').hidden = !missingSites;
  if (state.arrived && state.arrived.at !== greeted) welcomeHome(state.arrived);
  else if (state.offer && !asked) askAboutOffer();
  if (!state.offer) asked = false; // you may still change your mind, and then it's asked again
  // Already read or answered in another tab? Then it's done here too.
  if (!state.arrived && $('arrived').open) $('arrived').close();
  if (asking && !state.offer) $('load').close();
  if (state.updated) {
    chrome.storage.session.remove('updated');
    hooks.toast(`<span><strong>Focus Garden is up to date!</strong> This is version ${esc(VERSION)}${empty ? '' : ', and your garden is just how you left it'}.</span>`, 'level');
  }
}

export function initMoving(h) {
  hooks = h;
  $('version').textContent = VERSION;

  $('export').addEventListener('click', async () => {
    const blob = new Blob([savedFile(await chrome.storage.local.get(null), VERSION)], { type: 'application/json' });
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `focus-garden-${dayKey(Date.now())}.json` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });

  $('have-garden').addEventListener('click', () => {
    fromGuide = true;
    hooks.openPanel('load');
  });
  $('load-file').addEventListener('change', (e) => openFile(e.target.files[0]));
  $('load').addEventListener('close', () => {
    showSteps();
    if (fromGuide && !state.arrived) hooks.openPanel('welcome');
    fromGuide = asking = false;
  });

  $('arrived').addEventListener('close', () => chrome.storage.local.remove('arrived'));
  $('swap-back').addEventListener('click', async () => {
    const res = await sendMessage({ type: 'swapBack' });
    if (res?.ok) $('settings').close();
    hooks.toast(`<span>${res?.ok ? 'Your other garden is back. Settings can switch again until you close your browser.' : esc(res?.error || 'That didn\'t work.')}</span>`, res?.ok ? 'good' : 'bad');
  });

  // The older copy sent you here for its question, or one of your songs just arrived.
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.type === 'askAgain' && !$('load').open) askAboutOffer();
    if (msg?.type === 'songArrived') hooks.songArrived();
  });
}

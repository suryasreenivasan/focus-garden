import { loadAll } from '../lib/store.js';
import { plantSVG, speciesName } from '../lib/plants.js';
import { formatClock, spokenTimeLeft } from '../lib/stats.js';

const $ = (id) => document.getElementById(id);

// The blocking rule passes the page you tried to open after the "#".
const original = decodeURIComponent(location.hash.slice(1) || '');
let host = '';
try {
  host = new URL(original).hostname.replace(/^www\./, '');
} catch {
  host = '';
}

const TIPS = [
  'Tip: put your phone in another room. Out of sight really is out of mind.',
  'Tip: write down the distraction and look it up on your break.',
  'Tip: stuck? Do the smallest next step, like reading one paragraph.',
  'Tip: a glass of water helps you concentrate more than you think.',
  'Tip: try explaining what you just learned out loud, as if teaching a friend.',
];
$('tip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)];

let state = null;
let lastKey = '';
let lastMinute = null;
let restoring = false;

$('safe-remove').href = chrome.runtime.getURL('garden.html#remove');

// "Back to studying": if this tab fell asleep when you switched to it, it stays asleep and you go
// back to the tab you were on. If you just opened a blocked site, you go back a page instead.
$('back').addEventListener('click', async () => {
  const res = await chrome.runtime.sendMessage({ type: 'backToWork', canGoBack: history.length > 1 }).catch(() => null);
  if (res?.result === 'back' || !res?.ok) history.back();
});

function render() {
  const session = state?.session;
  const site = host || 'This site';
  if (session?.kind === 'focus') {
    const now = Date.now();
    const total = session.endsAt - session.startedAt;
    const left = Math.max(0, session.endsAt - now);
    const progress = Math.min(1, (now - session.startedAt) / total);
    const name = speciesName(session.species).toLowerCase();
    $('title').textContent = `Shh… ${site} is napping.`;
    $('lead').innerHTML = '';
    $('lead').append(
      'Your ',
      Object.assign(document.createElement('strong'), { textContent: name }),
      ` is ${Math.round(progress * 100)}% grown. Stay with it and it will bloom (and you'll earn coins)!`,
    );
    $('timer-box').hidden = false;
    $('timer').textContent = formatClock(left);
    const minute = Math.ceil(left / 60000);
    if (minute !== lastMinute) {
      lastMinute = minute;
      $('timer-sr').textContent = spokenTimeLeft(left);
      document.title = `${formatClock(left)} left · Focus Garden`;
    }
    const growth = Math.round(progress * 200) / 200;
    const key = `${session.id}-${growth}`;
    if (key !== lastKey) {
      lastKey = key;
      $('plant').innerHTML = plantSVG({
        species: session.species,
        seed: session.seed,
        pot: session.pot,
        growth,
        state: 'growing',
        label: `Your ${name}, ${Math.round(progress * 100)}% grown`,
      });
    }
  } else {
    // Focus is over: put this tab back where it was. (The background also does this for every
    // napping tab; this covers tabs that were asleep and only load now.)
    if (/^https?:\/\//i.test(original) && !restoring) {
      restoring = true;
      location.replace(original);
    }
    $('eyebrow').textContent = 'Session complete';
    const lastStatus = [...(state?.history || [])].reverse()[0]?.status;
    $('title').textContent = lastStatus === 'grown' ? 'Your plant bloomed. You are free!' : 'Focus session over.';
    $('lead').textContent = host ? `Focus time is over, so ${host} is unblocked again.` : 'Focus time is over.';
    $('timer-box').hidden = true;
    document.title = 'Focus Garden';
    if (!$('continue') && /^https?:/.test(original)) {
      const link = Object.assign(document.createElement('a'), {
        id: 'continue',
        className: 'btn btn-primary',
        href: original,
        textContent: `Continue to ${host}`,
      });
      $('actions').prepend(link);
      $('back').className = 'btn btn-secondary';
    }
    const last = [...(state?.history || [])].reverse()[0];
    const key = `done-${last?.id || 'none'}`;
    if (key !== lastKey) {
      lastKey = key;
      $('plant').innerHTML = last
        ? plantSVG({
            species: last.species,
            seed: last.seed,
            pot: last.pot,
            growth: last.status === 'wilted' ? 0.7 : 1,
            state: last.status,
            sparkle: true,
            label: `Your ${speciesName(last.species).toLowerCase()}`,
          })
        : '';
    }
  }
}

async function refresh() {
  state = await loadAll();
  render();
}

chrome.storage.onChanged.addListener((_c, area) => area === 'local' && refresh());
refresh();
setInterval(() => state && render(), 500);

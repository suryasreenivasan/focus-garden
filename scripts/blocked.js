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

$('back').addEventListener('click', async () => {
  if (history.length > 1) {
    history.back();
  } else {
    const tab = await chrome.tabs.getCurrent();
    if (tab) chrome.tabs.remove(tab.id);
  }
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
    $('title').textContent = `${site} can wait.`;
    $('lead').innerHTML = '';
    $('lead').append(
      'Your ',
      Object.assign(document.createElement('strong'), { textContent: name }),
      ` is ${Math.round(progress * 100)}% grown. Stay with it and it will bloom.`,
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
        growth,
        state: 'growing',
        label: `Your ${name}, ${Math.round(progress * 100)}% grown`,
      });
    }
  } else {
    // Session ended (or was stopped) while this tab was open: let them through.
    $('eyebrow').textContent = 'Session complete';
    $('title').textContent = 'Nice work. You are free!';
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
            growth: 1,
            state: last.status,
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

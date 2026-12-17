<p align="center"><img src="docs/logo.png" width="96" alt="Focus Garden logo: a sprout in a terracotta pot"></p>

<h1 align="center">Focus Garden</h1>

<p align="center">A Chrome extension that turns study sessions into a growing garden.<br>
Start a timer, distracting sites pause, and every session you finish grows a new plant.</p>

<p align="center">
  <img src="docs/screenshots/popup-focusing.png" width="260" alt="Popup during a focus session: a sunflower halfway grown inside a progress ring, 14 minutes left">
  &nbsp;
  <img src="docs/screenshots/blocked-page.png" width="520" alt="Blocked page: 'youtube.com can wait.' with the growing sunflower and the time left">
</p>

## Features

- **Focus timer** with Pomodoro presets (Sprint 15/3, Classic 25/5, Deep 50/10) or your own lengths, plus a long break every few sessions.
- **Distraction blocking** while you focus. Sites on your list (and their subdomains) are paused with Chrome's `declarativeNetRequest`. Instead of an error page you get a calm page that shows your plant and the time left. Breaks are never blocked.
- **A garden that grows.** Each finished session plants a daisy, tulip, sunflower, cactus or fern, each one a little different. Give up early and the plant wilts. It stays in your garden as a reminder.
- **Streaks and stats:** current and best streak, total focus time, and a 14-day chart of minutes or sessions per day.
- **Badge and notifications** show minutes left on the toolbar icon and tell you when a session or break ends.
- **Accessible:** works with the keyboard and screen readers (timer updates are announced once a minute), follows your light/dark setting, respects "reduce motion", and the chart has a data table for screen readers.
- **Private by design:** no accounts, no analytics, no network requests. See [Privacy](#privacy).

| Your garden | Settings | Dark mode |
| --- | --- | --- |
| <img src="docs/screenshots/garden.png" alt="Garden page with streak tiles and shelves of plants grouped by day"> | <img src="docs/screenshots/settings.png" alt="Settings: block list editor, timer lengths and data controls"> | <img src="docs/screenshots/garden-dark.png" alt="Garden page in dark mode"> |

| Ready | Plant wilted | On a break |
| --- | --- | --- |
| <img src="docs/screenshots/popup-idle.png" width="220" alt="Popup idle view with preset chips and a Start focusing button"> | <img src="docs/screenshots/popup-wilted.png" width="220" alt="Popup after giving up: a wilted plant"> | <img src="docs/screenshots/popup-break.png" width="220" alt="Popup during a break with a blue progress ring"> |

## Install (unpacked)

Focus Garden isn't on the Chrome Web Store yet. You can load it straight from this folder:

1. Download the code: **Code → Download ZIP** on GitHub (then unzip it), or `git clone` the repo.
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (top-right switch).
4. Click **Load unpacked** and choose the `focus-garden` folder (the one that contains `manifest.json`).
5. A welcome tab opens. Click **Allow for my block list** if you want the friendly blocked page (see below).
6. Pin it: click the puzzle-piece icon in the toolbar, then the pin next to Focus Garden.

It also works in Microsoft Edge (`edge://extensions`, same steps) and other Chromium browsers (Chrome 116 or newer).

## How to use it

1. Click the Focus Garden icon, pick a length and press **Start focusing**.
2. Study. If you open a blocked site you'll see how much time is left and how your plant is doing.
3. When the timer ends you get a notification, a new plant in your garden, and a break.
4. Open **My garden** to see your plants, streaks and chart, and to edit the block list and timer settings.

## Privacy

Focus Garden is a fully offline tool.

- **All data stays in your browser** in `chrome.storage.local`: your settings, block list and session history. You can download it as JSON or delete it from the Settings section at any time. Uninstalling the extension removes it.
- **No network requests.** No servers, accounts, analytics, ads, remote fonts or remote code.
- **It never reads your pages or browsing history.** Blocking uses Chrome's `declarativeNetRequest` rules, so Chrome does the matching itself and the extension never sees which pages you visit. The only time it looks at tabs is when a session starts: it reloads tabs that are already open on a blocked site (it can only see those sites, if you allowed them), so the block applies straight away.

### Permissions, and why

| Permission | Why it's needed |
| --- | --- |
| `storage` | Saves your settings and garden on this computer. |
| `alarms` | Ends the session on time, even when the popup is closed. |
| `declarativeNetRequest` | Pauses the sites on your list during focus sessions. |
| `notifications` | Tells you when a session or break is over. |
| *Optional:* access to **only the sites on your block list** | Lets Chrome send you to the friendly "this site can wait" page instead of its plain error page. It is requested site by site when you add it, and given back when you remove the site. If you say no, those sites are still blocked, just with Chrome's default page. |

## How it works

```
popup.html / garden.html / blocked.html     ← UI (plain HTML, CSS and ES modules, no build step)
        │  chrome.runtime.sendMessage({type: 'start' | 'giveUp' | 'dismissResult'})
        ▼
background.js (service worker)              ← timer, blocking rules, history
        │  chrome.alarms               → fires when a session ends
        │  declarativeNetRequest       → session rules, only while focusing
        ▼
chrome.storage.local                        ← single source of truth; pages re-render on change
```

- `lib/plants.js` draws every plant as SVG from its species, a random seed and how grown it is (0–1). The popup and the blocked page redraw it as the session goes on.
- `lib/stats.js` turns the history into streaks, totals and per-day numbers.
- Blocking uses session rules, which Chrome clears automatically on restart. On startup the worker rebuilds them from storage (or finishes a session whose time ran out while Chrome was closed), so a site can't end up blocked forever.

## Development

No build step and no dependencies. Edit the files, then press the reload icon on the extension's card in `chrome://extensions`.

- `dev/make_icons.py` redraws the toolbar icons (needs Python and Pillow).
- `dev/e2e_test.py` loads the extension in headless Microsoft Edge and clicks through the whole flow: start, blocking, the friendly page, giving up, a real 1-minute session finishing, breaks and settings. It uses only Python's standard library and takes about 2 minutes. Run `python dev/e2e_test.py real` to test the extension exactly as shipped, or `python dev/e2e_test.py granted shots` to test the friendly blocked page and re-take the screenshots in `docs/screenshots`.
- To debug the service worker, click **service worker** on the extension's card.

## License

[MIT](LICENSE)

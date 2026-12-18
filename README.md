<p align="center"><img src="docs/logo.png" width="96" alt="Focus Garden logo: a sprout in a terracotta pot"></p>

<h1 align="center">Focus Garden</h1>

<p align="center">A cozy focus game for Chrome. Pick a seed, plant it, and stay focused while it grows.<br>
Distracting sites take a nap until it blooms. Every bloom earns coins for new seeds, pots and squishies.</p>

<p align="center">
  <img src="docs/screenshots/popup-idle.png" width="250" alt="Popup: a seed tray with a daisy, tulip and locked seeds, a sleepy pot and a Plant button">
  &nbsp;
  <img src="docs/screenshots/popup-focusing.png" width="250" alt="Popup during a focus session: a smiling pot with a sunflower half grown inside a progress ring">
  &nbsp;
  <img src="docs/screenshots/popup-bloomed.png" width="250" alt="Popup after a session: the plant bloomed with sparkles, +coins and a new sticker">
</p>

<p align="center"><b><a href="#install-unpacked">How to install</a></b> (with a step-by-step video) · <a href="docs/videos/showcase.mp4">Watch the 24-second tour</a></p>

<p align="center"><a href="docs/videos/showcase.mp4"><img src="docs/videos/showcase-poster.jpg" width="640" alt="Focus Garden tour video: plant a seed, stay focused, distracting sites nap, and every plant joins your garden. Click to play."></a></p>

## How it plays

1. **Pick a seed** in the popup: daisy, tulip, or a mystery "Surprise" seed. More seeds unlock with coins.
2. **Plant & focus.** Choose a length (Sprint 15, Classic 25, Deep 50 or your own) and press Plant. Your plant grows live, minute by minute, and the pot smiles back at you. Tap the play button for calming sounds or your own music.
3. **Distracting sites nap** while it grows. Open one and you see a cute page with your plant and the time left instead.
4. **It blooms** when the timer ends: confetti, sparkles, **coins** (1 per focus minute, +5 for your first plant of the day), and a **sticker** the first time you grow a new kind. Then take a break.
5. **Give up early and it wilts.** The pot looks a little sad, and the wilted plant goes in your journal (not your garden).

## Features

- **7 plants to collect:** daisy, tulip, sunflower, cactus, fern, strawberry and a cherry blossom tree. Every plant is drawn in code from a random seed, so no two look exactly the same.
- **8 pots** with little faces, from terracotta to polka dot and golden. Buy them in the shop.
- **8 squishies** to adopt (Mochi Bunny, Lil Frog, Cloud Puff, Wish Star and more). Drag them anywhere in your garden, or tap one to squish it. One of them keeps you company in the popup.
- **Your garden:** a sunny illustrated meadow with planter rows, a fence, butterflies and a smiling sun (a starry night with fireflies in dark mode). Every plant you grow stays, and there's a full-screen mode. Garden **levels** go from *Seed Sitter* to *Master Botanist*.
- **Calming focus sounds:** soft rain, ocean waves, forest birds, a music box, a campfire and a cozy hum, all generated live in your browser (no audio files, no streaming). Play and pause from the popup, set the volume, and have them start automatically with each focus session.
- **Your tabs are safe:** when focus time ends (or you give up), every napping tab goes straight back to the page it was on, with no clicking needed. To uninstall, use **Settings → Restore tabs & remove safely**, which brings napping tabs back before Chrome removes the extension.
- **Your own music:** add songs from your computer for a shuffled "My music" playlist (stored only in your browser), or allow a music site like `music.youtube.com` to keep working during focus even though YouTube naps.
- **Sticker book** of every kind you've grown, plus a **focus journal** with streaks, total focus time, a 14-day chart and every day's plants.
- **Focus timer basics:** Pomodoro presets or custom lengths, a long break every few sessions, minutes left on the toolbar badge, and a notification when a session or break ends.
- **Accessible:** works with the keyboard and screen readers (the timer is announced once a minute), follows your light/dark setting, respects "reduce motion", and the chart has a data table for screen readers.
- **Private by design:** no accounts, no analytics, no network requests. See [Privacy](#privacy).

| Your garden | Shop | Sticker book |
| --- | --- | --- |
| <img src="docs/screenshots/garden.png" alt="Garden page: a sunny meadow full of smiling potted plants with a level progress bar"> | <img src="docs/screenshots/shop.png" alt="Shop with seed, pot and squishy cards, prices in coins"> | <img src="docs/screenshots/stickers.png" alt="Sticker book with collected plants as tilted stickers"> |

| Music | Sounds in the popup | On a break |
| --- | --- | --- |
| <img src="docs/screenshots/music.png" alt="Music section: calming sound tiles, your own music files and allowed music sites"> | <img src="docs/screenshots/popup-music.png" width="220" alt="Popup with the sound picker open and Music box playing"> | <img src="docs/screenshots/popup-break.png" width="220" alt="Popup during a break with a blue progress ring"> |

| Cute blocked page | Plant wilted | Dark mode |
| --- | --- | --- |
| <img src="docs/screenshots/blocked-page.png" alt="Blocked page: 'Shh… youtube.com is napping.' with the growing plant and time left"> | <img src="docs/screenshots/popup-wilted.png" width="220" alt="Popup after giving up: a sad pot with a wilted plant"> | <img src="docs/screenshots/garden-dark.png" alt="Garden page at night in dark mode"> |

<details><summary>Settings page</summary>

<img src="docs/screenshots/settings.png" alt="Settings: block list editor, timer lengths and data controls">
</details>

## Install (unpacked)

Focus Garden isn't on the Chrome Web Store yet. You can load it straight from a folder on your computer. **[Watch the install video](docs/videos/install-tutorial.mp4)** (1.5 min, every step shown), or follow the quick version:

<p align="center"><a href="docs/videos/install-tutorial.mp4"><img src="docs/videos/install-tutorial.gif" width="640" alt="Install steps: Code, Download ZIP, chrome://extensions, Developer mode, Load unpacked, pick the folder with manifest.json"></a></p>

1. Download the code: **Code → Download ZIP** on GitHub, then unzip it (Windows: right-click → **Extract All**; Mac: double-click). Or `git clone` the repo.
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (top-right switch).
4. Click **Load unpacked** and choose the folder that contains `manifest.json`. After **Extract All** on Windows that's usually the *second* `focus-garden-main` folder, inside the first one. If Chrome says the manifest is missing, you picked the outer folder.
5. A welcome tab opens. Click **Allow for my block list** if you want the cute blocked page (see below).
6. Pin it: click the puzzle-piece icon in the toolbar, then the pin next to Focus Garden.

Keep the folder where it is: Chrome loads Focus Garden from it, so deleting or moving it breaks the extension.

**Updating:** put the new version's files in the same folder, then press **Reload** on Focus Garden's card in `chrome://extensions`. Your garden, coins and settings are kept.

It also works in Microsoft Edge (`edge://extensions`, same steps) and other Chromium browsers (Chrome 116 or newer).

## Uninstalling

Use **Settings → Restore tabs & remove safely…** in Focus Garden. It brings back every tab that is napping, then shows Chrome's normal "Remove extension?" prompt (cancel it and blocking simply switches back on).

If you remove Focus Garden from `chrome://extensions` in the middle of a focus session, Chrome closes the tabs that were napping, because they were showing one of the extension's pages. Chrome doesn't let extensions show a warning there, which is why the safe button exists. Between sessions nothing is napping, so removing it any way is fine.

## Privacy

Focus Garden is a fully offline tool.

- **All data stays in your browser** in `chrome.storage.local`: your settings, block list, session history, coins, unlocked seeds and pots, and where your squishies sit. Music files you add are kept in the extension's own IndexedDB storage and never uploaded. You can download it as JSON or delete it from the Settings section at any time. Uninstalling the extension removes it.
- **No network requests.** No servers, accounts, analytics, ads, remote fonts or remote code. The calming sounds are synthesized on your computer with the Web Audio API.
- **It never reads your pages or browsing history.** Blocking uses Chrome's `declarativeNetRequest` rules, so Chrome does the matching itself and the extension never sees which pages you visit. It only touches tabs twice: when a session starts it reloads tabs already open on a blocked site (it can only see those sites, if you allowed them) so the block applies straight away, and when the session ends it sends its own napping pages back to the address they came from.

### Permissions, and why

| Permission | Why it's needed |
| --- | --- |
| `storage` | Saves your settings and garden on this computer. |
| `alarms` | Ends the session on time, even when the popup is closed. |
| `declarativeNetRequest` | Pauses the sites on your list during focus sessions. |
| `notifications` | Tells you when a session or break is over. |
| `offscreen` | Plays focus sounds from a hidden page, so they keep going after the popup closes. Shows no warning on install. |
| *Optional:* access to **only the sites on your block list** | Lets Chrome send you to the cute "this site is napping" page instead of its plain error page. It is requested site by site when you add it, and given back when you remove the site. If you say no, those sites are still blocked, just with Chrome's default page. |

## How it works

```
popup.html / garden.html / blocked.html     ← UI (plain HTML, CSS and ES modules, no build step)
        │  chrome.runtime.sendMessage({type: 'start' | 'giveUp' | 'buy' | 'musicPlay' | ...})
        ▼
background.js (service worker)              ← timer, blocking rules, history
        │  chrome.alarms               → fires when a session ends
        │  declarativeNetRequest       → session rules, only while focusing
        │  offscreen.html              → plays focus sounds
        ▼
chrome.storage.local                        ← single source of truth; pages re-render on change
```

- `lib/plants.js` draws every plant and pot as SVG from its species, a random seed, its pot and how grown it is (0–1). The popup and the blocked page redraw it as the session goes on.
- `lib/catalog.js` lists the seeds, pots, prices, coin rewards and garden levels.
- `lib/squishies.js` lists and draws the squishies.
- `scripts/offscreen.js` is the sound engine: rain, waves, birds, chimes and the fire are built from filtered noise and oscillators. `lib/tracks.js` stores your own music files in IndexedDB.
- `lib/stats.js` turns the history into streaks, totals and per-day numbers.
- Blocking uses session rules, which Chrome clears automatically on restart. On startup the worker rebuilds them from storage (or finishes a session whose time ran out while Chrome was closed), so a site can't end up blocked forever.

## Development

No build step and no dependencies. Edit the files, then press the reload icon on the extension's card in `chrome://extensions`.

- `dev/preview.html` shows every plant at every growth stage, plus every pot and every squishy. Serve the folder (`python -m http.server`) and open `/dev/preview.html`.
- `dev/make_icons.py` redraws the toolbar icons (needs Python and Pillow).
- `dev/e2e_test.py` loads the extension in headless Microsoft Edge and clicks through the whole flow: picking and buying seeds, coins, blocking, the cute blocked page, giving up, a real 1-minute session blooming, breaks, the shop, squishies, focus sounds and your own music, allowed music sites, napping tabs coming back, and settings. It uses only Python's standard library and takes 3 to 5 minutes. Each run uses a fresh browser profile, so a run you stopped half way can't get in the way of the next one. Run `python dev/e2e_test.py real` to test the extension exactly as shipped, or `python dev/e2e_test.py granted shots` to test the cute blocked page and re-take the screenshots in `docs/screenshots`.
- To debug the service worker, click **service worker** on the extension's card.

## License

[MIT](LICENSE)

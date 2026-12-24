// Up to version 1.7, popup.html and garden.html in the folder around this one were the game. If its files change and
// nobody presses the reload arrow, the browser goes on running that version, and a click on its icon opens them here.
// Then it's time to load the new files. background.js does the rest and opens the helper's page.

import { loadAnew } from '../extension/lib/store.js';

if (chrome.runtime.getManifest().action.default_popup === 'popup.html') await loadAnew();
else location.replace('/moving/move.html'); // the helper is running already, so this is only an old tab

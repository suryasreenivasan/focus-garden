// The button in the toolbar opens the helper's page, or goes to it if it's open already. It doesn't leave that to
// background.js, which now and then isn't up yet right after the update. The page can take care of that.

const PAGE = chrome.runtime.getURL('moving/move.html');
const [open] = await chrome.tabs.query({ url: `${PAGE}*` });
if (open) {
  await chrome.tabs.update(open.id, { active: true });
  await chrome.windows.update(open.windowId, { focused: true });
} else {
  await chrome.tabs.create({ url: PAGE });
}
window.close();

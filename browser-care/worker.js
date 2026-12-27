import { host, protocol, web } from "./policy.js";

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.incognito)
    await chrome.tabs.create({ url: chrome.runtime.getURL("panel.html") });
});
// Only opaque tab ids and observed creation times live for this browser
// session. Never reconstruct ages for pre-existing tabs from last access.
chrome.tabs.onCreated.addListener(async (tab) => {
  if (tab.incognito || !Number.isInteger(tab.id)) return;
  const { watchTabs } = await chrome.storage.local.get("watchTabs");
  if (watchTabs)
    await chrome.storage.session.set({ ["opened" + tab.id]: Date.now() });
});
chrome.tabs.onRemoved.addListener((id) =>
  chrome.storage.session.remove("opened" + id),
);
chrome.permissions.onRemoved.addListener(async (changes) => {
  if (changes.permissions?.includes("tabs")) {
    await chrome.storage.local.remove("watchTabs");
    await chrome.storage.session.clear();
  }
  if (changes.permissions?.includes("downloads"))
    await chrome.storage.local.remove("watchDownloads");
  if (changes.permissions?.includes("nativeMessaging"))
    await chrome.storage.local.remove(["pair", "watchDownloads"]);
});
// The optional download receipt is emitted only when a new download finishes.
// The desktop verifies the file under Downloads and stores a fingerprint only.
async function finished(delta) {
  if (delta.state?.current !== "complete") return;
  const { watchDownloads, pair } = await chrome.storage.local.get([
    "watchDownloads",
    "pair",
  ]);
  if (!watchDownloads || !pair) return;
  try {
    const [item] = await chrome.downloads.search({ id: delta.id });
    if (
      !item ||
      item.incognito ||
      item.byExtensionId ||
      !item.filename ||
      item.danger !== "safe" ||
      item.state !== "complete"
    )
      return;
    if (!web({ id: item.id, url: item.url, incognito: item.incognito })) return;
    await chrome.runtime.sendNativeMessage(host, {
      protocol,
      action: "download",
      pair,
      filename: item.filename,
      bytes: item.fileSize,
      browser: navigator.userAgent.includes("Edg/") ? "Edge" : "Chrome",
    });
  } catch {
    /* Closed desktop or revoked consent. No queued paths. */
  }
}
chrome.downloads?.onChanged.addListener(finished);
chrome.permissions.onAdded.addListener((change) => {
  if (
    change.permissions?.includes("downloads") &&
    chrome.downloads &&
    !chrome.downloads.onChanged.hasListener(finished)
  )
    chrome.downloads.onChanged.addListener(finished);
});

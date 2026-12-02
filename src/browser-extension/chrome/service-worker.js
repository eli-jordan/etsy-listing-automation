// Studio assist skeleton: keeps itself current. The build stamps the same version into
// manifest.json's version_name and build.json. An unpacked extension reads build.json from
// disk on every fetch, but its manifest only on load, so a build.json that differs from the
// loaded manifest means a new build is in the folder, and chrome.runtime.reload() loads it.
// (The service worker restarts when idle, so the loaded version must come from the
// manifest, not a variable.) The real extension (customizable-designs plan, PR 15) moves
// this check to GET /api/extension/version.
const CHECK_MINUTES = 0.5;
const LOADED = chrome.runtime.getManifest().version_name;

async function readBuild() {
  const res = await fetch(chrome.runtime.getURL("build.json"), { cache: "no-store" });
  return (await res.json()).version;
}

async function checkForUpdate() {
  try {
    const onDisk = await readBuild();
    if (onDisk !== LOADED) {
      await chrome.storage.local.set({ lastReload: { from: LOADED, to: onDisk, at: Date.now() } });
      chrome.runtime.reload();
    }
  } catch (e) {
    // The folder is mid-swap or build.json is missing: try again next tick.
  }
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("check-build", { periodInMinutes: CHECK_MINUTES });
  reinjectIntoOpenEtsyTabs();
});
chrome.runtime.onStartup.addListener(() => chrome.alarms.create("check-build", { periodInMinutes: CHECK_MINUTES }));
chrome.alarms.onAlarm.addListener((alarm) => { if (alarm.name === "check-build") checkForUpdate(); });
checkForUpdate();

// A reload cuts the content script off in tabs that are already open; inject it again.
async function reinjectIntoOpenEtsyTabs() {
  const tabs = await chrome.tabs.query({ url: ["https://www.etsy.com/messages*", "https://www.etsy.com/your/conversations*"] });
  for (const tab of tabs) {
    try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] }); } catch (e) { /* tab closed or not ready */ }
  }
}

// The popup asks through here, so content scripts never call the app directly.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type === "build") {
    reply({ build: LOADED });
    return;
  }
  if (msg?.type === "status") {
    appStatus().then((app) => reply({ build: LOADED, app }));
    return true;
  }
});

async function appStatus() {
  const { appUrl = "http://localhost:8000" } = await chrome.storage.local.get("appUrl");
  try {
    const res = await fetch(`${appUrl}/api/workspace`, { cache: "no-store" });
    if (!res.ok) return { ok: false, appUrl, detail: `HTTP ${res.status}` };
    const body = await res.json();
    return { ok: true, appUrl, shop: body.shop_name ?? null };
  } catch (e) {
    return { ok: false, appUrl, detail: "not reachable" };
  }
}

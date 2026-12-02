// Studio assist skeleton: proves the content script runs on Etsy Messages. It reads
// nothing from the page; it only shows which build is loaded.
(async () => {
  const ID = "studio-assist-skeleton";
  document.getElementById(ID)?.remove();
  let version = "?";
  try { version = (await chrome.runtime.sendMessage({ type: "build" })).build; } catch (e) {}
  const host = document.createElement("div");
  host.id = ID;
  host.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `<div style="font:600 12px/1.2 system-ui,sans-serif;background:#c67139;color:#fff;padding:6px 10px;border-radius:999px;box-shadow:0 2px 8px rgba(0,0,0,.2)">Studio assist · skeleton ${version}</div>`;
  document.documentElement.appendChild(host);
})();

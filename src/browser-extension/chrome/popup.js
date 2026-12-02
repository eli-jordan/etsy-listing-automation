async function refresh() {
  const { build, app } = await chrome.runtime.sendMessage({ type: "status" });
  document.getElementById("build").textContent = build;
  document.getElementById("app").textContent = app.ok ? `Connected to ${app.appUrl}${app.shop ? ` · ${app.shop}` : ""}` : `${app.appUrl}: ${app.detail}`;
  document.getElementById("url").value = app.appUrl;
}
document.getElementById("save").addEventListener("click", async () => {
  await chrome.storage.local.set({ appUrl: document.getElementById("url").value.replace(/\/+$/, "") });
  refresh();
});
refresh();

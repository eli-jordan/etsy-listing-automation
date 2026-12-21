// The Home Screen app's service worker (technical design, *Service worker*; ADR-0072).
// Pushes arrive as Declarative Web Push: {web_push: 8030, notification: {title, body, navigate,
// app_badge, tag}, extras: {icon, actions}}. Safari shows them itself and never reads extras:
// the order's picture and the Open button are for the browsers this worker shows them in.
// Served from /sw.js with Cache-Control: no-cache, so a new one reaches the phone.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const DECLARATIVE = 8030;

function readPush(event) {
  try {
    return event.data ? event.data.json() : {};
  } catch {
    return { title: "Listings", body: event.data ? event.data.text() : "" };
  }
}

/** A path on this app's origin, or "/" for anything else. */
function appPath(url) {
  const target = new URL(url || "/", self.location.origin);
  if (target.origin !== self.location.origin) return "/";
  return target.pathname + target.search + target.hash;
}

self.addEventListener("push", (event) => {
  const data = readPush(event);
  const note = data.web_push === DECLARATIVE ? data.notification || {} : data;
  const extras = data.extras || {};
  // Safari shows a declarative push and applies its app_badge itself (iOS 18.4+). Showing one
  // here would replace Safari's, and its badge with it, so WebKit is left alone. Browsers
  // without declarative push still need it shown here.
  const webkit = !/Chrome|Chromium|Android|Firefox/.test(self.navigator.userAgent);
  if (webkit && data.web_push === DECLARATIVE) return;
  const work = [
    self.registration.showNotification(note.title || "Listings", {
      body: note.body || "",
      icon: extras.icon || "/icon-192.png",
      badge: "/icon-192.png",
      // A newer push about the same order replaces the one showing, and still alerts.
      tag: note.tag || undefined,
      renotify: Boolean(note.tag),
      actions: Array.isArray(extras.actions) ? extras.actions : [],
      timestamp: Date.now(),
      data: { path: appPath(note.navigate) },
    }),
  ];
  const badge = Number(note.app_badge);
  if (Number.isFinite(badge) && self.navigator.setAppBadge) {
    work.push(badge > 0 ? self.navigator.setAppBadge(badge) : self.navigator.clearAppBadge());
  }
  event.waitUntil(Promise.all(work));
});

// A tap, on the notification or its one Open button: focus the open app and tell it where to
// go, or open the app there. The app's shell listens for {open} and navigates.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = appPath(
    (event.notification.data && event.notification.data.path) || event.notification.navigate,
  );
  event.waitUntil(
    (async () => {
      const open = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of open) {
        client.postMessage({ open: path });
        if ("focus" in client) return client.focus();
      }
      return self.clients.openWindow(path);
    })(),
  );
});

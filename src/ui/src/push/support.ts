/** What this browser can do about push (technical design, *Push module*). Only the installed
 * app subscribes: the Home Screen app on an iPhone, or the app a desktop browser such as
 * Chrome installs. A browser tab reads as unsupported even where it has push. */
export type PushSupport = "unsupported" | "browser" | "denied" | "available";

const WORKER = "/sw.js";
const PUSH_CHANGED = "push-changed";

export function isHomeScreenApp(): boolean {
  const standalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return (
    standalone ||
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches)
  );
}

/** What this device is called in the app's wording and on the server: "iPhone", "iPad",
 * "Mac", "PC", "Chromebook", "Android phone", or "device" when the user agent doesn't say. */
export function deviceName(): string {
  const agent = navigator.userAgent;
  if (/iPhone|iPod/.test(agent)) return "iPhone";
  // iPadOS Safari reports a Mac; only the touch screen gives it away.
  if (/iPad/.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1))
    return "iPad";
  if (/Android/.test(agent)) return "Android phone";
  if (/CrOS/.test(agent)) return "Chromebook";
  if (/Macintosh|Mac OS X/.test(agent)) return "Mac";
  if (/Windows/.test(agent)) return "PC";
  return "device";
}

/** An iPhone or iPad: push only in the Home Screen app, allowed in the Settings app. */
export function isAppleMobile(): boolean {
  const name = deviceName();
  return name === "iPhone" || name === "iPad";
}

function hasPush(): boolean {
  return "PushManager" in window && "serviceWorker" in navigator && "Notification" in window;
}

export function pushSupport(): PushSupport {
  if (!isHomeScreenApp()) return isAppleMobile() ? "browser" : "unsupported";
  if (!hasPush()) return "unsupported";
  return Notification.permission === "denied" ? "denied" : "available";
}

/** Once, from `main.tsx`: a secure context only, which is all a Home Screen app is. */
export function registerServiceWorker(): void {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) return;
  navigator.serviceWorker.register(WORKER).catch(() => undefined);
}

/** The registration `PushManager.subscribe` needs: an active worker. */
export async function readyRegistration(): Promise<ServiceWorkerRegistration> {
  if (!(await navigator.serviceWorker.getRegistration())) {
    await navigator.serviceWorker.register(WORKER);
  }
  return navigator.serviceWorker.ready;
}

export async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration();
  return registration ? registration.pushManager.getSubscription() : null;
}

/** The VAPID key as the bytes older WebKit wants; the server sends it base64url. */
export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

type Badged = Navigator & {
  setAppBadge?: (count: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

/** The count on the Listings icon; skipped where the browser has no badge. */
export function showBadge(count: number): void {
  const badged = navigator as Badged;
  const done = count > 0 ? badged.setAppBadge?.(count) : badged.clearAppBadge?.();
  done?.catch(() => undefined);
}

/** Push turned on or off on this device: the shell sets the badge again. */
export function announcePushChanged(): void {
  window.dispatchEvent(new Event(PUSH_CHANGED));
}

export function onPushChanged(listener: () => void): () => void {
  window.addEventListener(PUSH_CHANGED, listener);
  return () => window.removeEventListener(PUSH_CHANGED, listener);
}

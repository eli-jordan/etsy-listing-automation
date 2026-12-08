/** What this browser can do about push (technical design, *Push module*). Only the Home Screen
 * app can subscribe on an iPhone, so the desktop reads as unsupported even where its browser
 * has push: notifications go to iPhones. */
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

function isAppleMobile(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent);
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

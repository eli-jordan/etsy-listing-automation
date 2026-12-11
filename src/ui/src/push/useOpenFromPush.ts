import { useEffect } from "react";
import { useNavigate } from "react-router-dom";

// A tapped notification: the service worker focuses the app and posts `{ open: path }`
// (technical design, *Service worker*). When the tap launches or wakes the app, that message
// comes as soon as the page loads, before React has mounted the shell, and the browser drops
// any message no listener is there to hear. So the listener starts from `main.tsx` and holds
// the path until the shell can go there.
let held: string | null = null;
let go: ((path: string) => void) | null = null;

/** Once, from `main.tsx` before the first render. Returns the undo, for tests. */
export function listenForPushOpens(): () => void {
  if (!("serviceWorker" in navigator)) return () => undefined;
  const worker = navigator.serviceWorker;
  const onMessage = (event: MessageEvent) => {
    const open: unknown = (event.data as { open?: unknown } | null)?.open;
    if (typeof open !== "string" || !open.startsWith("/")) return;
    if (go) go(open);
    else held = open;
  };
  worker.addEventListener("message", onMessage);
  return () => {
    worker.removeEventListener("message", onMessage);
    held = null;
  };
}

/** In the shell: goes where a tapped notification opens, including one tapped before it mounted. */
export function useOpenFromPush(): void {
  const navigate = useNavigate();
  useEffect(() => {
    go = (path) => navigate(path);
    if (held) {
      const path = held;
      held = null;
      navigate(path);
    }
    return () => {
      go = null;
    };
  }, [navigate]);
}

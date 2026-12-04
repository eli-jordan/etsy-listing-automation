// The simulator's pages share one document: links change the URL in place, as Etsy's
// Messages app does, and the extension follows the URL.
import { useEffect, useState } from "react";

const CHANGED = "simulator:navigate";

export function navigate(path: string) {
  if (path === location.pathname + location.search) return;
  history.pushState(null, "", path);
  window.dispatchEvent(new Event(CHANGED));
}

export function useLocation(): URL {
  const [url, setUrl] = useState(() => new URL(location.href));
  useEffect(() => {
    const update = () => setUrl(new URL(location.href));
    window.addEventListener("popstate", update);
    window.addEventListener(CHANGED, update);
    return () => {
      window.removeEventListener("popstate", update);
      window.removeEventListener(CHANGED, update);
    };
  }, []);
  return url;
}

export type Page =
  | { kind: "inbox" }
  | { kind: "conversation"; receipt: number }
  | { kind: "order"; receipt: number }
  | { kind: "purchase" };

export function pageFor(url: URL): Page {
  const conversation = /^\/messages\/(\d+)\/?$/.exec(url.pathname);
  if (conversation?.[1]) return { kind: "conversation", receipt: Number(conversation[1]) };
  const receipt = Number(url.searchParams.get("order_id"));
  if (url.pathname.startsWith("/your/orders/sold") && receipt > 0)
    return { kind: "order", receipt };
  if (url.pathname.startsWith("/simulator")) return { kind: "purchase" };
  return { kind: "inbox" };
}

/** A same-document link: a plain click navigates in place, a modified one opens normally. */
export function onLink(path: string) {
  return (event: React.MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    navigate(path);
  };
}

/** Calls `load` now and every `ms`, and again whenever `deps` change. */
export function usePolling(load: () => Promise<void>, ms: number, deps: unknown[]) {
  useEffect(() => {
    let alive = true;
    const tick = () => {
      if (alive) void load();
    };
    tick();
    const timer = setInterval(tick, ms);
    return () => {
      alive = false;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller lists what reloads it
  }, deps);
}

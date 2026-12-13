// SPIKE, throwaway. Hash routes for the app-frame mockup (the real app uses react-router).
//   #/listings                         the listings list
//   #/listings/<name>[/<tab>]          the listing editor (variants, pricing, images, details)
//   #/listings/<name>/images/<entry>   the image editor, as a page or over the Images tab
//   #/components                       the Graphic components library
//   #/components/<id>[?from=<key>]     one component in the editor
import { useSyncExternalStore } from "react";

const listeners = new Set();
const emit = () => listeners.forEach((l) => l());
window.addEventListener("popstate", emit);
window.addEventListener("hashchange", emit);

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function parse(hash) {
  const [path, q = ""] = hash.replace(/^#/, "").split("?");
  const seg = path.split("/").filter(Boolean).map(decodeURIComponent);
  const query = Object.fromEntries(new URLSearchParams(q));
  if (!seg.length) return { page: "dashboard", query };
  if (seg[0] === "listings") {
    if (seg.length === 1) return { page: "listings", query };
    const tab = seg[2] ?? "variants";
    return { page: "listing", name: seg[1], tab, edit: tab === "images" ? seg[3] ?? null : null, query };
  }
  if (seg[0] === "components") return seg[1] ? { page: "component", id: seg[1], query } : { page: "components", query };
  return { page: seg[0], query };
}

let cached = { hash: null, route: null };
export function useRoute() {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  if (cached.hash !== hash) cached = { hash, route: parse(hash) };
  return cached.route;
}

/** A new history entry, marked as made inside the app so Back knows it can go back to it. */
export function go(path) {
  if (location.hash === `#${path}`) return;
  history.pushState({ inApp: true }, "", `#${path}`);
  emit();
}

/** Change the address without a new history entry (switching images inside the editor). */
export function replace(path) {
  history.replaceState(history.state, "", `#${path}`);
  emit();
}

/** The editor's back arrow / close: the browser's Back when we came from inside the app. */
export function back(fallback) {
  if (history.state?.inApp) history.back();
  else replace(fallback);
}

export const listingPath = (name, tab) => `/listings/${encodeURIComponent(name)}${tab ? `/${tab}` : ""}`;
export const imagePath = (name, entryId) => `${listingPath(name, "images")}/${encodeURIComponent(entryId)}`;

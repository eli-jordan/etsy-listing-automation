import { useEffect, useState } from "react";
import { PRELOAD_CONCURRENCY } from "./usePreloadedPictures";

/** About 25 MB decoded, at 900 px each: what a page holds unless it says otherwise. */
export const MOST_HELD = 8;

class HeldPictures {
  private readonly held = new Map<string, HTMLImageElement>();
  private waiting: string[] = [];
  private readonly loading = new Set<HTMLImageElement>();
  private onDone = () => {};

  constructor(
    private readonly atOnce: number,
    private readonly decoded: boolean,
  ) {}

  /** `onDone` once every one has loaded or failed, unless others are held before then. */
  hold(urls: string[], onDone = () => {}) {
    this.onDone = onDone;
    for (const [url, picture] of this.held) {
      if (urls.includes(url)) continue;
      this.held.delete(url);
      // Ends its load, if it is still on its way, and then Chromium never settles its decoding.
      picture.src = "";
      this.loading.delete(picture);
    }
    this.waiting = urls.filter((url) => !this.held.has(url));
    this.loadNext();
  }

  private loadNext() {
    while (this.loading.size < this.atOnce) {
      const url = this.waiting.shift();
      if (url === undefined) {
        if (this.loading.size === 0) this.onDone();
        return;
      }
      const picture = new Image();
      picture.fetchPriority = "low";
      picture.src = url;
      this.held.set(url, picture);
      this.loading.add(picture);
      const settled = () => {
        if (this.loading.delete(picture)) this.loadNext();
      };
      if (this.decoded) picture.decode().then(settled, settled);
      else picture.onload = picture.onerror = settled;
    }
  }
}

/** Keeps pictures the page may show next decoded, so showing one asks the server for nothing: one
 * that is only in the browser's cache is checked with the server when its answer said `no-cache`,
 * as every mockup's does. `decoded: false` keeps them as they came, a twentieth of the memory, for
 * those that can take the few milliseconds when they are shown. Loads them in order, a few at a
 * time, and lets go of those no longer given; `null` leaves them as they are. No page waits for
 * them, and timings leave them out: they are in no document. Answers whether all of them have
 * come, or failed to. */
export function useHeldPictures(
  urls: readonly string[] | null,
  { most = MOST_HELD, atOnce = PRELOAD_CONCURRENCY, decoded = true } = {},
): boolean {
  const [pictures] = useState(() => new HeldPictures(atOnce, decoded));
  const [done, setDone] = useState<string | null>(null);
  const key = urls?.slice(0, most).join("\n") ?? null;
  useEffect(() => {
    if (key !== null) pictures.hold(key === "" ? [] : key.split("\n"), () => setDone(key));
  }, [pictures, key]);
  useEffect(() => () => pictures.hold([]), [pictures]);
  return key !== null && done === key;
}

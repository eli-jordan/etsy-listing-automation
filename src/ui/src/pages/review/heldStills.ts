import { useEffect } from "react";
import { POSTER_TIME } from "../../hooks/useHoverPlay";

/** Clips by address, each in a `<video>` that rests half a second in. The server has a clip checked
 * again on every load and a new element starts from nothing, so the wall shows the element that
 * loaded it. */
const held = new Map<string, HTMLVideoElement>();

export function clipOf(url: string): HTMLVideoElement {
  const known = held.get(url);
  if (known) return known;
  const clip = document.createElement("video");
  clip.preload = "metadata";
  clip.muted = true;
  clip.playsInline = true;
  clip.src = `${url}#t=${POSTER_TIME}`;
  held.set(url, clip);
  return clip;
}

/** Forgets one that failed, so the next try is a new element. */
export const forgetClip = (url: string) => held.delete(url);

function letGo(url: string) {
  const clip = held.get(url);
  forgetClip(url);
  // Ends its load, if it is still on its way.
  if (clip) clip.src = "";
}

/** Keeps the clips at `urls` loaded and lets go of the others; `null` leaves them as they are. */
export function useHeldClips(urls: readonly string[] | null): void {
  const key = urls?.join("\n") ?? null;
  useEffect(() => {
    if (key === null) return;
    const wanted = key === "" ? [] : key.split("\n");
    for (const url of [...held.keys()]) if (!wanted.includes(url)) letGo(url);
    wanted.forEach(clipOf);
  }, [key]);
  useEffect(() => () => [...held.keys()].forEach(letGo), []);
}

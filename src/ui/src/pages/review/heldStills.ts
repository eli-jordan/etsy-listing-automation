import { useEffect } from "react";
import type { ReviewImage, ReviewListing } from "../../api/batches";
import { POSTER_TIME } from "../../hooks/useHoverPlay";
import { galleryPicture } from "../../media";
import { hasFlag } from "./reviewRules";

/** The short side of a still, for a tile on a sharp screen. */
const STILL = 480;

/** WebKit can say `seeked` a few tens of milliseconds before it has the frame, with every byte loaded,
 * and has no event for when it does. An iPhone may not have one until the clip plays. So it is looked
 * for this often, in milliseconds, and this many times. */
const LOOK_EVERY = 25;
const LOOKS = 80;

/** How long a clip may take to its place, in milliseconds, once the browser has its size or has
 * stopped loading it: one told to save data loads nothing before the clip plays. */
const TO_ITS_PLACE = 10_000;

/** Has a `<video>` give its connection back, which it keeps open for as long as it exists. */
export function letGo(clip: HTMLVideoElement) {
  clip.removeAttribute("src");
  clip.load();
}

/** A clip's frame half a second in, drawn once so the clip can be let go: a browser gives a page six
 * connections, so a few clips would stop every picture behind them. */
export class Still {
  /** What to show, once it is drawn. */
  canvas: HTMLCanvasElement | null = null;
  /** `undrawn`: the browser doesn't give a frame of it, and may still play it. */
  state: "coming" | "drawn" | "undrawn" | "failed" = "coming";
  private readonly clip = document.createElement("video");
  private readonly settled = new Set<() => void>();
  private readonly over = new AbortController();
  private timer: number | undefined;

  constructor(url: string) {
    const { clip } = this;
    const on = (event: string, then: () => void) =>
      clip.addEventListener(event, then, { signal: this.over.signal });
    clip.preload = "metadata";
    clip.muted = true;
    clip.playsInline = true;
    const giveUp = () => this.settle("undrawn");
    on("suspend", () => {
      // Said of a clip that goes on loading too, so it only starts the clock.
      if (clip.readyState < HTMLMediaElement.HAVE_METADATA) this.after(TO_ITS_PLACE, giveUp);
    });
    on("loadedmetadata", () => {
      clip.currentTime = POSTER_TIME;
      this.after(TO_ITS_PLACE, giveUp);
    });
    on("seeked", () => this.look(canvasFor(clip), LOOKS));
    on("error", () => this.settle("failed"));
    clip.src = url;
  }

  /** Calls `then` once it is drawn or won't be. Answers how to stop waiting. */
  whenSettled(then: () => void): () => void {
    this.settled.add(then);
    return () => void this.settled.delete(then);
  }

  /** Something on the page shows it once it is drawn. */
  get isAwaited() {
    return this.settled.size > 0;
  }

  /** Ends the clip's load, if it is still on its way. */
  letGo() {
    this.over.abort();
    this.settled.clear();
    clearTimeout(this.timer);
    letGo(this.clip);
  }

  private look(canvas: HTMLCanvasElement, looks: number) {
    if (isDrawn(canvas, this.clip)) {
      this.canvas = canvas;
      this.settle("drawn");
    } else if (looks === 0) this.settle("undrawn");
    else this.after(LOOK_EVERY, () => this.look(canvas, looks - 1));
  }

  private after(ms: number, then: () => void) {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(then, ms);
  }

  private settle(state: "drawn" | "undrawn" | "failed") {
    this.state = state;
    const waiting = [...this.settled];
    this.letGo();
    waiting.forEach((then) => then());
  }
}

function newCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  return canvas;
}

function canvasFor({ videoWidth: width, videoHeight: height }: HTMLVideoElement) {
  const scale = Math.min(1, STILL / Math.min(width, height));
  return newCanvas(width * scale, height * scale);
}

/** Draws the clip as it stands. A frame the browser hasn't got leaves the canvas clear, and a black one
 * doesn't. */
function isDrawn(canvas: HTMLCanvasElement, clip: HTMLVideoElement): boolean {
  const context = canvas.getContext("2d");
  if (context === null) return false;
  context.drawImage(clip, 0, 0, canvas.width, canvas.height);
  const [, , , alpha = 0] = context.getImageData(0, 0, 1, 1).data;
  return alpha > 0;
}

/** `still` itself, or another like it when the page shows it already: an element has one place. */
export function toShow(still: HTMLCanvasElement): HTMLCanvasElement {
  if (!still.isConnected) return still;
  const other = newCanvas(still.width, still.height);
  other.getContext("2d")?.drawImage(still, 0, 0);
  return other;
}

/** The clip that stands on the page for want of a still. */
let atRest: HTMLVideoElement | null = null;

/** Loads `clip` to stand still half a second in, where a browser that gives no frame to draw may show
 * one, unless another does already: each keeps one of the page's connections. Answers how to let it
 * go. */
export function rest(clip: HTMLVideoElement, url: string): () => void {
  if (atRest !== null) return () => {};
  atRest = clip;
  clip.src = `${url}#t=${POSTER_TIME}`;
  return () => {
    atRest = null;
    letGo(clip);
  };
}

/** By the clip's address. The server has a clip checked again on every load, so the wall shows the
 * still that was drawn ahead. */
const held = new Map<string, Still>();

export function stillOf(url: string): Still {
  const known = held.get(url);
  if (known) return known;
  const still = new Still(url);
  held.set(url, still);
  return still;
}

/** Forgets one, so the next try loads its clip again. */
export function forgetStill(url: string) {
  held.get(url)?.letGo();
  held.delete(url);
}

const addressIn = (listing: ReviewListing) => (clip: ReviewImage) =>
  galleryPicture(listing, clip.entry);
const isClip = ({ kind }: ReviewImage) => kind === "video";

/** The addresses of a listing's clips. */
export const clipsOf = (listing: ReviewListing) =>
  listing.images.filter(isClip).map(addressIn(listing));

/** Those of the ones it is held back for. */
export const flaggedClips = (listing: ReviewListing) =>
  listing.images
    .filter((image) => isClip(image) && hasFlag(listing, image.id))
    .map(addressIn(listing));

/** Keeps the stills of the clips at `urls` and lets go of the others; `null` leaves them as they
 * are. */
export function useHeldStills(urls: readonly string[] | null): void {
  const key = urls?.join("\n") ?? null;
  useEffect(() => {
    if (key === null) return;
    const wanted = key === "" ? [] : key.split("\n");
    for (const url of [...held.keys()]) if (!wanted.includes(url)) forgetStill(url);
    wanted.forEach(stillOf);
  }, [key]);
  // The page that comes next may be waiting for one already.
  useEffect(
    () => () => {
      for (const [url, still] of [...held]) if (!still.isAwaited) forgetStill(url);
    },
    [],
  );
}

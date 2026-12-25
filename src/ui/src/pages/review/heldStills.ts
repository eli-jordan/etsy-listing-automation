import { useEffect } from "react";
import type { ReviewImage, ReviewListing } from "../../api/batches";
import { POSTER_TIME } from "../../hooks/useHoverPlay";
import { galleryPicture } from "../../media";
import { hasFlag } from "./reviewRules";

/** The short side of a still, for a tile on a sharp screen. */
const STILL = 480;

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
  state: "coming" | "drawn" | "failed" = "coming";
  private readonly clip = document.createElement("video");
  private readonly settled = new Set<() => void>();

  constructor(url: string) {
    const { clip } = this;
    clip.preload = "metadata";
    clip.muted = true;
    clip.playsInline = true;
    clip.addEventListener("loadedmetadata", () => (clip.currentTime = POSTER_TIME));
    clip.addEventListener("seeked", () => {
      this.canvas = drawn(clip);
      this.settle("drawn");
    });
    clip.addEventListener("error", () => this.settle("failed"));
    clip.src = url;
  }

  /** Calls `then` once it is drawn or has failed. Answers how to stop waiting. */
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
    this.settled.clear();
    letGo(this.clip);
  }

  private settle(state: "drawn" | "failed") {
    this.state = state;
    const waiting = [...this.settled];
    this.letGo();
    waiting.forEach((then) => then());
  }
}

function drawing(of: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width);
  canvas.height = Math.round(height);
  canvas.getContext("2d")?.drawImage(of, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function drawn(clip: HTMLVideoElement): HTMLCanvasElement {
  const { videoWidth: width, videoHeight: height } = clip;
  const scale = Math.min(1, STILL / Math.min(width, height));
  return drawing(clip, width * scale, height * scale);
}

/** `still` itself, or another like it when the page shows it already: an element has one place. */
export const toShow = (still: HTMLCanvasElement) =>
  still.isConnected ? drawing(still, still.width, still.height) : still;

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

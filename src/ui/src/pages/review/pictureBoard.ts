import { createContext, useCallback, useContext, useSyncExternalStore } from "react";
import type { Pictures } from "./reviewRules";
import type { Picture } from "./parts/usePicture";

/** The place of a listing's first image at its large size. */
export const FIRST = "first";

/** How the pictures the seller has to look at have come, by their place on the page. Kept outside
 * React's state, so one that arrives draws the main button again and not the whole page. */
export class PictureBoard {
  private readonly places = new Map<string, Pictures>();
  private readonly listeners = new Set<() => void>();
  /** The address of the last large first image to come. */
  private seen = "";

  readonly state = (): Pictures => {
    const all = [...this.places.values()];
    if (all.includes("failed")) return "failed";
    return all.includes("loading") ? "loading" : "loaded";
  };

  readonly subscribe = (changed: () => void) => {
    this.listeners.add(changed);
    return () => void this.listeners.delete(changed);
  };

  /** How the picture in that place has come. */
  of(place: string) {
    return this.places.get(place);
  }

  has(place: string) {
    return this.of(place) === "loaded";
  }

  /** Nobody waits for a first image a second time when they go back to it. */
  hasSeen(place: string, src: string) {
    return place === FIRST && this.seen === src;
  }

  come(place: string, src: string) {
    if (place === FIRST) this.seen = src;
    this.set(place, "loaded");
  }

  set(place: string, state: Pictures | null) {
    if (state === null) this.places.delete(place);
    else this.places.set(place, state);
    this.listeners.forEach((changed) => changed());
  }
}

export const newBoard = () => new PictureBoard();

export const Board = createContext(newBoard());

export const usePicturesOn = (board: PictureBoard): Pictures =>
  useSyncExternalStore(board.subscribe, board.state);

/** A clip counts once it can be played: whether its first frame is drawn, a browser may leave until
 * someone plays it. */
const isThere = (element: HTMLImageElement | HTMLVideoElement) =>
  element instanceof HTMLVideoElement
    ? element.readyState >= HTMLMediaElement.HAVE_METADATA
    : element.complete && element.naturalWidth > 0;

/** A ref for the element that shows `picture`, which has the board say how that place stands. A
 * mockup without its layers isn't what buyers get, so it counts as failed. `place`: null for a
 * picture the seller needn't look at. `small`: where the same image is on the page at a smaller
 * size. Once that has come nobody waits for this one. */
export function useOnBoard(place: string | null, { src, failed, plain }: Picture, small = "") {
  const board = useContext(Board);
  const wrong = failed || plain;
  return useCallback(
    (element: HTMLImageElement | HTMLVideoElement | null) => {
      if (element === null || place === null) return;
      const come = () => (wrong ? board.set(place, "failed") : board.come(place, src));
      const isKnown = board.has(small) || board.hasSeen(place, src);
      if (wrong || isThere(element)) come();
      else board.set(place, isKnown ? "loaded" : "loading");
      const event = element instanceof HTMLVideoElement ? "loadedmetadata" : "load";
      element.addEventListener(event, come);
      return () => {
        element.removeEventListener(event, come);
        board.set(place, null);
      };
    },
    [board, place, src, wrong, small],
  );
}

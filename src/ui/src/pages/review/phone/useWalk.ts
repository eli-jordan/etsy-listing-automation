import {
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import type { ReviewImage, ReviewListing } from "../../../api/batches";
import { prefersReducedMotion } from "../../../phone/motion";
import type { Arranged } from "../images";
import { FIRST, type PictureBoard } from "../pictureBoard";
import { caseOf } from "../reviewRules";
import type { SeenImages } from "../seenImages";
import { nextStop, type Step, stepOf, type Unseen } from "./walk";

/** On what holds an image: its place on the picture board. */
export const PLACE = "data-place";
/** On the words, and on the images after the first one. */
export const WORDS = "data-words";
export const WALL = "data-wall";

/** How much of an image has to be on the screen, or of the screen by one that is higher. */
const ENOUGH = 0.75;
/** Often enough for one that is much higher than the screen. */
const THRESHOLDS = Array.from({ length: 21 }, (_, step) => step / 20);

/** Further than this the seller has gone on. */
const MOVED = 24;

function isEnough({ boundingClientRect: whole, intersectionRect: shown, rootBounds }: Hit) {
  const most = Math.min(whole.height, rootBounds?.height ?? whole.height);
  return shown.width * shown.height >= ENOUGH * whole.width * most && shown.height > 0;
}
type Hit = IntersectionObserverEntry;

/** How far down what scrolls in `root` it is. */
const topIn = (root: HTMLElement, element: Element) =>
  element.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop;

/** Where `root` has to be scrolled to for the end of the words, or less than nothing. */
function wordsEnd(root: HTMLElement): number {
  const words = root.querySelector(`[${WORDS}]`);
  if (!words) return 0;
  return topIn(root, words) + words.getBoundingClientRect().height - root.clientHeight;
}

/** An image in its place among the others. */
export const tileIn = (root: HTMLElement, id: string) =>
  [...root.querySelectorAll(`[${WALL}] [${PLACE}]`)].find(
    (element) => element.getAttribute(PLACE) === id,
  );

/** One opening of a listing: which places are on the screen, which have been, and whether the words
 * were read. The places have the same names on every listing. */
const opened = (row: string) => ({
  row,
  // Whoever watches the first image says later that it is on the screen.
  shown: new Set([FIRST]),
  passed: new Set<string>(),
  isRead: false,
});

const same = (a: Step | null, b: Step | null) => JSON.stringify(a) === JSON.stringify(b);

/** The way through a listing on a phone, where it doesn't fit the screen: whether the seller has
 * read its words and which images they have seen, and so what the button brings up next. An image has been seen once it was on
 * the screen and there. One that failed never is, but the button doesn't go back to it. */
export function useWalk({
  listing,
  images: { first, photos, colours },
  board,
  seen,
  page,
  covered,
  large,
  onMoved,
}: {
  listing: ReviewListing;
  images: Arranged;
  board: PictureBoard;
  seen: SeenImages;
  /** What scrolls. */
  page: RefObject<HTMLElement | null>;
  /** Something is open over the page, so nothing on it is on the screen. */
  covered: boolean;
  /** The image that is open large, which is on the screen then. */
  large: string | null;
  /** The seller has scrolled on. */
  onMoved: () => void;
}): {
  /** `null` once the words and every image have been seen. */
  step: Step | null;
  down: () => void;
} {
  const [step, setStep] = useState<Step | null>(null);
  const wanted = [...photos, ...colours];
  const { row } = listing;
  const visit = useRef(opened(""));
  const watch = useRef<IntersectionObserver | null>(null);

  const placesOf = (image: ReviewImage) => (image === first ? [FIRST, image.id] : [image.id]);
  const isShown = (place: string) => (covered ? place === large : visit.current.shown.has(place));
  const isFailed = (image: ReviewImage) =>
    placesOf(image).some(
      (place) => board.of(place) === "failed" && visit.current.passed.has(place),
    );

  const isLeft = (image: ReviewImage) => !seen.has(listing, image) && !isFailed(image);
  const note = (image: ReviewImage, place: string) => {
    visit.current.passed.add(place);
    if (board.has(place)) seen.add(listing, image);
  };
  /** What was on the screen when the browser last said so may have left it since. Watched anew, it
   * says once more where it is, and only that counts. */
  const ask = (image: ReviewImage) => {
    for (const place of placesOf(image).filter(isShown)) {
      const isNoted = visit.current.passed.has(place) && !board.has(place);
      const element = page.current?.querySelector(`[${PLACE}="${CSS.escape(place)}"]`);
      if (isNoted || !element) continue;
      watch.current?.unobserve(element);
      watch.current?.observe(element);
    }
  };
  const look = useEffectEvent(() => {
    const root = page.current;
    // Pictures that are ready say so while the page still stands where the last listing had it.
    if (!root || visit.current.row !== row) return;
    for (const image of wanted.filter((image) => !seen.has(listing, image))) {
      if (image.id === large) note(image, large);
      else ask(image);
    }
    if (wordsEnd(root) <= root.scrollTop + MOVED) visit.current.isRead = true;
    // What is typed here is read while it is typed.
    if (visit.current.isRead) seen.addWords(listing);
    const unseen = wanted
      .filter(isLeft)
      .map((image) => ({ isHere: placesOf(image).some(isShown) }));
    const next = stepOf(caseOf(listing, board.state()), unseen, {
      isRead: seen.hasWords(listing),
      hasLooked: wanted.some((image) => image !== first && seen.has(listing, image)),
    });
    setStep((now) => (same(now, next) ? now : next));
    if (root.scrollTop > MOVED) onMoved();
  });
  const shows = useEffectEvent((hits: Hit[]) => {
    const { shown } = visit.current;
    for (const hit of hits) {
      const place = hit.target.getAttribute(PLACE) ?? "";
      if (isEnough(hit)) shown.add(place);
      else shown.delete(place);
      const image = wanted.find((each) => placesOf(each).includes(place));
      if (image && !covered && shown.has(place)) note(image, place);
    }
    look();
  });

  useLayoutEffect(() => {
    page.current?.scrollTo({ top: 0, behavior: "instant" });
    visit.current = opened(row);
  }, [row, page]);
  useLayoutEffect(() => look(), [listing, covered, large]);

  const places = [first?.id, ...wanted.map(({ id }) => id)].join("\n");
  useEffect(() => {
    const root = page.current;
    if (!root) return;
    const watching = new IntersectionObserver((hits) => visit.current.row === row && shows(hits), {
      root,
      threshold: THRESHOLDS,
    });
    watch.current = watching;
    root.querySelectorAll(`[${PLACE}]`).forEach((element) => watching.observe(element));
    return () => watching.disconnect();
  }, [row, places, page]);

  useEffect(() => board.subscribe(() => look()), [board]);
  useEffect(() => {
    const root = page.current;
    if (!root) return;
    const onScroll = () => look();
    root.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      root.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [page]);

  const down = () => {
    const root = page.current;
    if (!root) return;
    const unseen = wanted.filter(isLeft).flatMap((image): Unseen[] => {
      const tile = tileIn(root, image.id);
      return tile ? [{ isHere: placesOf(image).some(isShown), top: topIn(root, tile) }] : [];
    });
    const wall = root.querySelector(`[${WALL}]`);
    const top =
      step?.is === "read" || !wall
        ? wordsEnd(root)
        : nextStop(unseen, {
            at: root.scrollTop,
            height: root.clientHeight,
            wall: topIn(root, wall),
          });
    root.scrollTo({ top, behavior: prefersReducedMotion() ? "instant" : "smooth" });
  };
  return { step, down };
}

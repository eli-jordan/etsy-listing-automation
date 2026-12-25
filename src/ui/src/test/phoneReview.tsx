import { act, fireEvent, screen } from "@testing-library/react";
import { onTestFinished, vi } from "vitest";
import type { ReviewListing } from "../api/batches";
import { ReviewPage } from "../pages/review/ReviewPage";
import { seenIn } from "../pages/review/seenImages";
import { words } from "../words";
import { passes, picturesCome, serveBatch } from "./review";
import { renderAt } from "./router";
import { onPhone } from "./touch";

/** The review's window on a phone, in CSS pixels. */
const WINDOW = 600;

const watching = new Set<Watch>();
/** How much of each place is in the window, once a test has said so. */
const inWindow = new Map<Element, { shown: number; height: number }>();
/** The first image is on the screen when a listing opens. */
const isFirst = (place: Element) => place.getAttribute("data-place") === "first";

class Watch {
  readonly places = new Set<Element>();

  constructor(private readonly told: (hits: IntersectionObserverEntry[]) => void) {
    watching.add(this);
  }
  observe(place: Element) {
    this.places.add(place);
    const now = inWindow.get(place) ?? (isFirst(place) ? { shown: 100, height: 100 } : null);
    if (now) this.tell(place, now.shown, now.height);
  }
  unobserve(place: Element) {
    this.places.delete(place);
  }
  disconnect() {
    watching.delete(this);
  }
  tell(place: Element, shown: number, height: number) {
    const box = (tall: number) => ({ width: 100, height: tall, top: 0, bottom: tall });
    if (!this.places.has(place)) return;
    this.told([
      {
        target: place,
        isIntersecting: shown > 0,
        intersectionRatio: shown / height,
        boundingClientRect: box(height),
        intersectionRect: { ...box(shown), width: shown > 0 ? 100 : 0 },
        rootBounds: box(WINDOW),
      } as unknown as IntersectionObserverEntry,
    ]);
  }
}

function placesOf(name: string): Element[] {
  const tiles = [
    ...document.querySelectorAll(`[data-place] button[aria-label^="Look at ${name}"]`),
  ];
  const places = tiles.flatMap((tile) => tile.closest("[data-place]") ?? []);
  if (places.length === 0) throw new Error(`no image ${name} on the wall`);
  return places;
}

/** So many pixels of an image on the wall are in the window, which is 600 high. */
export function shows(name: string, shown: number, height = 100): void {
  act(() => {
    for (const place of placesOf(name)) {
      inWindow.set(place, { shown, height });
      watching.forEach((watch) => watch.tell(place, shown, height));
    }
  });
}

/** An image leaves the window, and whoever watches it hasn't been told yet. */
export function slipsOut(name: string): void {
  for (const place of placesOf(name)) inWindow.set(place, { shown: 0, height: 100 });
}

/** The whole of each is in the window, and then none of it. */
export function goesBy(...names: string[]): void {
  for (const name of names) shows(name, 100);
  for (const name of names) shows(name, 0);
}

/** Where the page has been scrolled to, by a button or by hand. */
export function scrolledTo(): number {
  return page().scrollTop;
}

const page = () => {
  const found = document.querySelector<HTMLElement>("[data-page]");
  if (!found) throw new Error("no page that scrolls");
  return found;
};

export function scrolls(top: number): void {
  page().scrollTop = top;
  fireEvent.scroll(page());
}

/** Has a window that shows things, which jsdom's doesn't. */
export function withWindow() {
  vi.stubGlobal("IntersectionObserver", Watch);
  Element.prototype.scrollTo = function (this: Element, to?: ScrollToOptions | number) {
    if (typeof to === "object") this.scrollTop = to.top ?? 0;
  } as Element["scrollTo"];
  onTestFinished(() => {
    vi.unstubAllGlobals();
    Reflect.deleteProperty(Element.prototype, "scrollTo");
    watching.clear();
    inWindow.clear();
  });
}

/** Opens the review on a phone at a listing, by its name. `pictures: false` leaves them on their
 * way. Needs `vi.useFakeTimers`. */
export async function openOnPhone(
  listings: ReviewListing[],
  {
    at = listings[0]?.name,
    search = "",
    pictures = true,
    phone = true,
  }: { at?: string; search?: string; pictures?: boolean; phone?: boolean } = {},
) {
  withWindow();
  // Nothing was seen of the batch before.
  seenIn("another");
  onPhone({ phone, narrow: true });
  const batch = serveBatch(listings);
  const place = at === "end" ? "end" : `row-${at}`;
  const { router } = renderAt(`/batches/spring/review/${place}${search}`, {
    "/batches/:id": <p>the batch page</p>,
    "/batches/:id/review/:row?": <ReviewPage />,
    "/listings/:name/:section?/:entry?": <p>the editor</p>,
    "/listings/deploy/:run": <p>the deploy page</p>,
  });
  const heading = at === "end" ? "Cottage & trail, spring" : words(at ?? "");
  await screen.findByRole("heading", { level: 1, name: heading, hidden: true });
  if (pictures) picturesCome();
  await passes(460);
  return { ...batch, router };
}

export const main = () => {
  const foot = screen.getByRole("contentinfo", { hidden: true });
  const button = foot.querySelector<HTMLElement>("button[data-main]");
  if (!button) throw new Error("no main button");
  return button;
};

/** The browser's Back, the phone's edge swipe or Android's button. */
export async function goBack(): Promise<void> {
  window.history.back();
  await passes(20);
}

/** Presses the main button once it takes a press. */
export async function pressMain(): Promise<void> {
  await passes(460);
  fireEvent.click(main());
  await passes(10);
}

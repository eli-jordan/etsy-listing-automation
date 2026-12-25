import { createContext, useContext, useEffect, useRef, useState } from "react";
import { type To, useLocation, useMatch, useNavigate, useParams } from "react-router-dom";
import type { LightboxItem } from "../../../components/Lightbox";
import { useIsPhone } from "../../../phone/usePhone";
import type { ListingDetail, MediaEntry } from "../../../types";
import { isOverReview, keptSearch, type OVER_REVIEW, reviewPlace } from "../wayBack";
import { isSection, type SectionId, sectionsFor } from "./sections";

/**
 * The Phone editor address module: where a phone is inside a listing, and where Back goes from
 * there. Callers ask it what is shown (the section, the image page, the add screen, the
 * slideshow) and tell it where to go; the address grammar and the history-state markers that
 * say where each place was opened from live here and nowhere else.
 *
 * - A section is an address (plan P3): `/listings/:name/<section>`, and the same under
 *   `/listing-templates/` and `/listings/new`. Back, reload and a shared link all work.
 * - An image's page is `/listings/:name/images/<key>` (plan P6), in the Listing images section,
 *   so that address shows the section under the page. Only a saved listing has these; elsewhere
 *   (a listing template, a listing not saved yet) the page is held as state, the second adapter
 *   behind the same interface (`useImagePage`).
 * - The slideshow is a history entry of its own on the listing's address (plan P8), so a phone's
 *   Back closes it, and its Edit pushes the image's page over it.
 *
 * What an address says of where the editor was opened from (`wayBack.ts`) stays in all of them. A
 * page the batch's review opened goes back there.
 *
 * The editor's shell reads the router once (`usePhoneEditorAddress`) and hands the result down
 * (`PhoneAddressProvider`); the desktop's image dialog keeps its own route (useImageEditorRoute).
 */

/**
 * The last part of an image page's address: the entry's id, or `@` and its gallery position for
 * an image with none (a file, the video, a mockup not saved yet). No entry id can start with
 * `@`: ids are `[a-z0-9-]`, so a key is path-safe as it is.
 */
export function imageKey(media: readonly MediaEntry[], index: number): string {
  const entry = media[index];
  return typeof entry === "object" && entry.id !== undefined ? entry.id : `@${index + 1}`;
}

/** The key of the screen that adds an image from `template`: `+` and the template's name. No
 * image key starts with `+`. */
export function addKey(template: string): string {
  return `+${template}`;
}

/** The template an add screen's key adds from, or `null` for an image's key. */
export function addedTemplate(key: string | undefined): string | null {
  return key?.startsWith("+") === true ? key.slice(1) : null;
}

/** The gallery index an image page's key names, or `null` for an image no longer there. */
export function imageIndex(media: readonly MediaEntry[], key: string | undefined): number | null {
  if (key === undefined) return null;
  if (key.startsWith("@")) {
    const index = Number(key.slice(1)) - 1;
    return Number.isInteger(index) && media[index] !== undefined ? index : null;
  }
  const index = media.findIndex((entry) => typeof entry === "object" && entry.id === key);
  return index === -1 ? null : index;
}

/**
 * Set on a history entry: where it was opened from, which is where its Back returns. A section
 * the list opened, an image page the images list opened, or one the slideshow's Edit or a
 * batch's review opened.
 * `slideshow` marks the entry the hero's tap pushed: the slideshow is open on it.
 */
interface Marker {
  from?: "list" | "images" | "slideshow" | (typeof OVER_REVIEW)["from"];
  slideshow?: boolean;
}

const IMAGE_PAGE = "/listings/:name/images/:key";

/** An image page's adapter: the key shown, where it was opened from, and the two moves. */
interface Pages {
  key: string | undefined;
  from: "images" | "slideshow" | "review" | null;
  /** `replace` for a step or a move that keeps the history as it is. */
  open: (key: string, replace: boolean) => void;
  close: () => void;
}

/** The picture the slideshow reopens on: the one the page it opened last showed, by its gallery
 * id, and where it was in case it went. */
export interface Landing {
  id: string;
  index: number;
}

export interface Slideshow {
  open: boolean;
  show: () => void;
  hide: () => void;
  landing: Landing | undefined;
  /** Opens the page of the picture at an index, over the slideshow; only where images have
   * addresses. */
  edit: ((index: number) => void) | undefined;
}

/** What the shell reads from the address, and what it hands down. */
export interface PhoneAddress {
  /** The section the address names, whether or not this listing has it. */
  section: SectionId | null;
  /** Where a section row links. */
  sectionLink: (id: SectionId) => { to: To; state: Marker };
  openSection: (id: SectionId) => void;
  /** Back to the list: a step back when the list opened the section, else to the listing. */
  closeSection: () => void;
  slideshow: Slideshow;
  /** The router's image pages, or `null` where images have no addresses. */
  pages: Pages | null;
}

/** The listing's own address, from a section's or an image page's. */
function baseOf(pathname: string, inSection: boolean, imagePage: boolean): string {
  if (imagePage) return pathname.slice(0, pathname.lastIndexOf("/images/"));
  return inSection ? pathname.slice(0, pathname.lastIndexOf("/")) : pathname;
}

function sectionOf(param: string | undefined): SectionId | null {
  return isSection(param) ? param : null;
}

/** The picture a page the slideshow opened shows (`shown`, its gallery index), kept from earlier
 * renders: the slideshow reads it after the page has gone. */
function useLanding(items: readonly LightboxItem[], shown: number | null): Landing | undefined {
  const [landing, setLanding] = useState<Landing>();
  const id = shown === null ? undefined : items[shown]?.id;
  if (id !== undefined && shown !== null && (landing?.id !== id || landing.index !== shown))
    setLanding({ id, index: shown });
  return landing;
}

function originOf(marker: Marker | null, search: string): Pages["from"] {
  if (marker?.from === "images" || marker?.from === "slideshow") return marker.from;
  return reviewPlace(search) === null ? null : "review";
}

/**
 * The router adapter, read once by the editor's shell. `images` gives image pages addresses (a
 * saved listing on a phone); `flush` settles edits before the slideshow's Edit leaves.
 *
 * The shell stays mounted across its sections, so it remembers which picture a page the
 * slideshow opened last showed (`landing`): the slideshow, not mounted under the page, reopens
 * on it wherever the edit moved it.
 */
export function usePhoneEditorAddress({
  media,
  items,
  images,
  flush,
}: {
  media: readonly MediaEntry[];
  items: readonly LightboxItem[];
  images: boolean;
  flush: () => void;
}): PhoneAddress {
  const params = useParams<{ section?: string }>();
  const { pathname, search, state } = useLocation();
  const navigate = useNavigate();
  const key = useMatch(IMAGE_PAGE)?.params.key;
  const marker = state as Marker | null;
  const base = baseOf(pathname, params.section !== undefined, key !== undefined);
  const section = key === undefined ? sectionOf(params.section) : "images";
  const sectionLink = (id: SectionId) => ({
    to: { pathname: `${base.replace(/\/$/, "")}/${id}`, search },
    state: { from: "list" } satisfies Marker,
  });
  const fromList = marker?.from === "list";
  const from = originOf(marker, search);
  const landing = useLanding(items, images && from === "slideshow" ? imageIndex(media, key) : null);

  const kept = keptSearch(search);
  const pagePath = (pageKey: string) => `${base}/images/${pageKey}${kept}`;
  return {
    section,
    sectionLink,
    openSection: (target) => {
      const { to, state: opened } = sectionLink(target);
      navigate(to, { state: opened });
    },
    closeSection: () => {
      if (fromList) navigate(-1);
      else navigate({ pathname: base, search }, { replace: true });
    },
    slideshow: {
      open: marker?.slideshow === true,
      show: () => navigate({ pathname, search }, { state: { slideshow: true } satisfies Marker }),
      hide: () => navigate(-1),
      landing,
      edit: images
        ? (index) => {
            flush();
            navigate(pagePath(imageKey(media, index)), {
              state: { from: "slideshow" } satisfies Marker,
            });
          }
        : undefined,
    },
    pages: images
      ? {
          key,
          from,
          // A step keeps the marker, so the page's back still goes where it went.
          open: (pageKey, replace) =>
            navigate(pagePath(pageKey), { replace, state: replace ? marker : { from: "images" } }),
          // Back to the review, the list or the slideshow it came from, or, for an address
          // opened directly, to the Listing images section.
          close: () => {
            const review = from === "review" ? reviewPlace(search) : null;
            if (review !== null && !isOverReview(state)) navigate(review.to);
            else if (from === null) navigate(`${base}/images${kept}`, { replace: true });
            else navigate(-1);
          },
        }
      : null,
  };
}

const Address = createContext<PhoneAddress | null>(null);

/** Hands the shell's address to the editor under it. */
export const PhoneAddressProvider = Address;

/** The address the editor's shell hands down. */
export function usePhoneAddress(): PhoneAddress {
  const address = useContext(Address);
  if (address === null) throw new Error("no phone editor address: mount under the editor's shell");
  return address;
}

/** The section a phone shows, when this kind of listing has it; `null` for the list of sections
 * and on a desktop. The editor's head and its body both resolve it here. */
export function shownSection(
  address: Pick<PhoneAddress, "section">,
  phone: boolean,
  kind: ListingDetail["kind"],
): SectionId | null {
  const { section } = address;
  return phone && section !== null && sectionsFor(kind).includes(section) ? section : null;
}

/** The section a phone shows (`shownSection`), and the way back to the list. A head mounted
 * without the editor's shell (a design scene) shows the list: no section. */
export function usePhoneSection(kind: ListingDetail["kind"]) {
  const address = useContext(Address);
  const phone = useIsPhone();
  if (address === null) return { section: null, close: () => undefined };
  return { section: shownSection(address, phone, kind), close: address.closeSection };
}

/** The picture the slideshow reopens on: `landing`'s, else the one now in its old place. */
export function landingIndex(items: readonly LightboxItem[], landing: Landing): number {
  const at = items.findIndex((item) => item.id === landing.id);
  return at === -1 ? Math.max(0, Math.min(landing.index, items.length - 1)) : at;
}

/** A phone's image page and add screen: what is shown, and the moves between them. */
export interface ImagePageAddress {
  key: string | undefined;
  /** The gallery index of the image whose page is shown. */
  index: number | null;
  /** The template the add screen adds from. */
  adding: string | null;
  /** What the page's back control returns to (plan P8), as "Back to" names it. */
  back: "Images" | "Slideshow" | "review";
  /** Has an address of its own, so Back is the router's (`PhoneScreen`). */
  routed: boolean;
  /** The images list's tap. */
  open: (index: number) => void;
  /** A swipe to the next page, or the page an add made: the history stays as it is. A new
   * image not in `media` yet is addressed by its position. */
  step: (index: number) => void;
  openAdd: (template: string) => void;
  /** Closes the page once, however it closes; see `useCloseOnce`. */
  close: () => void;
}

/**
 * The image page of the gallery `media`: the router's where the shell gave image pages
 * addresses, else the page held as state (a listing template, a listing not saved yet, the tab
 * mounted alone).
 */
export function useImagePage(media: readonly MediaEntry[]): ImagePageAddress {
  const routed = useContext(Address)?.pages ?? null;
  const [held, setHeld] = useState<string>();
  const pages: Pages = routed ?? {
    key: held,
    from: null,
    open: (key) => setHeld(key),
    close: () => setHeld(undefined),
  };
  const index = imageIndex(media, pages.key);
  const adding = addedTemplate(pages.key);
  const closeOnce = useCloseOnce(
    pages,
    pages.key !== undefined && index === null && adding === null,
  );
  return {
    key: pages.key,
    index,
    adding,
    back: BACK[pages.from ?? "images"],
    routed: routed !== null,
    open: (at) => pages.open(imageKey(media, at), false),
    step: (at) => pages.open(imageKey(media, at), true),
    openAdd: (template) => pages.open(addKey(template), false),
    // Going to the review waits for the edits to save, so it may have to be asked for again.
    close: pages.from === "review" ? pages.close : closeOnce,
  };
}

const BACK = { images: "Images", slideshow: "Slideshow", review: "review" } as const;

/**
 * Closes the page once, however it closes: Images, Remove, or (when `gone`) its image leaving the
 * gallery another way, such as an undo. A closed page leaves no address.
 */
function useCloseOnce(pages: Pages, gone: boolean): () => void {
  const closed = useRef<string | undefined>(undefined);
  const close = () => {
    if (pages.key === undefined || closed.current === pages.key) return;
    closed.current = pages.key;
    pages.close();
  };
  useEffect(() => {
    if (pages.key === undefined) closed.current = undefined;
    else if (gone && closed.current !== pages.key) {
      closed.current = pages.key;
      pages.close();
    }
  });
  return close;
}

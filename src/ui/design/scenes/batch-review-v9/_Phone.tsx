// The same review on a phone, read top to bottom: first image, title, lead, then every other image.
// The button under the thumb brings up what hasn't been seen before it offers Approve.
import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { MagnifyingGlassMinusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassMinus";
import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BATCH, type Media } from "./_fixtures";
import {
  describe,
  groups,
  Mark,
  Picture,
  Playing,
  type ReviewState,
  type Start,
  TagList,
  TITLE_MOST,
  useReview,
  Words,
} from "./_parts";
import { Big, Choose, Finished, MainButton, Named, Note, Overview, PictureTools, Rail, Send, Standing, Why } from "./_pieces";
import { FullEditor, SetupLine } from "./_Sheet";

/** One image across the whole screen; a swipe brings the next. */
function Viewer({ review }: { review: ReviewState }) {
  const { listing, look, setLook, setLarge, flagged, zoomed } = review;
  const { shown } = groups(listing);
  const strip = useRef<HTMLDivElement>(null);
  const i = Math.max(0, shown.findIndex((m) => m.id === look));
  const m = shown[i];
  const to = (n: number, behavior: ScrollBehavior) =>
    strip.current?.scrollTo({ left: n * strip.current.clientWidth, behavior });
  useLayoutEffect(() => {
    to(i, "instant");
  }, []);
  return (
    <div className="mv" role="dialog" aria-label={describe(m)}>
      <div className="mv__top">
        <Named review={review} media={m} />
      </div>
      <div
        className="mv__strip"
        ref={strip}
        onScroll={(e) => {
          const el = e.currentTarget;
          const now = shown[Math.round(el.scrollLeft / el.clientWidth)];
          if (now && now !== m) setLook(now.id);
        }}
      >
        {shown.map((each) => (
          <span key={each.id} className="br-pic">
            {each === m && each.kind === "video" ? <Playing media={each} /> : <Picture media={each} zoomed={zoomed} />}
          </span>
        ))}
      </div>
      <div className="mv__do">
        <PictureTools review={review} media={m} />
        {flagged(listing).includes(m) && <Why key={m.id} review={review} media={m} />}
        <Rail review={review} now={m} onPick={(each) => to(shown.indexOf(each), "instant")} />
      </div>
      <footer className="m__act">
        <button type="button" className="btn btn-secondary p__main" onClick={() => setLarge(false)}>
          Done
        </button>
      </footer>
    </div>
  );
}

/** Which of a listing's images have been on screen. */
function useSeen(page: React.RefObject<HTMLElement | null>, id: string, settle: () => void) {
  const [seen, setSeen] = useState<Record<string, Set<string>>>({});
  useEffect(() => {
    const root = page.current;
    if (!root) return;
    // What was seen stays seen when the listing is opened again from the last screen.
    const now = new Set(seen[id]);
    const watch = new IntersectionObserver(
      (hits) => {
        const more = hits.filter((h) => h.isIntersecting);
        if (more.length === 0) return;
        for (const h of more) now.add((h.target as HTMLElement).dataset.media ?? "");
        setSeen((was) => ({ ...was, [id]: new Set(now) }));
        settle();
      },
      { root, threshold: 0.75 },
    );
    for (const el of root.querySelectorAll("[data-media]")) watch.observe(el);
    return () => watch.disconnect();
  }, [id]);
  return seen[id] ?? new Set<string>();
}

/** Says on the page itself whether there is more below, so the fade over the button is only there when
 * there is. */
function useMore(page: React.RefObject<HTMLElement | null>, key: unknown) {
  useEffect(() => {
    const el = page.current;
    if (!el) return;
    /** A first screen that fits ends where it should, and the button already says how much follows. */
    const look = () => {
      const whole = el.scrollTop < 4 && (el.firstElementChild?.clientHeight ?? 0) <= el.clientHeight + 1;
      el.toggleAttribute("data-more", !whole && el.scrollTop + el.clientHeight < el.scrollHeight - 12);
    };
    look();
    const size = new ResizeObserver(look);
    size.observe(el);
    for (const each of el.children) size.observe(each);
    el.addEventListener("scroll", look, { passive: true });
    return () => {
      size.disconnect();
      el.removeEventListener("scroll", look);
    };
  }, [key]);
}

export function PhoneReview({ start }: { start: Start }) {
  const review = useReview(start);
  const { listing, large, flagged, patch, settle, settled, see, setTyping, asking, fold } = review;
  const { differs, approved, finished } = review;
  const { cover, photos, colours, cards } = groups(listing);
  // The two shared cards fill the photos' last row, and what is left of them ends the colours.
  const fill = cards.slice(0, (3 - (photos.length % 3)) % 3);
  const rest = cards.slice(fill.length);
  const [batch, setBatch] = useState(false);
  const [tags, setTags] = useState(false);
  /** The worn photos start whole, for where the print sits, and one button brings them close. The
   * colours are one photo recoloured, so they are always close, for how the print reads. */
  const [close, setClose] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const seen = useSeen(page, finished ? "" : listing.id, settle);
  useMore(page, `${listing.id} ${finished}`);
  const unseen = [...photos, ...colours, ...cards].filter((m) => m !== cover && !seen.has(m.id)).length;

  useEffect(() => {
    page.current?.scrollTo({ top: 0, behavior: "instant" });
    setBatch(false);
    setTags(false);
    setClose(false);
  }, [listing.id, finished]);

  /** To the start of the other images, then on by a screen at a time. */
  const onDown = () => {
    const el = page.current;
    if (!el || !first.current || !settled()) return;
    fold();
    const top = first.current.offsetTop;
    el.scrollTo({ top: el.scrollTop < top - 20 ? top : el.scrollTop + el.clientHeight - 60, behavior: "smooth" });
  };
  const tile = (m: Media, near: boolean) => (
    <button
      key={m.id}
      type="button"
      data-media={m.id}
      className="br-pic"
      aria-label={`Look at ${describe(m)}`}
      onClick={() => see(listing, m)}
    >
      <Picture media={m} zoomed={near} />
      {flagged(listing).includes(m) && <Mark />}
    </button>
  );

  if (finished)
    return (
      <div className="br m">
        <header className="m__top is-end">
          <Back />
          <b>{BATCH.label}</b>
        </header>
        <div className="m__scroll" ref={page}>
          <Finished review={review} />
        </div>
        <footer className="m__act">
          <Send review={review} />
        </footer>
        {large && <Viewer review={review} />}
      </div>
    );

  const decided = approved.has(listing.id) || listing.title.length > TITLE_MOST;
  return (
    <div className="br m">
      <header className="m__top">
        <Back />
        <b>{listing.name}</b>
        <button type="button" className="m__at" aria-expanded={batch} onClick={() => setBatch(true)}>
          <Standing review={review} brief /> <CaretDownIcon weight="bold" />
        </button>
      </header>

      <div className="m__scroll" ref={page}>
        <div className="m__first">
          <Big review={review} media={cover} why={false} onLarger={() => see(listing, cover)} />
        <div className="m__words">
          <Words
            key={`t-${listing.id}`}
            label="Title"
            className="is-title"
            value={listing.title}
            max={TITLE_MOST}
            onChange={(title) => patch(listing.id, { title })}
            onTyping={setTyping}
          />
          <Words
            key={`l-${listing.id}`}
            label="Description lead"
            value={listing.lead}
            onChange={(lead) => patch(listing.id, { lead })}
            onTyping={setTyping}
          />
          <SetupLine review={review} onOdd={() => (unseen > 0 ? onDown() : review.nudgeSetup())} />
        </div>

        {/* What is seldom looked at comes before the images, so that the end of the images is the end. */}
        <div className="m__rest">
          <button type="button" className="btn-quiet" aria-expanded={tags} onClick={() => setTags(true)}>
            {listing.tags.length} tags <CaretDownIcon weight="bold" />
          </button>
          <FullEditor>Open in editor</FullEditor>
        </div>
        </div>

        <section className="m__wall" ref={first} aria-label="Images">
          <div className="m__grid">
            {photos.map((m) => tile(m, close))}
            {fill.map((m) => tile(m, false))}
          </div>
          <div className="m__head">
            <h2>
              {colours.length} {colours.length === 1 ? "colour" : "colours"}
            </h2>
            <button type="button" className="b__zoom" aria-pressed={close} onClick={() => setClose(!close)}>
              {close ? <MagnifyingGlassMinusIcon weight="bold" /> : <MagnifyingGlassPlusIcon weight="bold" />}
              {close ? "Show whole photos" : "Zoom photos"}
            </button>
          </div>
          <div className="m__grid is-small">
            {colours.map((m) => (
              <figure key={m.id}>
                {tile(m, true)}
                <figcaption>
                  {m.colour}
                  {m === cover && <b>, first</b>}
                </figcaption>
              </figure>
            ))}
            {rest.map((m) => (
              <figure key={m.id}>
                {tile(m, false)}
                <figcaption>{m.name}</figcaption>
              </figure>
            ))}
          </div>
        </section>
      </div>

      <footer className="m__act">
        {/* A phone's picture is too small to ask on, so what is wrong is asked under the thumb. */}
        {asking && flagged(listing).includes(cover) && <Why review={review} media={cover} />}
        {unseen > 0 && !decided ? (
          <>
            {flagged(listing).length === 0 && <Note review={review} />}
            <button type="button" className="btn btn-secondary p__main" onClick={onDown}>
              {unseen} more {unseen === 1 ? "image" : "images"} <ArrowDownIcon weight="bold" />
            </button>
          </>
        ) : differs(listing).length > 0 && flagged(listing).length === 0 ? (
          <Choose review={review} listing={listing} />
        ) : (
          <>
            <Note review={review} />
            <MainButton review={review} />
          </>
        )}
      </footer>
      {large && <Viewer review={review} />}
      {batch && (
        <Under title={BATCH.label} onClose={() => setBatch(false)}>
          <Standing review={review} />
          <Overview review={review} />
        </Under>
      )}
      {tags && (
        <Under title={`${listing.tags.length} tags`} onClose={() => setTags(false)}>
          <TagList review={review} />
        </Under>
      )}
    </div>
  );
}

/** A sheet from the bottom of the phone, over a page that keeps its place. */
function Under({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div
      className="ms"
      onClick={(e) => {
        const hit = e.target as HTMLElement;
        if (hit === e.currentTarget || hit.closest(".q__one")) onClose();
      }}
    >
      <div className="ms__sheet" role="dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button type="button" className="m__round" aria-label="Close" onClick={onClose}>
            <XIcon weight="bold" />
          </button>
        </header>
        {children}
      </div>
    </div>
  );
}

function Back() {
  return (
    <button type="button" className="m__round" aria-label="Back to the batch" data-goto="batch-create-lofi/batch-summary">
      <ArrowLeftIcon weight="bold" />
    </button>
  );
}

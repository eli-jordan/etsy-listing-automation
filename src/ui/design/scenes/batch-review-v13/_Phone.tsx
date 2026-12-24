// The same review on a phone, read top to bottom: first image, title, lead, then every other image.
// The button under the thumb brings up what hasn't been seen before it offers Approve.
import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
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
  useMore,
  useReview,
  Words,
} from "./_parts";
import { Big, Choose, Finished, MainButton, Named, Note, Overview, PictureTools, Rail, Send, Standing, Unflag, Why } from "./_pieces";
import { FullEditor, SetupLine } from "./_Sheet";

/** One image across the whole screen; a swipe brings the next. */
function Viewer({ review }: { review: ReviewState }) {
  const { listing, look, setLook, setLarge, zoomed } = review;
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

export function PhoneReview({ start }: { start: Start }) {
  const review = useReview(start);
  const { listing, large, look, flagged, patch, settle, settled, see, setTyping, asking, fold } = review;
  const { differs, approved, finished, clearLast } = review;
  const { cover, photos, colours, cards } = groups(listing);
  const [batch, setBatch] = useState(false);
  const [tags, setTags] = useState(false);
  /** Whole shirts first, for where the print sits, and one button brings every print close. The colours
   * are the first image recoloured, print in the same place, so what is left to see in them is how it
   * reads: they start half way in. */
  const [close, setClose] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const seen = useSeen(page, finished ? "" : listing.id, settle);
  /** A first screen that fits ends where it should, and the button already says how much follows. */
  useMore(
    page,
    `${listing.id} ${finished}`,
    (el) => el.scrollTop < 4 && (el.firstElementChild?.clientHeight ?? 0) <= el.clientHeight + 1,
  );
  /** Words too long for the first screen, until they have been read to their end. */
  const [more, setMore] = useState(false);
  const wordsEnd = () => {
    const words = page.current?.querySelector<HTMLElement>(".m__words");
    return words && page.current ? words.offsetTop + words.offsetHeight - page.current.clientHeight : 0;
  };
  const measure = () => setMore(wordsEnd() > (page.current?.scrollTop ?? 0) + 24);
  useLayoutEffect(measure, [listing.id, listing.title, listing.lead, finished]);
  const asked = listing.media.find((each) => each.id === look) ?? cover;
  const unseen = [...photos, ...colours].filter((m) => m !== cover && !seen.has(m.id)).length;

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
    // The note about the last listing would lie over this one's images. Its own page still has Undo.
    clearLast();
    const top = first.current.offsetTop;
    const at = el.scrollTop;
    el.scrollTo({ top: more ? wordsEnd() : at < top - 20 ? top : at + el.clientHeight - 60, behavior: "smooth" });
  };
  const tile = (m: Media, near: boolean | "half") => (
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

  const asks = asking && flagged(listing).includes(asked) && (
    <Under title="What is wrong?" clear onClose={fold}>
      <p>Pick any that apply</p>
      <Why key={asked.id} review={review} media={asked} />
      <div className="ms__end">
        <Unflag review={review} media={asked} />
        <button type="button" className="btn btn-secondary" onClick={fold}>
          Done
        </button>
      </div>
    </Under>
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
        {asks}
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

      <div className="m__scroll" ref={page} onScroll={measure}>
        <div className="m__first">
          <Big review={review} media={cover} onLarger={() => see(listing, cover)} />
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
          {cards.length > 0 && (
            <button type="button" className="btn-quiet" title="The same on every listing" onClick={() => see(listing, cards[0])}>
              {cards.some((each) => flagged(listing).includes(each)) && <FlagIcon weight="fill" className="is-amber" />}
              Size and info
            </button>
          )}
          <FullEditor />
        </div>
        </div>

        <section className="m__wall" ref={first} aria-label="Images">
          <div className="m__grid">
            {photos.map((m) => tile(m, close))}
          </div>
          <div className="m__head">
            <h2>
              {colours.length} {colours.length === 1 ? "colour" : "colours"}
            </h2>
            <button type="button" className="b__zoom" aria-pressed={close} onClick={() => setClose(!close)}>
              {close ? <MagnifyingGlassMinusIcon weight="bold" /> : <MagnifyingGlassPlusIcon weight="bold" />}
              {close ? "Show whole shirts" : "Zoom all prints"}
            </button>
          </div>
          <div className="m__grid is-small">
            {colours.map((m) => (
              <figure key={m.id}>
                {tile(m, close || "half")}
                <figcaption>
                  {m.colour}
                  {m === cover && <b>, first</b>}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      </div>

      <footer className="m__act">
        {unseen > 0 && !decided ? (
          <>
            {flagged(listing).length === 0 && <Note review={review} />}
            <button type="button" className="btn btn-secondary p__main" onClick={onDown}>
              {more ? "Read the rest" : seen.size === 0 ? "See all images" : `${unseen} more ${unseen === 1 ? "image" : "images"}`}{" "}
              <ArrowDownIcon weight="bold" />
            </button>
          </>
        ) : differs(listing).length > 0 ? (
          <Choose review={review} listing={listing} />
        ) : (
          <>
            <Note review={review} />
            <MainButton review={review} />
          </>
        )}
      </footer>
      {large && <Viewer review={review} />}
      {asks}
      {batch && (
        <Under title={BATCH.label} onClose={() => setBatch(false)}>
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

/** A sheet from the bottom of the phone, over a page that keeps its place. `clear` leaves the picture
 * above it as it is, for a question about that picture. */
function Under({
  title,
  onClose,
  clear = false,
  children,
}: {
  title: string;
  onClose: () => void;
  clear?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div
      className={clear ? "ms is-clear" : "ms"}
      onClick={(e) => {
        const hit = e.target as HTMLElement;
        if (hit === e.currentTarget || hit.closest(".q__one")) onClose();
      }}
    >
      <div className="ms__sheet" role="dialog" aria-label={title}>
        <header>
          <h2>{title}</h2>
          {/* A question ends with its own Done, under the thumb. */}
          {!clear && (
            <button type="button" className="m__round" aria-label="Close" onClick={onClose}>
              <XIcon weight="bold" />
            </button>
          )}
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

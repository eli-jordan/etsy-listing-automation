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
  called,
  groups,
  Picture,
  Playing,
  type ReviewState,
  type Start,
  TagList,
  TITLE_MOST,
  useReview,
  Words,
} from "./_parts";
import { Choose, Finished, MainButton, Note, Overview, PictureTools, Rail, Send, Standing, Why } from "./_pieces";
import { SetupLine } from "./_Sheet";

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
    <div className="mv" role="dialog" aria-label={called(listing, m)}>
      <div className="mv__top">
        <p>
          <b>{called(listing, m)}</b>
          {i + 1} of {shown.length}
        </p>
        <button type="button" className="m__round" aria-label="Close" onClick={() => setLarge(false)}>
          <XIcon weight="bold" />
        </button>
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
    </div>
  );
}

/** Which of a listing's images have been on screen. */
function useSeen(page: React.RefObject<HTMLElement | null>, id: string, settle: () => void) {
  const [seen, setSeen] = useState({ id, media: new Set<string>() });
  useEffect(() => {
    const root = page.current;
    if (!root) return;
    const now = new Set<string>();
    const watch = new IntersectionObserver(
      (hits) => {
        const more = hits.filter((h) => h.isIntersecting);
        if (more.length === 0) return;
        for (const h of more) now.add((h.target as HTMLElement).dataset.media ?? "");
        setSeen({ id, media: new Set(now) });
        settle();
      },
      { root, threshold: 0.75 },
    );
    for (const el of root.querySelectorAll("[data-media]")) watch.observe(el);
    return () => watch.disconnect();
  }, [id]);
  return seen.id === id ? seen.media : new Set<string>();
}

export function PhoneReview({ start }: { start: Start }) {
  const review = useReview(start);
  const { listing, listings, at, setLook, large, setLarge, flagged, patch, settle, settled } = review;
  const { differs, approved, finished, zoomed, setZoomed } = review;
  const { cover, photos, colours, cards } = groups(listing);
  const [batch, setBatch] = useState(false);
  const [tags, setTags] = useState(false);
  const page = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const seen = useSeen(page, finished ? "" : listing.id, settle);
  const unseen = [...photos, ...colours].filter((m) => m !== cover && !seen.has(m.id)).length;

  useEffect(() => {
    page.current?.scrollTo({ top: 0, behavior: "instant" });
    setBatch(false);
    setTags(false);
  }, [listing.id, finished]);

  const open = (m: Media) => {
    setLook(m.id);
    setLarge(true);
  };
  /** To the start of the other images, then on by a screen at a time. */
  const onDown = () => {
    const el = page.current;
    if (!el || !first.current || !settled()) return;
    const top = first.current.offsetTop - 2;
    el.scrollTo({ top: el.scrollTop < top - 20 ? top : el.scrollTop + el.clientHeight - 60, behavior: "smooth" });
  };
  const tile = (m: Media, close = false) => (
    <button
      key={m.id}
      type="button"
      data-media={m.id}
      className={`br-pic ${flagged(listing).includes(m) ? "is-flagged" : ""}`}
      aria-label={`Look at ${called(listing, m)}`}
      onClick={() => open(m)}
    >
      <Picture media={m} zoomed={close} />
      {m === cover && <span className="br-chip">First</span>}
    </button>
  );

  if (finished)
    return (
      <div className="br m">
        <header className="m__top is-end">
          <Back />
          <b>{BATCH.label}</b>
        </header>
        <div className="m__scroll">
          <Finished review={review} />
        </div>
        <footer className="m__act">
          <Send review={review} />
        </footer>
      </div>
    );

  const decided = approved.has(listing.id) || flagged(listing).length > 0 || listing.title.length > TITLE_MOST;
  return (
    <div className="br m">
      <header className="m__top">
        <Back />
        <b>{listing.name}</b>
        <button type="button" className="m__at" aria-expanded={batch} onClick={() => setBatch(true)}>
          {at + 1} of {listings.length} <CaretDownIcon weight="bold" />
        </button>
      </header>

      <div className="m__scroll" ref={page}>
        <button
          type="button"
          className={`br-pic m__big ${flagged(listing).includes(cover) ? "is-flagged" : ""}`}
          aria-label="Look closer at the first image"
          onClick={() => open(cover)}
        >
          <Picture media={cover} />
        </button>
        <div className="m__words">
          <Words
            key={`t-${listing.id}`}
            bare
            label="Title"
            className="is-title"
            value={listing.title}
            max={TITLE_MOST}
            onChange={(title) => patch(listing.id, { title })}
          />
          <Words
            key={`l-${listing.id}`}
            bare
            label="Description lead"
            value={listing.lead}
            onChange={(lead) => patch(listing.id, { lead })}
          />
          <SetupLine review={review} />
        </div>

        <div className="m__grid" ref={first}>
          {photos.map((m) => tile(m))}
        </div>
        <div className="m__head">
          <h2>
            {colours.length} {colours.length === 1 ? "colour" : "colours"}
          </h2>
          <button type="button" className="b__zoom" aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>
            {zoomed ? <MagnifyingGlassMinusIcon weight="bold" /> : <MagnifyingGlassPlusIcon weight="bold" />}
            {zoomed ? "Show the whole shirts" : "Zoom the prints"}
          </button>
        </div>
        <div className={zoomed ? "m__grid" : "m__grid is-small"}>
          {colours.map((m) => (
            <figure key={m.id}>
              {tile(m, zoomed)}
              <figcaption>{m.colour}</figcaption>
            </figure>
          ))}
        </div>

        <div className="m__rest">
          <span>On every listing</span>
          {cards.map((m) => (
            <button key={m.id} type="button" className="br-pic" aria-label={m.name} onClick={() => open(m)}>
              <img src={m.src} alt="" />
            </button>
          ))}
          <button type="button" className="btn-quiet" aria-expanded={tags} onClick={() => setTags(!tags)}>
            {listing.tags.length} tags <CaretDownIcon weight="bold" />
          </button>
        </div>
        {tags && <TagList review={review} />}
      </div>

      <footer className="m__act">
        {differs(listing).length > 0 && flagged(listing).length === 0 ? (
          <Choose review={review} />
        ) : (
          <>
            {flagged(listing).length === 0 && <Note review={review} />}
            {decided || unseen === 0 ? (
              <MainButton review={review} />
            ) : (
              <button type="button" className="btn btn-secondary p__main" onClick={onDown}>
                {unseen} more {unseen === 1 ? "image" : "images"} <ArrowDownIcon weight="bold" />
              </button>
            )}
          </>
        )}
      </footer>
      {large && <Viewer review={review} />}
      {batch && (
        <div className="ms" onClick={() => setBatch(false)}>
          <div className="ms__sheet" role="dialog" aria-label={BATCH.label}>
            <h2>{BATCH.label}</h2>
            <Standing review={review} />
            <Overview review={review} />
          </div>
        </div>
      )}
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

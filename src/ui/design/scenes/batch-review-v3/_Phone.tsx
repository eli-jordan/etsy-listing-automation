// The same review on a phone, read top to bottom: first image, title, lead, then every other image.
// The button under the thumb brings up what hasn't been seen before it offers Approve.
import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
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
import { Finished, MainButton, Note, PictureTools, Queue, Send, Why } from "./_pieces";
import { Differs, Picked, SetupLine } from "./_Sheet";

/** One image across the whole screen; a swipe brings the next. */
function Viewer({ review }: { review: ReviewState }) {
  const { listing, look, setLook, setLarge, flagged } = review;
  const { shown } = groups(listing);
  const strip = useRef<HTMLDivElement>(null);
  const i = Math.max(0, shown.findIndex((m) => m.id === look));
  const m = shown[i];
  useLayoutEffect(() => {
    strip.current?.scrollTo({ left: i * strip.current.clientWidth, behavior: "instant" });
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
            {each === m ? <Playing media={each} /> : <Picture media={each} />}
          </span>
        ))}
      </div>
      <div className="mv__do">
        {flagged(listing).includes(m) && <Why key={m.id} review={review} />}
        <PictureTools review={review} media={m} />
      </div>
    </div>
  );
}

/** The whole batch, to jump anywhere in it. */
function BatchSheet({ review, onClose }: { review: ReviewState; onClose: () => void }) {
  const { listings, approved } = review;
  return (
    <div className="ms" onClick={onClose}>
      <div className="ms__sheet" role="dialog" aria-label={BATCH.label}>
        <h2>{BATCH.label}</h2>
        <p>
          {approved.size} of {listings.length} approved
        </p>
        <Queue review={review} flat />
      </div>
    </div>
  );
}

export function PhoneReview({ start }: { start: Start }) {
  const review = useReview(start);
  const { listing, listings, at, setLook, large, setLarge, flagged, patch } = review;
  const { differs, picked, approved, finished, zoomed, setZoomed } = review;
  const { cover, photos, colours, cards } = groups(listing);
  const [batch, setBatch] = useState(false);
  const [tags, setTags] = useState(false);
  /** Every image of this listing has been on screen. */
  const [seen, setSeen] = useState<string | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    page.current?.scrollTo({ top: 0, behavior: "instant" });
    const el = end.current;
    if (!el) return;
    let wait = 0;
    const watch = new IntersectionObserver(
      ([hit]) => {
        if (!hit.isIntersecting) return;
        // A second tap straight after the first must not approve what it has only just shown.
        wait = window.setTimeout(() => setSeen(listing.id), 350);
      },
      { root: page.current },
    );
    watch.observe(el);
    return () => {
      window.clearTimeout(wait);
      watch.disconnect();
    };
  }, [listing.id, finished]);

  const open = (m: Media) => {
    setLook(m.id);
    setLarge(true);
  };
  /** To the other images; if they are taller than the screen, then on to the last of them. */
  const onDown = () => {
    const el = page.current;
    if (!el || !first.current) return;
    const top = first.current.offsetTop - 12;
    el.scrollTo({ top: el.scrollTop < top - 20 ? top : el.scrollHeight, behavior: "smooth" });
  };
  const tile = (m: Media, close = false) => (
    <button
      key={m.id}
      type="button"
      className={`br-pic ${flagged(listing).includes(m) ? "is-flagged" : ""}`}
      aria-label={`Look at ${called(listing, m)}`}
      onClick={() => open(m)}
    >
      <Picture media={m} zoomed={close} />
    </button>
  );
  const odd = differs(listing).length > 0;
  const settled = approved.has(listing.id) || flagged(listing).length > 0 || listing.title.length > TITLE_MOST;

  if (finished)
    return (
      <div className="br m">
        <header className="m__top is-end">
          <button type="button" className="m__round" aria-label="Back to the batch" data-goto="batch-create-lofi/batch-summary">
            <ArrowLeftIcon weight="bold" />
          </button>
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

  return (
    <div className="br m">
      <header className="m__top">
        <button type="button" className="m__round" aria-label="Back to the batch" data-goto="batch-create-lofi/batch-summary">
          <ArrowLeftIcon weight="bold" />
        </button>
        <b>{listing.name}</b>
        <button type="button" className="m__at" aria-expanded={batch} onClick={() => setBatch(true)}>
          {at + 1} of {listings.length} <CaretDownIcon weight="bold" />
        </button>
      </header>

      <div className="m__scroll" ref={page}>
        <button type="button" className="br-pic m__big" aria-label="Look closer at the first image" onClick={() => open(cover)}>
          <Picture media={cover} />
          {flagged(listing).includes(cover) && <span className="m__flag" />}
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
          <h2>Each colour</h2>
          <button type="button" className="b__zoom" aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>
            <MagnifyingGlassPlusIcon weight="bold" /> Zoom the prints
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
        <div ref={end} className="m__end" />

        <div className="m__rest">
          <span>On every listing</span>
          {cards.map((m) => tile(m))}
          <button type="button" className="btn-quiet" aria-expanded={tags} onClick={() => setTags(!tags)}>
            {listing.tags.length} tags <CaretDownIcon weight="bold" />
          </button>
        </div>
        {tags && <TagList review={review} />}
      </div>

      <footer className="m__act">
        {odd ? (
          <Differs review={review} />
        ) : (
          <>
            {picked[listing.id] ? <Picked review={review} /> : <Note review={review} />}
            {settled || seen === listing.id ? (
              <MainButton review={review} hint={false} />
            ) : (
              <button type="button" className="btn btn-secondary p__main" onClick={onDown}>
                See the rest <ArrowDownIcon weight="bold" />
              </button>
            )}
          </>
        )}
      </footer>
      {large && <Viewer review={review} />}
      {batch && <BatchSheet review={review} onClose={() => setBatch(false)} />}
    </div>
  );
}

// The listing as it reads: first image, title, lead down the left, every other image on one wall.
// Setup is one line under the batch's name; the button is always in the same corner.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { MagnifyingGlassMinusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassMinus";
import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useEffect, useRef, useState } from "react";
import { BATCH, BATCH_SETUP, CHOICES, type Media } from "./_fixtures";
import {
  called,
  groups,
  keepEnterFree,
  Picture,
  Playing,
  type ReviewState,
  SETUP,
  type Start,
  TagList,
  Tile,
  TITLE_MOST,
  useKeys,
  useReview,
  useWall,
  Words,
} from "./_parts";
import { Choose, Finished, Large, MainButton, Note, Overview, Queue, Send, Standing, Why } from "./_pieces";

/** Garment, price and description of the listing on screen: a tick on each that is settled, and
 * amber on one that isn't, which points at its question. One that was kept says so, and asks again. */
export function SetupLine({ review, onOdd = review.nudgeSetup }: { review: ReviewState; onOdd?: () => void }) {
  const { listing, differs, unpick, approved } = review;
  const open = differs(listing).map((d) => d.key);
  return (
    <div className="s-setup">
      {SETUP.map(({ key, label }) => {
        const { name, about } = CHOICES[listing.setup[key]];
        const says = key === "pricing" ? `${name}, ${about}` : key === "description" ? `${name} description` : name;
        return listing.setup[key] === BATCH_SETUP[key] ? (
          <span key={key} title={`${label}, same as the batch`}>
            <CheckIcon weight="bold" /> {says}
          </span>
        ) : open.includes(key) ? (
          <button key={key} type="button" className="is-open" title={`${label}, not the batch's`} onClick={onOdd}>
            <WarningIcon weight="fill" /> {says}
          </button>
        ) : (
          <button key={key} type="button" className="is-kept" title={`${label}, not the batch's, and you kept it. Click to choose again.`} onClick={() => unpick(listing)}>
            <CheckIcon weight="bold" /> <u>{says}</u>
            {/* Until the listing is approved, the note beside the button says it. */}
            {approved.has(listing.id) && <b>kept</b>}
          </button>
        );
      })}
    </div>
  );
}

/** The way out to everything a review doesn't show. */
export const FullEditor = ({ children }: { children: string }) => (
  <button type="button" className="btn-quiet s-editor" title="Open this listing in the full editor" data-goto="batch-create-lofi/listing-from-batch">
    {children} <ArrowSquareOutIcon />
  </button>
);

/** What the big picture is, and what can be done about it. */
export function About({ review, media }: { review: ReviewState; media: Media }) {
  const { listing, flagged, flag, edit } = review;
  const on = flagged(listing).includes(media);
  return (
    <div className="s-about">
      <div className="s-bar">
        <b>{called(listing, media)}</b>
        <button type="button" className={on ? "is-flag" : ""} aria-pressed={on} onClick={() => flag(listing, media)}>
          <FlagIcon weight={on ? "fill" : "bold"} /> {on ? "Flagged" : "Flag"} <kbd>F</kbd>
        </button>
        {on && <Why key={media.id} review={review} media={media} />}
        {media.kind !== "video" && media.kind !== "card" && (
          <button type="button" className="is-edit" onClick={() => edit(listing, media)}>
            <PencilSimpleIcon weight="bold" /> Edit
          </button>
        )}
      </div>
    </div>
  );
}

const KEYS = [
  ["↵", "approve, next"],
  ["F", "flag"],
  ["1 2", "pick a price"],
  ["Z", "zoom all prints"],
  ["← →", "images"],
  ["Space", "larger"],
  ["K J", "listing before, after"],
  ["Esc", "close"],
  ["?", "this list"],
];

export function Sheet({ start }: { start: Start }) {
  const review = useReview(start);
  const { listing, listings, at, go, look, setLook, large, setLarge, flagged, flag, reasons, patch } = review;
  const { differs, pick, finished, zoomed, setZoomed, nudgeSetup, see } = review;
  const size = useWall(listings);
  /** What is open over the page. */
  const [open, setOpen] = useState<"tags" | "batch" | null>(null);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(null), [at, finished]);

  const { cover, photos, colours, cards, shown } = groups(listing);
  const wrong = flagged(listing);
  const big = listing.media.find((m) => m.id === look) ?? cover;
  const tile = (m: Media) => ({
    media: m,
    flagged: wrong.includes(m),
    reasons: reasons(listing, m),
    now: big === m,
    zoomed,
    onLook: () => setLook(m.id),
    onFlag: () => flag(listing, m),
  });

  const step = (by: number) => setLook(shown[(shown.indexOf(big) + by + shown.length) % shown.length].id);
  const [odd] = differs(listing);
  const asking = odd && wrong.length === 0;
  const choose = (n: 0 | 1) => {
    if (asking) pick(listing, odd.key, [BATCH_SETUP, listing.setup][n][odd.key]);
  };
  const press = () => {
    const button = page.current?.querySelector<HTMLElement>(".p__main");
    if (button) button.click();
    else nudgeSetup();
  };
  // Keys belong to what is on top: the page's own do nothing while something covers it.
  const images = { ArrowRight: () => step(1), ArrowLeft: () => step(-1), f: () => flag(listing, big), z: () => setZoomed(!zoomed) };
  const close = () => (open ? setOpen(null) : setLarge(false));
  useKeys(
    finished
      ? large
        ? { ...images, Escape: close, Enter: close, " ": close }
        : {}
      : open
        ? { Escape: close, Enter: close, "?": close }
        : large
          ? { ...images, Escape: close, Enter: close, " ": close }
          : {
              ...images,
              Enter: press,
              j: () => go(at + 1),
              k: () => go(at - 1),
              " ": () => setLarge(true),
              Escape: () => setLook(null),
              1: () => choose(0),
              2: () => choose(1),
              "?": () => setOpen("batch"),
            },
  );

  if (finished)
    return (
      <div className="br s is-end" onMouseDown={keepEnterFree}>
        <header className="s-head">
          <Back />
          <h1>{BATCH.label}</h1>
        </header>
        <main className="s-end">
          <Finished review={review} />
        </main>
        <footer className="s-foot">
          <Send review={review} />
        </footer>
        {large && <Large review={review} />}
      </div>
    );

  return (
    <div className="br s" ref={page} onMouseDown={keepEnterFree}>
      <header className="s-head">
        <Back />
        <div className="s-name">
          <div>
            <h1>{BATCH.label}</h1>
            <FullEditor>Open listing in editor</FullEditor>
          </div>
          <SetupLine review={review} />
        </div>
        <Queue review={review} />
        <button
          type="button"
          className="s-count"
          aria-expanded={open === "batch"}
          title="See the whole batch, and the keys (?)"
          onClick={() => setOpen(open === "batch" ? null : "batch")}
        >
          <Standing review={review} />
          <CaretDownIcon weight="bold" />
          <kbd>?</kbd>
        </button>
        {open === "batch" && (
          <div className="s-pop is-batch">
            <Overview review={review} />
            <p className="s-keys">
              {KEYS.map(([keys, does]) => (
                <span key={does}>
                  {keys.split(" ").map((k) => (
                    <kbd key={k}>{k}</kbd>
                  ))}{" "}
                  {does}
                </span>
              ))}
            </p>
          </div>
        )}
      </header>

      {open && <div className="s-scrim" onClick={close} />}

      <main
        className={size.beside ? "s-main is-beside" : "s-main"}
        ref={size.ref}
        style={
          {
            "--wall": `${size.wall}px`,
            "--spare": `${size.spare}px`,
            "--picture": `${size.picture}px`,
            "--words": `${size.words}px`,
            "--photo": `${size.photo}px`,
            "--photos-across": size.photosAcross,
            "--colour": `${size.colour}px`,
            "--colours-across": size.coloursAcross,
          } as React.CSSProperties
        }
      >
        <section className="s-read">
          <div className="s-top">
            <button type="button" className="br-pic s-big" title="Larger (Space)" onClick={() => setLarge(true)}>
              {big.kind === "video" ? <Playing media={big} /> : <Picture media={big} zoomed={zoomed} />}
            </button>
            <About review={review} media={big} />
          </div>
          <Words
            key={`t-${listing.id}`}
            label="Title"
            className="is-title"
            value={listing.title}
            max={TITLE_MOST}
            onChange={(title) => patch(listing.id, { title })}
          />
          <Words
            key={`l-${listing.id}`}
            label="Description lead"
            value={listing.lead}
            onChange={(lead) => patch(listing.id, { lead })}
          />
        </section>

        <section className="s-wall" aria-label="Images">
          <div className="s-grid is-photos">
            {photos.map((m) => (
              <Tile key={m.id} {...tile(m)} chip={m === cover ? "First" : undefined} />
            ))}
          </div>
          <div className="b__head">
            <h2>
              {colours.length} {colours.length === 1 ? "colour" : "colours"}
            </h2>
            {cards.map((m) => (
              <button key={m.id} type="button" className="btn-quiet" title="The same on every listing" onClick={() => see(listing, m)}>
                {m.name}
              </button>
            ))}
            <button type="button" className="b__zoom" aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>
              {zoomed ? <MagnifyingGlassMinusIcon weight="bold" /> : <MagnifyingGlassPlusIcon weight="bold" />}
              {zoomed ? "Show whole shirts" : "Zoom all prints"} <kbd>Z</kbd>
            </button>
          </div>
          <div className="s-grid is-colours">
            {colours.map((m) => (
              <figure key={m.id}>
                <Tile {...tile(m)} />
                <figcaption>
                  {m.colour}
                  {m === cover && <b>, first</b>}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>

        <footer className="s-foot">
          <div className="s-tags">
            <button
              type="button"
              className="btn-quiet"
              aria-expanded={open === "tags"}
              onClick={() => setOpen(open === "tags" ? null : "tags")}
            >
              {listing.tags.length} tags <CaretDownIcon weight="bold" />
            </button>
            {open === "tags" && (
              <div className="s-pop is-tags">
                <TagList review={review} />
              </div>
            )}
          </div>
          <div className="s-act">
            {asking ? (
              <Choose review={review} listing={listing} />
            ) : (
              <>
                <Note review={review} />
                <MainButton review={review} />
              </>
            )}
          </div>
        </footer>
      </main>
      {large && <Large review={review} />}
    </div>
  );
}

function Back() {
  return (
    <button type="button" className="s-back" aria-label="Back to the batch" data-goto="batch-create-lofi/batch-summary">
      <ArrowLeftIcon weight="bold" />
    </button>
  );
}

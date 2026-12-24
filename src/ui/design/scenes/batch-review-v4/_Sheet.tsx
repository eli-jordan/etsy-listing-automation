// The listing as it reads: first image, title, lead down the left, every other image on one wall.
// Setup is one line under the batch's name; the button is always in the same corner.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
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

/** Garment, price and description of the listing on screen: a tick on each that is the batch's. */
export function SetupLine({ review }: { review: ReviewState }) {
  const { listing } = review;
  return (
    <button type="button" className="s-setup" title="Change in the listing editor" data-goto="batch-create-lofi/listing-from-batch">
      {SETUP.map(({ key, label }) => {
        const { name, about } = CHOICES[listing.setup[key]];
        const odd = listing.setup[key] !== BATCH_SETUP[key];
        return (
          <span key={key} aria-label={`${label}: ${name}, ${odd ? "not the batch's" : "same as the batch"}`} className={odd ? "is-odd" : ""}>
            {odd ? <WarningIcon weight="fill" /> : <CheckIcon weight="bold" />}
            {key === "pricing" ? `${name}, ${about}` : key === "description" ? `${name} description` : name}
          </span>
        );
      })}
    </button>
  );
}

export function Sheet({ start }: { start: Start }) {
  const review = useReview(start);
  const { listing, listings, at, go, look, setLook, large, setLarge, flagged, flag, reasons, edit, patch } = review;
  const { differs, pick, finished, zoomed, setZoomed, nudgeSetup, approved } = review;
  const size = useWall(listings);
  /** What is open over the page. */
  const [open, setOpen] = useState<"tags" | "batch" | null>(null);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(null), [at, finished]);

  const { cover, photos, colours, cards, shown } = groups(listing);
  const wrong = flagged(listing);
  const big = listing.media.find((m) => m.id === look) ?? cover;
  const isFlagged = wrong.includes(big);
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
    if (asking) pick(listing, { ...listing.setup, [odd.key]: [BATCH_SETUP, listing.setup][n][odd.key] });
  };
  const press = () => {
    const button = page.current?.querySelector<HTMLElement>(".p__main");
    if (button) button.click();
    else nudgeSetup();
  };
  useKeys(
    finished
      ? {}
      : {
          Enter: () => (large ? setLarge(false) : press()),
          ArrowRight: () => step(1),
          ArrowLeft: () => step(-1),
          j: () => go(at + 1),
          k: () => go(at - 1),
          " ": () => setLarge(!large),
          Escape: () => (open ? setOpen(null) : large ? setLarge(false) : setLook(null)),
          f: () => flag(listing, big),
          z: () => setZoomed(!zoomed),
          1: () => choose(0),
          2: () => choose(1),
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
      </div>
    );

  return (
    <div className="br s" ref={page} onMouseDown={keepEnterFree}>
      <header className="s-head">
        <Back />
        <div className="s-name">
          <h1>{BATCH.label}</h1>
          <SetupLine review={review} />
        </div>
        <Queue review={review} />
        <button
          type="button"
          className="s-count"
          aria-expanded={open === "batch"}
          title="See the whole batch"
          onClick={() => setOpen(open === "batch" ? null : "batch")}
        >
          <Standing review={review} />
          <CaretDownIcon weight="bold" />
        </button>
        {open === "batch" && (
          <div className="s-pop is-batch">
            <Overview review={review} />
          </div>
        )}
      </header>

      <main
        className="s-main"
        ref={size.ref}
        style={
          {
            "--wall": `${size.wall}px`,
            "--picture": `${size.picture}px`,
            "--photo": `${size.photo}px`,
            "--photos-across": size.photosAcross,
            "--colour": `${size.colour}px`,
            "--colours-across": size.coloursAcross,
          } as React.CSSProperties
        }
      >
        <section className="s-read">
          <button type="button" className="br-pic s-big" title="Larger (Space)" onClick={() => setLarge(true)}>
            <Playing media={big} />
          </button>
          <div className="s-bar">
            {isFlagged ? (
              <>
                <button type="button" className="is-flag" aria-label="Remove the flag" title="Remove the flag (F)" onClick={() => flag(listing, big)}>
                  <FlagIcon weight="fill" />
                </button>
                <Why key={big.id} review={review} media={big} />
              </>
            ) : (
              <>
                <b>{called(listing, big)}</b>
                <button type="button" onClick={() => flag(listing, big)}>
                  <FlagIcon weight="bold" /> Flag <kbd>F</kbd>
                </button>
              </>
            )}
            {big.kind !== "video" && big.kind !== "card" && (
              <button type="button" onClick={() => edit(listing, big)}>
                <PencilSimpleIcon weight="bold" /> Edit
              </button>
            )}
          </div>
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
        </section>

        <section className="s-wall" aria-label="Images">
          <div className="s-grid is-photos">
            {photos.map((m) => (
              <Tile key={m.id} {...tile(m)} />
            ))}
          </div>
          <div className="b__head">
            <h2>
              {colours.length} {colours.length === 1 ? "colour" : "colours"}
            </h2>
            <button type="button" className="b__zoom" aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>
              {zoomed ? <MagnifyingGlassMinusIcon weight="bold" /> : <MagnifyingGlassPlusIcon weight="bold" />}
              {zoomed ? "Show the whole shirts" : "Zoom the prints"} <kbd>Z</kbd>
            </button>
          </div>
          <div className="s-grid is-colours">
            {colours.map((m) => (
              <figure key={m.id}>
                <Tile {...tile(m)} chip={m === cover ? "First" : undefined} />
                <figcaption>{m.colour}</figcaption>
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
          <span className="s-cards" title="The same on every listing">
            {cards.map((m) => (
              <button
                key={m.id}
                type="button"
                className="br-pic"
                aria-label={m.name}
                onClick={() => {
                  setLook(m.id);
                  setLarge(true);
                }}
              >
                <img src={m.src} alt="" />
              </button>
            ))}
          </span>
          <div className="s-act">
            {asking ? (
              <Choose review={review} />
            ) : (
              <>
                {(wrong.length === 0 || approved.has(listing.id)) && <Note review={review} />}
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

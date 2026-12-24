// The listing as it reads: first image, title, lead down the left, every other image on one wall.
// Setup is one line under the batch's name; the button is always in the same corner.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { MagnifyingGlassMinusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassMinus";
import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { PushPinIcon } from "@phosphor-icons/react/dist/csr/PushPin";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useEffect, useRef, useState } from "react";
import { BATCH, BATCH_SETUP, CHOICES, type Media } from "./_fixtures";
import {
  groups,
  keepEnterFree,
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
import { Big, Cards, Choose, Finished, Large, MainButton, Note, Overview, Queue, Send, Standing, Why } from "./_pieces";

/** Garment, price and description of the listing on screen: a tick on each that is the batch's, and
 * amber on one that isn't, which points at its question. One that was kept is pinned, not ticked: a
 * tick means the same as every other listing. */
export function SetupLine({ review, onOdd = review.nudgeSetup }: { review: ReviewState; onOdd?: () => void }) {
  const { listing, differs, unpick, flagged } = review;
  const open = differs(listing).map((d) => d.key);
  const held = flagged(listing).length > 0;
  return (
    <div className="s-setup">
      {SETUP.map(({ key, label }) => {
        const { name, about } = CHOICES[listing.setup[key]];
        const says = key === "pricing" ? `${name}, ${about}` : key === "description" ? `${name} description` : name;
        return listing.setup[key] === BATCH_SETUP[key] ? (
          <span key={key} title={`${label}, same as the batch`}>
            <CheckIcon weight="bold" /> {says}
          </span>
        ) : open.includes(key) && held ? (
          <span key={key} className="is-open" title="Asked about once the flagged image is fixed">
            <WarningIcon weight="fill" /> {says}
          </span>
        ) : open.includes(key) ? (
          <button key={key} type="button" className="is-open" title={`${label}, not the batch's`} onClick={onOdd}>
            <WarningIcon weight="fill" /> {says}
          </button>
        ) : (
          <button key={key} type="button" className="is-kept" title={`${label}, not the batch's, and you kept it. Click to choose again.`} onClick={() => unpick(listing)}>
            <PushPinIcon weight="fill" /> {says}, <b>kept</b>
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

const KEYS = [
  ["↵", "approve, next"],
  ["F", "flag"],
  ["1 2 3 4", "say what is wrong"],
  ["1 2", "pick a price"],
  ["Z", "zoom all prints"],
  ["← →", "images"],
  ["Space", "larger"],
  ["K J", "listing before, after"],
  ["Esc", "close"],
  ["?", "this list"],
];

/** The last screen's heading, over both of its columns. */
const END_HEAD = 62;

export function Sheet({ start }: { start: Start }) {
  const review = useReview(start);
  const { listing, listings, at, go, look, setLook, large, setLarge, flagged, flag, asking: whyOpen, ask, fold, reasons, patch } = review;
  const { differs, pick, finished, zoomed, setZoomed, nudgeSetup, typing, setTyping } = review;
  const size = useWall(listings, at, finished, typing);
  /** What is open over the page. */
  const [open, setOpen] = useState<"tags" | "batch" | null>(null);
  const page = useRef<HTMLDivElement>(null);
  useEffect(() => setOpen(null), [at, finished]);

  const { cover, photos, colours, shown } = groups(listing);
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
  /** The numbers say what is wrong while the reasons stand open, and otherwise answer the price. */
  const number = (n: number) => () => {
    if (!wrong.includes(big)) return n < 2 && !large ? choose(n as 0 | 1) : undefined;
    // The one on top, when the large view is open.
    const why = [...document.querySelectorAll(".why")].pop();
    why?.querySelectorAll("button")[n]?.click();
  };
  const numbers = { 1: number(0), 2: number(1), 3: number(2), 4: number(3) };
  const images = { ...numbers, ArrowRight: () => step(1), ArrowLeft: () => step(-1), f: () => (wrong.includes(big) && !whyOpen && !large ? ask() : flag(listing, big)), z: () => setZoomed(!zoomed) };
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
              Escape: () => (whyOpen ? fold() : setLook(null)),
              "?": () => setOpen("batch"),
            },
  );

  const style = {
    "--edge": `${size.edge}px`,
    "--between": `${size.between}px`,
    "--wall": `${size.wall}px`,
    "--spare": `${size.spare}px`,
    "--picture": `${size.picture}px`,
    "--photo": `${size.photo}px`,
    "--photos-across": size.photosAcross,
    "--colour": `${size.colour}px`,
    "--colours-across": size.coloursAcross,
  } as React.CSSProperties;

  if (finished) {
    const all = review.approved.size === listings.length;
    return (
      <div className="br s is-end" onMouseDown={keepEnterFree} style={style}>
        <header className="s-head">
          <Back />
          <h1>{BATCH.label}</h1>
        </header>
        <main className="s-end" ref={size.ref}>
          <Finished
            review={review}
            room={{ wide: all ? size.picture + size.between + size.wall : size.wall, high: size.room.h - END_HEAD }}
          />
          <footer className="s-foot">
            <Send review={review} />
          </footer>
        </main>
        {large && <Large review={review} />}
      </div>
    );
  }

  return (
    <div
      className={`br s ${open ? "is-open" : ""}`}
      ref={page}
      onMouseDown={keepEnterFree}
      style={style}
    >
      <header className="s-head">
        <Back />
        <div className="s-name">
          <div>
            <h1>{BATCH.label}</h1>
            <FullEditor>Open this listing in the editor</FullEditor>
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

      <main className="s-main" ref={size.ref}>
        <section className={size.long ? "s-read is-long" : "s-read"}>
          <Big review={review} media={big} zoomed={zoomed} onLarger={() => setLarge(true)} />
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
        </section>

        {/* Beside the picture, over the gap and one small image, so that nothing stands on the shirt. */}
        {wrong.includes(big) && whyOpen && !large && (
          <div className="s-why" role="group" aria-label="What is wrong?">
            <b>What is wrong?</b>
            <Why key={big.id} review={review} media={big} />
          </div>
        )}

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
            <Cards review={review} />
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

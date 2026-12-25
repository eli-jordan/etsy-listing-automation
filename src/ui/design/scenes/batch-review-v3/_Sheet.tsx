// The listing as it reads: first image, title, lead down the left, every other image on one wall.
// Setup is one line under the batch's name; the button is always in the same corner.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowsOutSimpleIcon } from "@phosphor-icons/react/dist/csr/ArrowsOutSimple";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useRef, useState } from "react";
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
import { Finished, Large, MainButton, Note, Queue, Send } from "./_pieces";

/** Garment, price and description of the listing on screen, under the batch's name. */
export function SetupLine({ review }: { review: ReviewState }) {
  const { listing } = review;
  const same = SETUP.every(({ key }) => listing.setup[key] === BATCH_SETUP[key]);
  return (
    <span className="s-setup">
      {same && <CheckIcon weight="bold" aria-label="Same as the batch" />}
      {SETUP.map(({ key, label }) => {
        const { name, about } = CHOICES[listing.setup[key]];
        const odd = listing.setup[key] !== BATCH_SETUP[key];
        return (
          <span key={key} title={label} className={odd ? "is-odd" : ""}>
            {odd && <WarningIcon weight="fill" />}
            {key === "pricing" ? `${name}, ${about}` : key === "description" ? `${name} description` : name}
          </span>
        );
      })}
    </span>
  );
}

/** A setup that differs, as one question with two answers. */
export function Differs({ review }: { review: ReviewState }) {
  const { listing, differs, pick, nudge } = review;
  const [odd] = differs(listing);
  if (!odd) return null;
  const here = CHOICES[listing.setup[odd.key]];
  const batch = CHOICES[BATCH_SETUP[odd.key]];
  return (
    <div key={nudge} className={nudge ? "s-odd is-nudged" : "s-odd"}>
      <p>
        <WarningIcon weight="fill" /> Not the batch's {odd.what}
      </p>
      <button type="button" onClick={() => pick(listing, { ...listing.setup, [odd.key]: BATCH_SETUP[odd.key] })}>
        Use {batch.about} <kbd>1</kbd>
      </button>
      <button type="button" onClick={() => pick(listing, listing.setup)}>
        Keep {here.about} <kbd>2</kbd>
      </button>
    </div>
  );
}

/** What was picked, with the way back. */
export function Picked({ review }: { review: ReviewState }) {
  const { listing, picked, unpick, approved } = review;
  const was = picked[listing.id];
  if (!was || approved.has(listing.id)) return null;
  const { key } = SETUP.find((s) => was[s.key] !== BATCH_SETUP[s.key]) ?? SETUP[0];
  return (
    <div className="p__note">
      <CheckIcon weight="bold" />
      {listing.setup[key] === BATCH_SETUP[key]
        ? `Now ${CHOICES[BATCH_SETUP[key]].about}, like the batch`
        : `Keeping ${CHOICES[was[key]].about}`}
      <button type="button" className="btn-link" onClick={() => unpick(listing)}>
        Undo
      </button>
    </div>
  );
}

export function Sheet({ start }: { start: Start }) {
  const review = useReview(start);
  const { listing, listings, at, go, look, setLook, large, setLarge, flagged, flag, edit, patch } = review;
  const { differs, pick, picked, finished, zoomed, setZoomed, approved } = review;
  const size = useWall(listings);
  const [passing, setPassing] = useState<Media | null>(null);
  const [tags, setTags] = useState(false);
  const over = useRef<Media | null>(null);
  const wait = useRef(0);
  const { cover, photos, colours, cards, shown } = groups(listing);
  const wrong = flagged(listing);
  const kept = listing.media.find((m) => m.id === look) ?? cover;
  const big = (passing && listing.media.includes(passing) && passing) || kept;

  /** Resting on an image shows it big; a pointer on its way to the button doesn't. */
  const hover = (m: Media | null) => {
    over.current = m;
    window.clearTimeout(wait.current);
    wait.current = window.setTimeout(() => setPassing(m), 90);
  };
  const tile = (m: Media) => ({
    media: m,
    flagged: wrong.includes(m),
    now: kept === m,
    zoomed,
    onLook: () => setLook(m.id),
    onFlag: () => flag(listing, m),
    onHover: (on: boolean) => hover(on ? m : null),
  });

  const i = Math.max(0, shown.indexOf(kept));
  const step = (by: number) => setLook(shown[(i + by + shown.length) % shown.length].id);
  const choose = (n: 0 | 1) => {
    const [odd] = differs(listing);
    if (odd) pick(listing, { ...listing.setup, [odd.key]: [BATCH_SETUP, listing.setup][n][odd.key] });
  };
  useKeys(
    finished
      ? {}
      : {
          Enter: () => (large ? setLarge(false) : document.querySelector<HTMLElement>(".p__main")?.click()),
          ArrowRight: () => step(1),
          ArrowLeft: () => step(-1),
          j: () => go(at + 1),
          k: () => go(at - 1),
          " ": () => setLarge(!large),
          Escape: () => (large ? setLarge(false) : setLook(null)),
          f: () => flag(listing, (!large && over.current) || kept),
          z: () => setZoomed(!zoomed),
          1: () => choose(0),
          2: () => choose(1),
        },
  );
  const odd = differs(listing).length > 0;

  return (
    <div className="br s" onMouseDown={keepEnterFree}>
      <header className="s-head">
        <button type="button" className="s-back" aria-label="Back to the batch" data-goto="batch-create-lofi/batch-summary">
          <ArrowLeftIcon weight="bold" />
        </button>
        <div className="s-name">
          <h1>{BATCH.label}</h1>
          {!finished && <SetupLine review={review} />}
        </div>
        {!finished && (
          <>
            <Queue review={review} flat />
            <span className="s-count">
              <b>{approved.size}</b> of {listings.length} approved
            </span>
          </>
        )}
      </header>

      {finished ? (
        <main className="s-end" ref={size.ref}>
          <Finished review={review}>
            <Send review={review} />
          </Finished>
        </main>
      ) : (
        <>
          <main
            className="s-main"
            ref={size.ref}
            style={{ "--cell": `${size.cell}px`, "--across": size.across, "--picture": `${size.picture}px` } as React.CSSProperties}
          >
            {large ? (
              <Large review={review} />
            ) : (
              <>
                <section className="s-read">
                  <button type="button" className="br-pic s-big" aria-label="Larger" onClick={() => setLarge(true)}>
                    <Playing media={big} />
                  </button>
                  <div className="s-bar">
                    <b>{called(listing, big)}</b>
                    <button type="button" aria-pressed={wrong.includes(big)} onClick={() => flag(listing, big)}>
                      <FlagIcon weight={wrong.includes(big) ? "fill" : "bold"} />
                      {wrong.includes(big) ? "Flagged" : "Flag"}
                    </button>
                    {big.kind !== "video" && (
                      <button type="button" onClick={() => edit(listing, big)}>
                        <PencilSimpleIcon weight="bold" /> Edit
                      </button>
                    )}
                    <button type="button" aria-label="Larger" title="Larger (Space)" onClick={() => setLarge(true)}>
                      <ArrowsOutSimpleIcon weight="bold" />
                    </button>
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
                  <div className="s-grid">
                    <Tile {...tile(cover)} chip="First" />
                    {photos.map((m) => (
                      <Tile key={m.id} {...tile(m)} />
                    ))}
                    <div className="s-shared">
                      <span>On every listing</span>
                      {cards.map((m) => (
                        <Tile key={m.id} {...tile(m)} />
                      ))}
                    </div>
                  </div>
                  <div className="b__head">
                    <h2>Each colour</h2>
                    <button type="button" className="b__zoom" aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>
                      <MagnifyingGlassPlusIcon weight="bold" /> Zoom the prints <kbd>Z</kbd>
                    </button>
                  </div>
                  <div className="s-grid">
                    {colours.map((m) => (
                      <figure key={m.id}>
                        <Tile {...tile(m)} />
                        <figcaption>{m.colour}</figcaption>
                      </figure>
                    ))}
                  </div>
                </section>
              </>
            )}
          </main>

          <footer className="s-foot">
            <div className="s-tags">
              <button type="button" className="btn-quiet" aria-expanded={tags} onClick={() => setTags(!tags)}>
                {listing.tags.length} tags <CaretDownIcon weight="bold" />
              </button>
              {tags && <TagList review={review} />}
            </div>
            <button type="button" className="btn-quiet" data-goto="batch-create-lofi/listing-from-batch">
              Open in editor
            </button>
            <div className="s-act">
              {odd ? <Differs review={review} /> : picked[listing.id] ? <Picked review={review} /> : <Note review={review} />}
              <MainButton review={review} hint={!large} />
            </div>
          </footer>
        </>
      )}
    </div>
  );
}

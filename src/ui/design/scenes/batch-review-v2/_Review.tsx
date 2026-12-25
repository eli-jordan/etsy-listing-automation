// One listing at a time: its pictures, then its words, then one button.
import { ArrowDownIcon } from "@phosphor-icons/react/dist/csr/ArrowDown";
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowUpIcon } from "@phosphor-icons/react/dist/csr/ArrowUp";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useRef } from "react";
import { BATCH, type Media } from "./_fixtures";
import {
  describe,
  groups,
  keepEnterFree,
  Picture,
  Playing,
  type ReviewState,
  SetupCheck,
  short,
  type Start,
  Tags,
  Tile,
  useBoard,
  useKeys,
  useReview,
  Words,
} from "./_parts";

const EDITOR = "batch-create-lofi/listing-from-batch";

/** Every listing in the batch by its cover, with what has been decided. */
function Queue({ review }: { review: ReviewState }) {
  const { listings, at, go, approved, flagged, differs, finished } = review;
  const now = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    now.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [at]);
  return (
    <nav className="q" aria-label="Listings in this batch">
      {listings.map((l, i) => {
        const [mark, says] = approved.has(l.id)
          ? ["is-approved", "approved"]
          : flagged(l).length > 0
            ? ["is-flagged", "to fix"]
            : differs(l).length > 0
              ? ["is-odd", "price differs"]
              : ["", ""];
        return (
          <button
            key={l.id}
            ref={i === at ? now : undefined}
            type="button"
            className={`q__one ${mark}`}
            aria-current={(i === at && !finished) || undefined}
            aria-label={says ? `${l.name}, ${says}` : l.name}
            title={says ? `${l.name}, ${says}` : l.name}
            onClick={() => go(i)}
          >
            <img src={l.media[0].src} alt="" />
            {mark && (
              <span className="q__mark">
                {mark === "is-approved" && <CheckIcon weight="bold" />}
                {mark === "is-flagged" && <FlagIcon weight="fill" />}
                {mark === "is-odd" && <WarningIcon weight="fill" />}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

function Head({ review, children }: { review: ReviewState; children?: React.ReactNode }) {
  const { listings, approved, flagged, differs, go } = review;
  const toFix = listings.filter((l) => flagged(l).length > 0).length;
  const odd = listings.findIndex((l) => differs(l).length > 0);
  return (
    <header className="r-head">
      <button type="button" className="r-back" data-goto="batch-create-lofi/batch-summary">
        <ArrowLeftIcon weight="bold" /> {BATCH.label}
      </button>
      {children}
      <div className="r-count">
        {odd !== -1 && (
          <button type="button" className="r-odd" onClick={() => go(odd)}>
            <WarningIcon weight="fill" /> 1 price differs
          </button>
        )}
        {toFix > 0 && <span>{toFix} to fix</span>}
        <span>
          <b>{approved.size}</b> of {listings.length} approved
        </span>
      </div>
    </header>
  );
}

/** The listing just approved, with the way back, for a few seconds. */
export function Undo({ review }: { review: ReviewState }) {
  const { listings, last, clearLast, unapprove } = review;
  const l = listings.find((each) => each.id === last);
  useEffect(() => {
    if (!last) return;
    const wait = setTimeout(clearLast, 6000);
    return () => clearTimeout(wait);
  }, [last]);
  if (!l) return null;
  return (
    <div className="r-undo" role="status" key={l.id}>
      <CheckIcon weight="bold" /> {l.name} approved
      <button type="button" onClick={() => unapprove(l.id)}>
        Undo
      </button>
    </div>
  );
}

/** The words, the setup and the one button. Enter always presses the button. */
export function MainButton({ review, hint = true }: { review: ReviewState; hint?: boolean }) {
  const { listing, approved, approve, setAside, flagged, differs, unapprove } = review;
  const wrong = flagged(listing).length;
  const odd = differs(listing).length > 0;
  const key = hint && <kbd>↵</kbd>;
  if (approved.has(listing.id))
    return (
      <div className="p__done">
        <span>
          <CheckIcon weight="bold" /> Approved
        </span>
        <button type="button" className="btn-link" onClick={() => unapprove(listing.id)}>
          Undo
        </button>
      </div>
    );
  if (wrong > 0)
    return (
      <button type="button" className="btn p__main is-aside" onClick={setAside}>
        <FlagIcon weight="fill" /> Set aside, {wrong} to fix {key}
      </button>
    );
  return (
    <button type="button" className="btn btn-primary p__main" disabled={odd} onClick={approve}>
      {odd ? (
        "Pick a price to approve"
      ) : (
        <>
          <CheckIcon weight="bold" /> Approve and next {key}
        </>
      )}
    </button>
  );
}

function Panel({ review, viewer }: { review: ReviewState; viewer: boolean }) {
  const { listing, at, go, patch, look } = review;
  return (
    <aside className="p">
      <div className="p__words">
        <Words
          key={`t-${listing.id}`}
          label="Title"
          className="is-title"
          value={listing.title}
          max={140}
          onChange={(title) => patch(listing.id, { title })}
        />
        <Words
          key={`l-${listing.id}`}
          label="Description lead"
          value={listing.lead}
          onChange={(lead) => patch(listing.id, { lead })}
        />
      </div>
      <div className="p__foot">
        <SetupCheck review={review} />
        <Tags key={listing.id} tags={listing.tags} />
        <MainButton review={review} hint={viewer || look === null} />
        <div className="p__more">
          <button type="button" className="btn-quiet" title="Previous listing (↑)" onClick={() => go(at - 1)}>
            <ArrowUpIcon /> Previous
          </button>
          <button type="button" className="btn-quiet" title="Next listing (↓)" onClick={() => go(at + 1)}>
            <ArrowDownIcon /> Next
          </button>
          <button type="button" className="btn-quiet p__editor" data-goto={EDITOR}>
            Open in editor
          </button>
        </div>
      </div>
    </aside>
  );
}

export function PictureTools({ review, media }: { review: ReviewState; media: Media }) {
  const { listing, flagged, flag } = review;
  const on = flagged(listing).includes(media);
  return (
    <span className="t">
      <button
        type="button"
        className={on ? "t__one is-on" : "t__one"}
        aria-pressed={on}
        onClick={() => flag(listing, media)}
      >
        <FlagIcon weight={on ? "fill" : "bold"} /> {on ? "Flagged" : "Flag"} <kbd>F</kbd>
      </button>
      {media.kind !== "video" && (
        <button type="button" className="t__one" data-goto={EDITOR}>
          <PencilSimpleIcon weight="bold" /> Edit image
        </button>
      )}
    </span>
  );
}

function Board({ review, viewer }: { review: ReviewState; viewer: boolean }) {
  const { listing, look, setLook, flagged, flag } = review;
  const { cover, photos, colours, cards } = groups(listing);
  const size = useBoard(colours.length);
  const wrong = flagged(listing);
  const place = (m: Media) => listing.media.indexOf(m);
  const tile = (m: Media) => ({
    media: m,
    flagged: wrong.includes(m),
    now: viewer && look === place(m),
    onLook: () => setLook(viewer && look === place(m) ? null : place(m)),
    onFlag: () => flag(listing, m),
  });
  const shown = viewer && look !== null ? listing.media[look] : cover;
  return (
    <section className="b" ref={size.ref} aria-label="Images">
      <div className="b__in" style={{ "--cell": `${size.cell}px`, "--tile": `${size.tile}px` } as React.CSSProperties}>
        <div className="b__top">
          <span className={`b__cover ${wrong.includes(shown) ? "is-flagged" : ""}`}>
            <button type="button" className="br-pic" aria-label="Look closer" onClick={() => setLook(viewer ? null : 0)}>
              <Playing media={shown} />
            </button>
            <span className="br-chip">
              {shown === cover ? (
                <>
                  <b>First image</b> {cover.colour}
                </>
              ) : (
                <b>{shown.kind === "video" ? "Video" : short(shown)}</b>
              )}
            </span>
            <PictureTools review={review} media={shown} />
          </span>
          <div className="b__photos" style={{ gridTemplateColumns: `repeat(${size.cols}, var(--cell))` }}>
            {photos.map((m) => (
              <Tile key={m.id} {...tile(m)} />
            ))}
            <div className="b__cards">
              <h2>On every listing</h2>
              {cards.map((m) => (
                <Tile key={m.id} {...tile(m)} />
              ))}
            </div>
          </div>
        </div>
        <h2>Each colour</h2>
        <div className="b__colours" style={{ gridTemplateColumns: `repeat(${size.across}, var(--tile))` }}>
          {colours.map((m) => (
            <figure key={m.id}>
              <Tile {...tile(m)} />
              <figcaption>{m.colour}</figcaption>
            </figure>
          ))}
        </div>
      </div>
      {!viewer && look !== null && <Large review={review} />}
    </section>
  );
}

/** One picture as large as the room allows, with the rest along the bottom. */
function Large({ review }: { review: ReviewState }) {
  const { listing, look, setLook, flagged } = review;
  const m = listing.media[look ?? 0];
  const go = (by: number) => setLook(((look ?? 0) + by + listing.media.length) % listing.media.length);
  return (
    <div className="l" role="dialog" aria-label={describe(m)}>
      <div className="l__bar">
        <b>{describe(m)}</b>
        <PictureTools review={review} media={m} />
        <button type="button" className="l__close" onClick={() => setLook(null)}>
          <XIcon weight="bold" /> Close
        </button>
      </div>
      <div className="l__stage">
        <button type="button" className="l__go" aria-label="Previous image" onClick={() => go(-1)}>
          <ArrowLeftIcon weight="bold" />
        </button>
        <span className="br-pic">
          <Playing media={m} />
        </span>
        <button type="button" className="l__go" aria-label="Next image" onClick={() => go(1)}>
          <ArrowRightIcon weight="bold" />
        </button>
      </div>
      <div className="l__rail">
        {listing.media.map((each, i) => (
          <button
            key={each.id}
            type="button"
            className={`br-pic ${flagged(listing).includes(each) ? "is-flagged" : ""}`}
            aria-label={describe(each)}
            aria-current={i === look || undefined}
            onClick={() => setLook(i)}
          >
            <img src={each.src} alt="" />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Everything has been looked at: what goes to Etsy, and what still needs a hand. */
export function Finished({ review }: { review: ReviewState }) {
  const { listings, approved, flagged, go, unapprove } = review;
  const toFix = listings.filter((l) => flagged(l).length > 0);
  const ready = listings.filter((l) => approved.has(l.id));
  const all = ready.length === listings.length;
  return (
    <section className="f">
      <div className="f__head">
        <h1>{all ? `All ${ready.length} approved` : `${ready.length} approved, ${toFix.length} to fix`}</h1>
        <button type="button" className="btn btn-primary f__go" data-goto="batch-deploy-lofi/review">
          Deploy {ready.length} drafts to Etsy <ArrowRightIcon weight="bold" />
        </button>
      </div>
      {toFix.map((l) => (
        <article key={l.id} className="f__fix">
          <div>
            <h2>{l.name}</h2>
            <p>{flagged(l).length === 1 ? "1 image flagged" : `${flagged(l).length} images flagged`}</p>
          </div>
          {flagged(l).map((m) => (
            <div key={m.id} className="f__image">
              <span className="br-pic">
                <Picture media={m} />
              </span>
              <span>
                {describe(m)}
                <button type="button" className="btn btn-secondary btn-sm" data-goto={EDITOR}>
                  <PencilSimpleIcon /> Edit image
                </button>
              </span>
            </div>
          ))}
          <button type="button" className="btn-quiet" onClick={() => go(listings.indexOf(l))}>
            Review again
          </button>
        </article>
      ))}
      <ul className="f__ready">
        {ready.map((l) => (
          <li key={l.id}>
            <button type="button" className="br-pic" title={`${l.name}: look again`} onClick={() => unapprove(l.id)}>
              <img src={l.media[0].src} alt="" />
              <span className="q__mark">
                <CheckIcon weight="bold" />
              </span>
            </button>
            {l.name}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Review({ start, layout }: { start: Start; layout: "queue" | "strip" }) {
  const review = useReview(start);
  const { listing, listings, at, go, look, setLook, approved, approve, setAside, flagged, flag, differs } = review;
  const viewer = layout === "queue";
  const media = listing.media;
  const enter = () => {
    if (!viewer && look !== null) return setLook(null);
    if (differs(listing).length > 0)
      return document.querySelector<HTMLElement>("[data-first-choice]")?.focus();
    if (flagged(listing).length > 0) return setAside();
    if (approved.has(listing.id)) return go(at + 1);
    approve();
  };
  const step = (by: number) => setLook(((look ?? 0) + by + media.length) % media.length);
  useKeys(
    review.finished
      ? {}
      : {
          Enter: enter,
          ArrowDown: () => go(at + 1),
          ArrowUp: () => go(at - 1),
          ArrowRight: () => step(1),
          ArrowLeft: () => step(-1),
          f: () => flag(listing, media[look ?? 0]),
          Escape: () => setLook(null),
        },
  );
  return (
    <div className={`br r is-${layout}`} onMouseDown={keepEnterFree}>
      <Head review={review}>
        {!viewer && <Queue review={review} />}
        <Undo review={review} />
      </Head>
      <main className="r-main">
        {viewer && !review.finished && <Queue review={review} />}
        {review.finished ? (
          <Finished review={review} />
        ) : (
          <>
            <Board review={review} viewer={viewer} />
            <Panel review={review} viewer={viewer} />
          </>
        )}
      </main>
    </div>
  );
}

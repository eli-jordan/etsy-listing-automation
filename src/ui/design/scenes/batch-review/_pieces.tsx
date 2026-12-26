// The pieces the laptop and the phone share: the batch by its first images, the one button, what a
// flag asks, the price question, the large view and the last screen.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowUUpLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowUUpLeft";
import { ArrowsOutIcon } from "@phosphor-icons/react/dist/csr/ArrowsOut";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CurrencyDollarIcon } from "@phosphor-icons/react/dist/csr/CurrencyDollar";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { MagnifyingGlassMinusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassMinus";
import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useRef, useState } from "react";
import { BATCH_SETUP, CHOICES, type Listing, type Media } from "./_fixtures";
import {
  called,
  describe,
  editable,
  shared,
  groups,
  Mark,
  Picture,
  Playing,
  type ReviewState,
  SETUP,
  TITLE_MOST,
  useMore,
} from "./_parts";

/** A listing by its first image, with what has been decided about it. */
function Thumb({ review, index }: { review: ReviewState; index: number }) {
  const { listings, at, go, approved, flagged, differs } = review;
  const l = listings[index];
  const [odd] = differs(l);
  const [mark, says] = approved.has(l.id)
    ? ["is-approved", "approved"]
    : flagged(l).length > 0
      ? ["is-flagged", "flagged"]
      : odd
        ? ["is-odd", `${odd.what} to check`]
        : ["", ""];
  return (
    <button
      type="button"
      className={`q__one ${mark}`}
      aria-current={index === at || undefined}
      aria-label={says ? `${l.name}, ${says}` : l.name}
      title={says ? `${l.name}, ${says}` : l.name}
      onClick={() => go(index)}
    >
      <img src={l.media[0].src} alt="" />
      {mark && (
        <span className="q__mark">
          {mark === "is-approved" && <CheckIcon weight="bold" />}
          {mark === "is-flagged" && <FlagIcon weight="fill" />}
          {mark === "is-odd" &&
            (odd?.key === "pricing" ? <CurrencyDollarIcon weight="bold" /> : <WarningIcon weight="fill" />)}
        </span>
      )}
    </button>
  );
}

/** The batch as one strip that keeps the current listing in the middle. */
export function Queue({ review }: { review: ReviewState }) {
  const { listings, at } = review;
  const list = useRef<HTMLElement>(null);
  const [more, setMore] = useState("");
  const look = () => {
    const el = list.current;
    if (!el) return;
    const before = el.scrollLeft > 2;
    const after = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
    setMore(`${before ? "has-before" : ""} ${after ? "has-after" : ""}`);
  };
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const middle = () => {
      const one = el.querySelector<HTMLElement>("[aria-current]");
      if (one) el.scrollTo({ left: one.offsetLeft - (el.clientWidth - one.offsetWidth) / 2, behavior: "instant" });
      look();
    };
    middle();
    const size = new ResizeObserver(middle);
    size.observe(el);
    return () => size.disconnect();
  }, [at]);
  return (
    <nav className={`q ${more}`} aria-label="Listings in this batch" ref={list} onScroll={look}>
      {listings.map((l, i) => (
        <Thumb key={l.id} review={review} index={i} />
      ))}
    </nav>
  );
}

/** The whole batch at once, to go anywhere in it. */
export function Overview({ review }: { review: ReviewState }) {
  return (
    <div className={review.listings.length > 15 ? "q-all is-long" : "q-all"}>
      {review.listings.map((l, i) => (
        <figure
          key={l.id}
          className={review.flagged(l).length > 0 || review.differs(l).length > 0 ? "is-waiting" : ""}
        >
          <Thumb review={review} index={i} />
          <figcaption>{l.name}</figcaption>
        </figure>
      ))}
    </div>
  );
}

/** "3 of 10 approved", and anything in the batch that is waiting for the seller. A phone's header has
 * no room for more than one kind of thing in full. */
export function Standing({ review }: { review: ReviewState }) {
  const { listings, approved, flagged, differs } = review;
  const wrong = listings.filter((l) => flagged(l).length > 0).length;
  const odd = SETUP.map(({ key, what }) => ({
    what,
    n: listings.filter((l) => differs(l).some((d) => d.key === key)).length,
  })).filter(({ n }) => n > 0);
  return (
    <span className="q-say">
      <span>
        <b>{approved.size}</b> of {listings.length} approved
      </span>
      {(wrong > 0 || odd.length > 0) && (
        <span className="q-say__need">
          {[
            wrong > 0 && `${wrong} flagged`,
            ...odd.map(({ what, n }) => `${n} ${what} to check`),
          ]
            .filter(Boolean)
            .join(", ")}
        </span>
      )}
    </span>
  );
}

/** What was just approved or picked, or why there is nothing to approve, beside the button. A phone has
 * no room for the sentence, so there the way back is a button that says what it takes back. */
export function Note({ review, brief = false }: { review: ReviewState; brief?: boolean }) {
  const { listings, listing, approved, last, clearLast, unapprove, picked, unpick, flagged, typing } = review;
  const before = listings.find((l) => l.id === last);
  useEffect(() => {
    // On a phone the button would grow by itself: there Undo goes when the images are asked for.
    if (!last || brief) return;
    const wait = setTimeout(clearLast, 8000);
    return () => clearTimeout(wait);
  }, [last, brief]);
  if (typing) return null;
  const here = approved.has(listing.id);
  const held = flagged(listing).length > 0;
  const part = SETUP.find((s) => picked[listing.id]?.[s.key] !== undefined);
  let says = "";
  let what = "";
  let undo: (() => void) | undefined;
  // A price picked on a flagged listing can still be asked again in the setup line.
  if (held) says = "Held back until it's fixed";
  else if (part && !here) {
    what = CHOICES[listing.setup[part.key]].name;
    says = listing.setup[part.key] === BATCH_SETUP[part.key] ? `Using ${what}` : `${what} kept`;
    undo = () => unpick(listing);
  } else if (here || before) {
    what = here ? "approval" : (before?.name ?? "");
    says = here ? "Approved" : `${what} approved`;
    undo = () => unapprove(here ? listing.id : last!);
  }
  if (brief && !says) return null;
  if (brief)
    return (
      <div className="p__brief" role="status">
        {undo ? (
          <button type="button" aria-label={`${says}. Undo`} onClick={undo}>
            <b>Undo</b>
            <span>{what}</span>
          </button>
        ) : (
          says
        )}
      </div>
    );
  return (
    <div className="p__note" role="status">
      {undo && <CheckIcon weight="bold" />} {says}
      {undo && (
        <button type="button" className="btn-link" onClick={undo}>
          Undo
        </button>
      )}
    </div>
  );
}

/** A setup that isn't the batch's, as one question with two named answers. They stand where the
 * button stands, because there is nothing to approve until one is picked. */
export function Choose({
  review,
  listing,
  nudge = review.nudge,
}: {
  review: ReviewState;
  listing: Listing;
  nudge?: number;
}) {
  const { differs, pick } = review;
  const [odd] = differs(listing);
  if (!odd) return null;
  const batch = CHOICES[BATCH_SETUP[odd.key]];
  const here = CHOICES[listing.setup[odd.key]];
  return (
    <div key={nudge} className={nudge ? "s-odd is-nudged" : "s-odd"}>
      <p>
        <span>Which </span>
        {odd.what}?
      </p>
      <button type="button" title="The same as the rest of the batch" onClick={() => pick(listing, odd.key, BATCH_SETUP[odd.key])}>
        <span>
          <b>Use {batch.name}</b>
          {batch.about}
        </span>
        <kbd>1</kbd>
      </button>
      <button type="button" title="What this listing has now" onClick={() => pick(listing, odd.key, listing.setup[odd.key])}>
        <span>
          <b>Keep {here.name}</b>
          {here.about}
        </span>
        <kbd>2</kbd>
      </button>
    </div>
  );
}

/** The one button. What it says is what Enter does. Approved or flagged, a listing is decided and all
 * that is left is the next one. */
export function MainButton({ review }: { review: ReviewState }) {
  const { listing, approved, approve, flagged, waiting, onward } = review;
  const rest = waiting.length > 0;
  if (approved.has(listing.id) || flagged(listing).length > 0)
    return (
      <button type="button" className="btn btn-secondary p__main" onClick={onward}>
        {rest ? "Next" : "Finish"} <kbd>↵</kbd>
      </button>
    );

  if (listing.title.length > TITLE_MOST)
    return (
      <button
        type="button"
        className="btn p__main is-waiting"
        onClick={() => document.querySelector<HTMLElement>(".is-title textarea")?.focus()}
      >
        Shorten the title first
      </button>
    );
  return (
    <button type="button" className="btn btn-primary p__main" onClick={approve}>
      <CheckIcon weight="bold" /> {rest ? "Approve and next" : "Approve and finish"} <kbd>↵</kbd>
    </button>
  );
}

/** The one thing to do about a picture every listing shares. */
const InTemplate = ({ className }: { className?: string }) => (
  <button type="button" className={className} title="It changes on every listing" data-goto="batch-create-lofi/template-images">
    <PencilSimpleIcon weight="bold" /> Edit in the template
  </button>
);

/** Edit, Flag and Zoom for the picture on a phone's screen, under the thumb. */
export function PictureTools({ review, media }: { review: ReviewState; media: Media }) {
  const { listing, flagged, flag, edit, zoomed, setZoomed } = review;
  const on = flagged(listing).includes(media);
  if (shared(media))
    return (
      <span className="t">
        <InTemplate className="t__one" />
      </span>
    );
  return (
    <span className="t">
      {editable(media) && (
        <button type="button" className="t__one is-edit" onClick={() => edit(listing, media)}>
          <PencilSimpleIcon weight="bold" /> Edit
        </button>
      )}
      <button type="button" className={on ? "t__one is-on" : "t__one"} aria-pressed={on} onClick={() => flag(listing, media)}>
        <FlagIcon weight={on ? "fill" : "bold"} /> {on ? "Flagged" : "Flag"}
      </button>
      {media.print && (
        <button type="button" className="t__one" aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>
          {zoomed ? <MagnifyingGlassMinusIcon weight="bold" /> : <MagnifyingGlassPlusIcon weight="bold" />}
          {zoomed ? "Whole" : "Zoom"}
        </button>
      )}
    </span>
  );
}

/** Where the wall's next block begins: after the worn photos, and after the colours. */
const startsGroup = (before: Media, m: Media) => before.kind !== m.kind && before.kind !== "video";

/** Every image of the listing as one small row, in the wall's order, for the large view. */
export function Rail({ review, now, onPick }: { review: ReviewState; now: Media; onPick: (m: Media) => void }) {
  const { listing, flagged } = review;
  const row = useRef<HTMLDivElement>(null);
  const [first] = useState(now);
  useEffect(() => {
    const el = row.current;
    const one = el?.querySelector<HTMLElement>("[aria-current]");
    if (!el || !one) return;
    const left = one.offsetLeft - (el.clientWidth - one.offsetWidth) / 2;
    el.scrollTo({ left, behavior: now === first ? "instant" : "smooth" });
  }, [now]);
  return (
    <div className="l__rail" ref={row}>
      {groups(listing).shown.map((each, i, all) => (
        <button
          key={each.id}
          type="button"
          className={`br-pic is-${each.kind} ${i > 0 && startsGroup(all[i - 1], each) ? "is-start" : ""}`}
          aria-label={describe(each)}
          aria-current={each === now || undefined}
          onClick={() => onPick(each)}
        >
          <img src={each.src} alt="" />
          {each.kind === "video" && <PlayIcon weight="fill" className="l__play" />}
          {flagged(listing).includes(each) && <Mark />}
        </button>
      ))}
    </div>
  );
}

/** Whose picture this is, and which one. */
export function Named({ review: { listing, listings }, media }: { review: ReviewState; media: Media }) {
  const { shown } = groups(listing);
  return (
    <span className="l__name">
      {shared(media)
        ? `The same on all ${listings.length} listings`
        : `${listing.name}, ${shown.indexOf(media) + 1} of ${shown.length}`}
      <b>{called(listing, media)}</b>
    </span>
  );
}

/** What can be done about the picture being looked at. */
export function Fix({ review, media }: { review: ReviewState; media: Media }) {
  const { listing, flagged, flag, edit } = review;
  const on = flagged(listing).includes(media);
  if (shared(media))
    return (
      <div className="big__do">
        <InTemplate />
      </div>
    );
  return (
    <div className="big__do">
      {editable(media) && (
        <button type="button" onClick={() => edit(listing, media)}>
          <PencilSimpleIcon weight="bold" /> Edit
        </button>
      )}
      <button
        type="button"
        className={on ? "is-flag is-on" : "is-flag"}
        aria-pressed={on}
        title={on ? "Remove the flag" : "Something is wrong with this one"}
        onClick={() => flag(listing, media)}
      >
        <FlagIcon weight={on ? "fill" : "bold"} /> {on ? "Flagged" : "Flag"} <kbd>F</kbd>
      </button>
    </div>
  );
}

/** The picture being looked at, with its name and what can be done about it in the corners, where the
 * small ones have theirs. The print is in the middle, so nothing that is being judged is covered. */
export function Big({
  review,
  media,
  zoomed = false,
  onLarger,
  onStep,
}: {
  review: ReviewState;
  media: Media;
  zoomed?: boolean;
  onLarger: () => void;
  /** To the next image, or the one before. A phone has them all in one column instead. */
  onStep?: (by: number) => void;
}) {
  const { listing, setLook } = review;
  const first = media === listing.media[0];
  return (
    <div className="big">
      <button type="button" className="br-pic is-larger" aria-label={`${describe(media)}, larger`} onClick={onLarger}>
        {media.kind === "video" ? <Playing media={media} /> : <Picture media={media} zoomed={zoomed} />}
        {media.kind !== "video" && (
          <span className="br-chip big__larger">
            <ArrowsOutIcon weight="bold" /> Larger <kbd>Space</kbd>
          </span>
        )}
      </button>
      <div className="big__top">
        {first ? (
          <span className="big__name">{called(listing, media)}</span>
        ) : (
          <button type="button" className="big__name" aria-label={`${called(listing, media)}. Back to the first image`} onClick={() => setLook(null)}>
            <ArrowUUpLeftIcon weight="bold" /> <span>{called(listing, media)}</span>
            <span className="is-back">
              Back to the first image <kbd>Esc</kbd>
            </span>
          </button>
        )}
        <Fix review={review} media={media} />
      </div>
      {onStep && (
        <div className="big__step">
          <button type="button" aria-label="Previous image" title="Previous image (←)" onClick={() => onStep(-1)}>
            <ArrowLeftIcon weight="bold" />
          </button>
          <button type="button" aria-label="Next image" title="Next image (→)" onClick={() => onStep(1)}>
            <ArrowRightIcon weight="bold" />
          </button>
        </div>
      )}
    </div>
  );
}

/** The two cards every listing shares: a small picture of each, named. */
export function Cards({ review }: { review: ReviewState }) {
  const { listing, see } = review;
  return groups(listing).cards.map((m) => (
    <button key={m.id} type="button" className="card-link" title="The same on every listing" onClick={() => see(listing, m)}>
      <img src={m.src} alt="" />
      {m.name}
    </button>
  ));
}

/** One picture over everything else, with the listing's other images along the bottom, between the two
 * arrows. There is room beside it, so nothing stands on it. */
export function Large({ review }: { review: ReviewState }) {
  const { listing, look, setLook, shut, zoomed, setZoomed } = review;
  const { shown, cover } = groups(listing);
  // Nothing picked yet means the first image, which is seldom the first on the wall.
  const m = shown.find((each) => each.id === look) ?? cover;
  const i = shown.indexOf(m);
  const go = (by: number) => setLook(shown[(i + by + shown.length) % shown.length].id);
  return (
    <div className="l" role="dialog" aria-label={describe(m)}>
      <div className="l__view">
        {m.print && (
          <button type="button" aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>
            {zoomed ? <MagnifyingGlassMinusIcon weight="bold" /> : <MagnifyingGlassPlusIcon weight="bold" />}
            {zoomed ? "Whole" : "Zoom"} <kbd>Z</kbd>
          </button>
        )}
        <button type="button" onClick={shut}>
          <XIcon weight="bold" /> Close <kbd>Esc</kbd>
        </button>
      </div>
      <div className="l__pic">
        <span className="br-pic">{m.kind === "video" ? <Playing media={m} /> : <Picture media={m} zoomed={zoomed} />}</span>
        <div className="l__side">
          <Named review={review} media={m} />
          <Fix review={review} media={m} />
        </div>
      </div>
      <div className="l__foot">
        <button type="button" className="l__go" aria-label="Previous image" title="Previous image (←)" onClick={() => go(-1)}>
          <ArrowLeftIcon weight="bold" />
        </button>
        <Rail review={review} now={m} onPick={(each) => setLook(each.id)} />
        <button type="button" className="l__go" aria-label="Next image" title="Next image (→)" onClick={() => go(1)}>
          <ArrowRightIcon weight="bold" />
        </button>
      </div>
    </div>
  );
}

/** The answer to a price question on a card, with the way back. */
function Picked({ review, listing }: { review: ReviewState; listing: Listing }) {
  const part = SETUP.find((s) => review.picked[listing.id]?.[s.key] !== undefined);
  if (!part) return null;
  const { name } = CHOICES[listing.setup[part.key]];
  return (
    <div className="p__note" role="status">
      <CheckIcon weight="bold" /> {listing.setup[part.key] === BATCH_SETUP[part.key] ? `Using ${name}` : `${name} kept`}
      <button type="button" className="btn-link" onClick={() => review.unpick(listing)}>
        Undo
      </button>
    </div>
  );
}

/** One listing that isn't approved yet: each flagged picture, and Edit. Once
 * they are changed, Approve takes Edit's place, after the price if that is still open. */
function ToFix({ review, listing: l }: { review: ReviewState; listing: Listing }) {
  const { flagged, wasEdited, wasCleared, flag, edit, approveFixed, differs, go, listings, see, setLook } = review;
  const wrong = flagged(l);
  const shown = toFix(review, l);
  const [ask] = differs(l);
  const [nudged, setNudged] = useState(0);
  const whole = (
    <button
      type="button"
      className="btn-quiet"
      onClick={() => {
        go(listings.indexOf(l));
        setLook(wrong[0]?.id ?? null);
      }}
    >
      See the listing
    </button>
  );
  return (
    <article className="f__fix">
      {shown.map((m, i) => {
        const on = wrong.includes(m);
        const changed = !on && wasEdited(l).includes(m);
        const cleared = !on && !changed && wasCleared(l).includes(m);
        return (
          <div key={m.id} className="f__one">
            <button type="button" className="br-pic" aria-label={`Look closer at ${describe(m)}`} title="Larger" onClick={() => see(l, m)}>
              <Picture media={m} />
              <span className="f__closer">
                <MagnifyingGlassPlusIcon weight="bold" />
              </span>
            </button>
            <div>
              {i === 0 && <h2>{l.name}</h2>}
              <p>
                {on ? <FlagIcon weight="fill" className="is-amber" /> : <CheckIcon weight="bold" />}
                <b>{on ? "Flagged" : changed ? "Image changed" : cleared ? "Flag removed" : "Nothing flagged"}</b>
                <span>{describe(m)}</span>
              </p>
              {on &&
                (editable(m) ? (
                  <button type="button" className="btn btn-primary" onClick={() => edit(l, m)}>
                    <PencilSimpleIcon weight="bold" /> Edit this image
                  </button>
                ) : (
                  <button type="button" className="btn btn-primary" data-goto="batch-create-lofi/listing-from-batch">
                    Open in full editor <ArrowSquareOutIcon weight="bold" />
                  </button>
                ))}
              {wrong.length === 0 && i === shown.length - 1 && (
                <>
                  {ask ? <Choose review={review} listing={l} nudge={nudged} /> : <Picked review={review} listing={l} />}
                  {/* Pressed too early it points at the question, which a phone has no other way to do. */}
                  <button
                    type="button"
                    className={ask ? "btn is-waiting" : "btn btn-primary f__yes"}
                    aria-disabled={ask !== undefined}
                    onClick={() => (ask ? setNudged(nudged + 1) : approveFixed(l))}
                  >
                    {ask ? (
                      `Pick a ${ask.what} first`
                    ) : (
                      <>
                        <CheckIcon weight="bold" /> Approve
                      </>
                    )}
                  </button>
                </>
              )}
              <div className="f__else">
                {on && (
                  <button type="button" className="btn-quiet" title="On second look it is fine" onClick={() => flag(l, m)}>
                    Remove flag
                  </button>
                )}
                {changed && (
                  <button type="button" className="btn-quiet" onClick={() => edit(l, m)}>
                    Edit again
                  </button>
                )}
                {cleared && (
                  <button type="button" className="btn-quiet" onClick={() => flag(l, m)}>
                    Put the flag back
                  </button>
                )}
              </div>
              {shown.length === 1 && <div className="f__foot">{whole}</div>}
            </div>
          </div>
        );
      })}
      {/* With several pictures it is the card's, not the first one's. */}
      {shown.length > 1 && <div className="f__whole">{whole}</div>}
    </article>
  );
}

/** The pictures a held back listing is judged by: whatever was flagged in it, or its first image. */
function toFix({ flagged, wasEdited, wasCleared }: ReviewState, l: Listing) {
  const held = [...flagged(l), ...wasEdited(l), ...wasCleared(l)];
  const pictures = l.media.filter((m) => held.includes(m));
  return pictures.length > 0 ? pictures : [l.media[0]];
}

const several = (names: string[]) =>
  names.length < 3 ? names.join(" and ") : `${names.length} listings`;

/** On to Etsy, where the main button always is: the thing to do once nothing is flagged, and a
 * quiet choice until then. Beside it, what is held back and what goes at its own price. */
export function Send({ review, pressed = false }: { review: ReviewState; pressed?: boolean }) {
  const { listings, approved, unlike, settled, flagged } = review;
  const left = listings.filter((l) => !approved.has(l.id));
  const kept = listings.filter((l) => approved.has(l.id) && unlike(l).length > 0);
  const done = left.length === 0;
  const wrong = left.filter((l) => flagged(l).length > 0).length;
  const until =
    wrong === 0 ? "until approved" : wrong < left.length ? "until they're ready" : wrong === 1 ? "until it's fixed" : "until they're fixed";
  /** One line: what stays behind, and what goes with a setup of its own. */
  const says = [
    !done && (
      <>
        {several(left.map((l) => l.name))} {left.length === 1 ? "stays" : "stay"} here
        <span className="f__until"> {until}</span>.
      </>
    ),
    kept.length > 1 && `${several(kept.map((l) => l.name))} keep their own setup.`,
    kept.length === 1 && `${kept[0].name} keeps ${CHOICES[kept[0].setup[unlike(kept[0])[0].key]].name}.`,
  ].filter(Boolean);
  return (
    <>
      <p className="f__say" role="status">
        {/* Enter has moved the seller on ten times by now, and this is the one place where it doesn't. */}
        {pressed ? (
          <b>Enter doesn't send. Click the button when you're ready.</b>
        ) : (
          says.map((each, i) => <span key={i}>{each} </span>)
        )}
      </p>
      <button
        type="button"
        className={`btn p__main ${done ? "btn-primary" : "btn-secondary"}`}
        disabled={approved.size === 0}
        // The last Approve was in this corner: a second click on it must not send anything.
        onClickCapture={(e) => {
          if (!settled(1000)) e.stopPropagation();
        }}
        data-goto="batch-deploy-lofi/review"
      >
        Send {approved.size} {approved.size === 1 ? "draft" : "drafts"} to Etsy <ArrowRightIcon weight="bold" />
      </button>
    </>
  );
}

/** Every listing has been looked at: what is held back stands where the first image stood, what is
 * approved fills the wall. With nothing held back the approved ones take the whole page. */
export function Finished({ review, room }: { review: ReviewState; room?: { wide: number; high: number } }) {
  const { listings, approved, flagged, differs, go } = review;
  const left = listings.filter((l) => !approved.has(l.id));
  const ready = listings.filter((l) => approved.has(l.id));
  const done = left.length === 0;
  const wrong = left.filter((l) => flagged(l).length > 0);
  /** Nothing wrong with the pictures, but a part of the setup is still to be picked. */
  const odd = left.filter((l) => !wrong.includes(l) && differs(l).length > 0);
  const kinds = [...new Set(odd.map((l) => differs(l)[0].what))];
  const rest = left.length - wrong.length - odd.length;
  const column = useRef<HTMLDivElement>(null);
  useMore(column, left.length);
  const says = [
    `${ready.length} approved`,
    wrong.length > 0 && `${wrong.length} ${wrong.length === 1 ? "listing" : "listings"} flagged`,
    ...kinds.map((what) => `${odd.filter((l) => differs(l)[0].what === what).length} ${what} to check`),
    rest > 0 && `${rest} to approve`,
  ];
  /** The biggest pictures that all fit, three in a row at least. */
  let across = 3;
  if (room)
    while (across < 9 && Math.ceil(ready.length / across) * ((room.wide - (across - 1) * READY_GAP) / across + READY_NAME) > room.high)
      across++;
  return (
    <section className={done ? "f is-done" : "f"} style={{ "--across": across } as React.CSSProperties}>
      <h1>{done ? `All ${ready.length} approved` : says.filter(Boolean).join(", ")}</h1>
      {!done && (
        <div className="f__left" ref={column}>
          {left.map((l) => (
            <ToFix key={l.id} review={review} listing={l} />
          ))}
        </div>
      )}
      <ul className="f__ready">
        {ready.map((l) => (
          <li key={l.id}>
            <button type="button" className="br-pic" title={`Open ${l.name}`} onClick={() => go(listings.indexOf(l))}>
              <img src={l.media[0].src} alt="" />
              {/* With all of them approved the heading says it once. */}
              {!done && (
                <span className="q__mark">
                  <CheckIcon weight="bold" />
                </span>
              )}
            </button>
            {l.name}
          </li>
        ))}
      </ul>
    </section>
  );
}
/** Between approved listings, and the name with the gap under each. */
const READY_GAP = 16;
const READY_NAME = 46;

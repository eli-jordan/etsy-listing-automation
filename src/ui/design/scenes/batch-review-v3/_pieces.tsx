// The pieces the laptop and the phone share: the batch by its first images, the one button, the
// large view and the last screen.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
import { ArrowsOutSimpleIcon } from "@phosphor-icons/react/dist/csr/ArrowsOutSimple";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { MagnifyingGlassPlusIcon } from "@phosphor-icons/react/dist/csr/MagnifyingGlassPlus";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { BATCH_SETUP, CHOICES, type Listing, type Media } from "./_fixtures";
import { called, describe, groups, Picture, Playing, REASONS, type ReviewState, TITLE_MOST } from "./_parts";

/** Every listing in the batch by its first image, with what has been decided. */
export function Queue({ review, flat = false }: { review: ReviewState; flat?: boolean }) {
  const { listings, at, go, approved, flagged, differs } = review;
  const now = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLElement>(null);
  const [more, setMore] = useState("");
  const look = () => {
    const el = list.current;
    if (!el) return;
    const [from, seen, all] = flat
      ? [el.scrollLeft, el.clientWidth, el.scrollWidth]
      : [el.scrollTop, el.clientHeight, el.scrollHeight];
    const above = from > 8;
    const below = from + seen < all - 8;
    setMore(`${above ? "has-above" : ""} ${below ? "has-below" : ""}`);
  };
  useEffect(() => {
    const el = list.current;
    const one = now.current;
    if (el && one)
      el.scrollTo({
        left: one.offsetLeft - (el.clientWidth - one.offsetWidth) / 2,
        top: one.offsetTop - (el.clientHeight - one.offsetHeight) / 2,
        behavior: "instant",
      });
    look();
  }, [at]);
  return (
    <nav className={`q ${flat ? "is-flat" : ""} ${more}`} aria-label="Listings in this batch" ref={list} onScroll={look}>
      {listings.map((l, i) => {
        const [mark, says] = approved.has(l.id)
          ? ["is-approved", "approved"]
          : flagged(l).length > 0
            ? ["is-flagged", "to fix"]
            : differs(l).length > 0
              ? ["is-odd", "setup differs"]
              : ["", ""];
        return (
          <button
            key={l.id}
            ref={i === at ? now : undefined}
            type="button"
            className={`q__one ${mark}`}
            aria-current={i === at || undefined}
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

/** Why a listing is flagged: one tap for the usual reasons, or a few words. */
export function Why({ review }: { review: ReviewState }) {
  const { listing, note, setNote } = review;
  const said = note(listing);
  const [other, setOther] = useState(said !== "" && !REASONS.includes(said));
  return (
    <span className="why">
      <FlagIcon weight="fill" className="is-amber" />
      {other ? (
        <input
          autoFocus={said === ""}
          aria-label="What is wrong"
          placeholder="What is wrong?"
          value={said}
          onChange={(e) => setNote(listing, e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key !== "Enter" && e.key !== "Escape") return;
            e.currentTarget.blur();
            if (said === "") setOther(false);
          }}
        />
      ) : (
        <>
          {REASONS.map((r) => (
            <button key={r} type="button" aria-pressed={said === r} onClick={() => setNote(listing, said === r ? "" : r)}>
              {r}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setNote(listing, "");
              setOther(true);
            }}
          >
            Other
          </button>
        </>
      )}
    </span>
  );
}

/** What just happened, or what this listing is waiting for, beside the button. */
export function Note({ review }: { review: ReviewState }) {
  const { listings, listing, approved, last, clearLast, unapprove, flagged } = review;
  const before = listings.find((l) => l.id === last);
  useEffect(() => {
    if (!last) return;
    const wait = setTimeout(clearLast, 8000);
    return () => clearTimeout(wait);
  }, [last]);
  const here = approved.has(listing.id);
  const said = here ? listing : before;
  return (
    <div className="p__note" role="status">
      {flagged(listing).length > 0 ? (
        <Why key={listing.id} review={review} />
      ) : (
        said && (
          <>
            <CheckIcon weight="bold" /> {here ? "Approved" : `${said.name} approved`}
            <button type="button" className="btn-link" onClick={() => unapprove(said.id)}>
              Undo
            </button>
          </>
        )
      )}
    </div>
  );
}

/** The one button. What it says is what Enter does. */
export function MainButton({ review, hint = true }: { review: ReviewState; hint?: boolean }) {
  const { listing, approved, approve, flagged, differs, waiting, onward, nudgeSetup } = review;
  const key = hint && <kbd>↵</kbd>;
  const rest = waiting.length > 0;
  if (approved.has(listing.id))
    return (
      <button type="button" className="btn btn-secondary p__main" onClick={onward}>
        {rest ? "Next" : "Finish"} {key}
      </button>
    );
  if (flagged(listing).length > 0)
    return (
      <button type="button" className="btn p__main is-aside" onClick={onward}>
        <FlagIcon weight="fill" /> {rest ? "Set aside and next" : "Set aside and finish"} {key}
      </button>
    );
  const [odd] = differs(listing);
  if (odd)
    return (
      <button type="button" className="btn p__main is-waiting" onClick={nudgeSetup}>
        Pick a {odd.what} first
      </button>
    );
  if (listing.title.length > TITLE_MOST)
    return (
      <button type="button" className="btn p__main is-waiting" onClick={() => document.querySelector<HTMLElement>(".is-title textarea")?.focus()}>
        Shorten the title first
      </button>
    );
  return (
    <button type="button" className="btn btn-primary p__main" onClick={approve}>
      <CheckIcon weight="bold" /> {rest ? "Approve and next" : "Approve and finish"} {key}
    </button>
  );
}

export function PictureTools({ review, media }: { review: ReviewState; media: Media }) {
  const { listing, flagged, flag, edit, large, setLarge } = review;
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
        <button type="button" className="t__one" onClick={() => edit(listing, media)}>
          <PencilSimpleIcon weight="bold" /> Edit
        </button>
      )}
      {!large && (
        <button type="button" className="t__one is-round" title="Larger (Space)" aria-label="Larger" onClick={() => setLarge(true)}>
          <ArrowsOutSimpleIcon weight="bold" />
        </button>
      )}
    </span>
  );
}

/** One picture as large as the room allows, with the rest along the bottom. */
export function Large({ review }: { review: ReviewState }) {
  const { listing, look, setLook, setLarge, flagged, zoomed, setZoomed } = review;
  const { shown } = groups(listing);
  const i = Math.max(0, shown.findIndex((m) => m.id === look));
  const m = shown[i];
  const go = (by: number) => setLook(shown[(i + by + shown.length) % shown.length].id);
  return (
    <div className="l" role="dialog" aria-label={called(listing, m)}>
      <div className="l__bar">
        <b>{called(listing, m)}</b>
        <PictureTools review={review} media={m} />
        {m.print && (
          <button type="button" className={zoomed ? "t__one is-dark" : "t__one"} aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>
            <MagnifyingGlassPlusIcon weight="bold" /> Zoom the print <kbd>Z</kbd>
          </button>
        )}
        <button type="button" className="l__close" onClick={() => setLarge(false)}>
          <XIcon weight="bold" /> Close
        </button>
      </div>
      <div className="l__stage">
        <button type="button" className="l__go" aria-label="Previous image" onClick={() => go(-1)}>
          <ArrowLeftIcon weight="bold" />
        </button>
        <span className="br-pic">
          {m.kind === "video" ? <Playing media={m} /> : <Picture media={m} zoomed={zoomed} />}
        </span>
        <button type="button" className="l__go" aria-label="Next image" onClick={() => go(1)}>
          <ArrowRightIcon weight="bold" />
        </button>
      </div>
      <div className="l__rail">
        {shown.map((each) => (
          <button
            key={each.id}
            type="button"
            className={`br-pic ${flagged(listing).includes(each) ? "is-flagged" : ""}`}
            aria-label={describe(each)}
            aria-current={each === m || undefined}
            onClick={() => setLook(each.id)}
          >
            <img src={each.src} alt="" />
          </button>
        ))}
      </div>
    </div>
  );
}

/** One listing that isn't approved yet: the picture, what is wrong with it, and the way out. */
function ToFix({ review, listing: l }: { review: ReviewState; listing: Listing }) {
  const { flagged, wasEdited, note, edit, approveFixed, go, listings } = review;
  const wrong = flagged(l);
  const [m] = wrong.length > 0 ? wrong : wasEdited(l);
  if (!m) return null;
  const fixed = wrong.length === 0;
  return (
    <article className="f__fix">
      <span className="br-pic">
        <Picture media={m} />
      </span>
      <div>
        <h2>{l.name}</h2>
        <p>
          {fixed ? (
            <>
              <CheckIcon weight="bold" /> Image changed
            </>
          ) : (
            <>
              <FlagIcon weight="fill" className="is-amber" /> {note(l) || "Flagged"}
              {wrong.length > 1 && ` and ${wrong.length - 1} more`}
            </>
          )}
        </p>
        <div className="f__do">
          {fixed ? (
            <button type="button" className="btn btn-primary" onClick={() => approveFixed(l)}>
              <CheckIcon weight="bold" /> Approve
            </button>
          ) : (
            <button type="button" className="btn btn-primary" onClick={() => edit(l, m)}>
              <PencilSimpleIcon weight="bold" /> Edit this image
            </button>
          )}
          <button type="button" className="btn-quiet" onClick={() => go(listings.indexOf(l))}>
            See the whole listing
          </button>
        </div>
      </div>
    </article>
  );
}

/** On to Etsy: the main thing to do once nothing is left to fix, and a quiet choice until then. */
export function Send({ review }: { review: ReviewState }) {
  const ready = review.approved.size;
  return ready === review.listings.length ? (
    <button type="button" className="btn btn-primary f__go" data-goto="batch-deploy-lofi/review">
      Send {ready} drafts to Etsy <ArrowRightIcon weight="bold" />
    </button>
  ) : (
    <button type="button" className="btn btn-secondary f__go" data-goto="batch-deploy-lofi/review">
      Send the {ready} approved now
    </button>
  );
}

/** Every listing has been looked at: what is left to fix, then what goes to Etsy. */
export function Finished({ review, children }: { review: ReviewState; children?: ReactNode }) {
  const { listings, approved, go, unlike } = review;
  const left = listings.filter((l) => !approved.has(l.id));
  const ready = listings.filter((l) => approved.has(l.id));
  return (
    <section className={left.length === 0 ? "f is-done" : "f"}>
      <div className="f__head">
        <h1>
          {left.length === 0 ? `All ${ready.length} approved` : `${ready.length} approved, ${left.length} to fix`}
        </h1>
        {children}
      </div>
      {left.map((l) => (
        <ToFix key={l.id} review={review} listing={l} />
      ))}
      <ul className="f__ready">
        {ready.map((l) => (
          <li key={l.id}>
            <button type="button" className="br-pic" title={`Open ${l.name}`} onClick={() => go(listings.indexOf(l))}>
              <img src={l.media[0].src} alt="" />
              <span className="q__mark">
                <CheckIcon weight="bold" />
              </span>
            </button>
            {l.name}
            {unlike(l).map(({ key }) => (
              <span key={key}>
                {CHOICES[l.setup[key]].about}, not {CHOICES[BATCH_SETUP[key]].about}
              </span>
            ))}
          </li>
        ))}
      </ul>
    </section>
  );
}

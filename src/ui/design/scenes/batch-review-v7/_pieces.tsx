// The pieces the laptop and the phone share: the batch by its first images, the one button, what a
// flag asks, the price question, the large view and the last screen.
import { ArrowLeftIcon } from "@phosphor-icons/react/dist/csr/ArrowLeft";
import { ArrowRightIcon } from "@phosphor-icons/react/dist/csr/ArrowRight";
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
  groups,
  listed,
  Mark,
  Picture,
  Playing,
  REASONS,
  type ReviewState,
  SETUP,
  TITLE_MOST,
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
    const before = el.scrollLeft > 8;
    const after = el.scrollLeft + el.clientWidth < el.scrollWidth - 8;
    setMore(`${before ? "has-before" : ""} ${after ? "has-after" : ""}`);
  };
  useEffect(() => {
    const el = list.current;
    const one = el?.querySelector<HTMLElement>("[aria-current]");
    if (el && one) el.scrollTo({ left: one.offsetLeft - (el.clientWidth - one.offsetWidth) / 2, behavior: "instant" });
    look();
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
 * room for one kind of thing by name. */
export function Standing({ review, brief = false }: { review: ReviewState; brief?: boolean }) {
  const { listings, approved, flagged, differs } = review;
  const wrong = listings.filter((l) => flagged(l).length > 0).length;
  const waits = listings.filter((l) => flagged(l).length > 0 || differs(l).length > 0).length;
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
          {brief && (wrong > 0 ? 1 : 0) + odd.length > 1
            ? `${waits} to check`
            : [wrong > 0 && `${wrong} flagged`, ...odd.map(({ what, n }) => `${n} ${what} to check`)]
                .filter(Boolean)
                .join(", ")}
        </span>
      )}
    </span>
  );
}

/** Why a picture is flagged: as many of the usual reasons as apply, or a few words. */
export function Why({ review, media }: { review: ReviewState; media: Media }) {
  const { listing, reasons, setReasons } = review;
  const said = reasons(listing, media);
  const own = said.find((r) => !REASONS.includes(r));
  const [writing, setWriting] = useState(false);
  const put = (r: string) =>
    setReasons(listing, media, said.includes(r) ? said.filter((each) => each !== r) : [...said, r]);
  if (writing)
    return (
      <span className="why">
        <input
          autoFocus
          aria-label="What is wrong"
          placeholder="What is wrong?"
          defaultValue={own}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Enter" || e.key === "Escape") e.currentTarget.blur();
          }}
          onBlur={(e) => {
            const text = e.currentTarget.value.trim();
            setReasons(listing, media, [...said.filter((r) => r !== own), ...(text ? [text] : [])]);
            setWriting(false);
          }}
        />
      </span>
    );
  return (
    <span className="why">
      {REASONS.map((r) => (
        <button key={r} type="button" aria-pressed={said.includes(r)} onClick={() => put(r)}>
          {r}
        </button>
      ))}
      <button type="button" aria-pressed={own !== undefined} onClick={() => setWriting(true)}>
        {own ?? "Other…"}
      </button>
    </span>
  );
}

/** The answer to a price question, with the way back. */
function Picked({ review, listing }: { review: ReviewState; listing: Listing }) {
  const was = review.picked[listing.id];
  const part = SETUP.find((s) => was?.[s.key] !== undefined);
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

/** What was just approved or picked, with the way back, beside the button. */
export function Note({ review }: { review: ReviewState }) {
  const { listings, listing, approved, last, clearLast, unapprove, picked, flagged } = review;
  const before = listings.find((l) => l.id === last);
  useEffect(() => {
    if (!last) return;
    const wait = setTimeout(clearLast, 8000);
    return () => clearTimeout(wait);
  }, [last]);
  const here = approved.has(listing.id);
  const wrong = flagged(listing).length;
  if (wrong > 0)
    return (
      <div className="p__note" role="status">
        {wrong} {wrong === 1 ? "image" : "images"} flagged
      </div>
    );
  const was = picked[listing.id];
  const said = here ? listing : before;
  if (!here && was) return <Picked review={review} listing={listing} />;
  return (
    <div className="p__note" role="status">
      {said && (
        <>
          <CheckIcon weight="bold" /> {here ? "Approved" : `${said.name} approved`}
          <button type="button" className="btn-link" onClick={() => unapprove(said.id)}>
            Undo
          </button>
        </>
      )}
    </div>
  );
}

/** A setup that isn't the batch's, as one question with two named answers. They stand where the
 * button stands, because there is nothing to approve until one is picked. */
export function Choose({ review, listing }: { review: ReviewState; listing: Listing }) {
  const { differs, pick, nudge } = review;
  const [odd] = differs(listing);
  if (!odd) return null;
  const batch = CHOICES[BATCH_SETUP[odd.key]];
  const here = CHOICES[listing.setup[odd.key]];
  return (
    <div key={nudge} className={nudge ? "s-odd is-nudged" : "s-odd"}>
      <p>
        Which {odd.what}? <small>The batch uses {batch.name}</small>
      </p>
      <button type="button" onClick={() => pick(listing, odd.key, BATCH_SETUP[odd.key])}>
        <span>
          <b>Use {batch.name}</b>
          {batch.about}
        </span>
        <kbd>1</kbd>
      </button>
      <button type="button" onClick={() => pick(listing, odd.key, listing.setup[odd.key])}>
        <span>
          <b>Keep {here.name}</b>
          {here.about}
        </span>
        <kbd>2</kbd>
      </button>
    </div>
  );
}

/** The one button. What it says is what Enter does. Approved or flagged, a listing is decided and
 * all that is left is the next one. */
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

/** Flag, Edit and Zoom for the picture on show, with its reasons after the flag where they fit. */
export function PictureTools({ review, media, children }: { review: ReviewState; media: Media; children?: React.ReactNode }) {
  const { listing, flagged, flag, edit, zoomed, setZoomed } = review;
  const on = flagged(listing).includes(media);
  return (
    <span className="t">
      <button type="button" className={on ? "t__one is-on" : "t__one"} aria-pressed={on} onClick={() => flag(listing, media)}>
        <FlagIcon weight={on ? "fill" : "bold"} /> {on ? "Flagged" : "Flag"} <kbd>F</kbd>
      </button>
      {children}
      {media.kind !== "video" && media.kind !== "card" && (
        <button type="button" className="t__one is-edit" onClick={() => edit(listing, media)}>
          <PencilSimpleIcon weight="bold" /> Edit
        </button>
      )}
      {media.print && (
        <button type="button" className="t__one" aria-pressed={zoomed} onClick={() => setZoomed(!zoomed)}>
          {zoomed ? <MagnifyingGlassMinusIcon weight="bold" /> : <MagnifyingGlassPlusIcon weight="bold" />}
          {zoomed ? "Whole image" : "Zoom"} <kbd>Z</kbd>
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
          className={`br-pic ${i > 0 && startsGroup(all[i - 1], each) ? "is-start" : ""}`}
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
export const Named = ({ review: { listing }, media }: { review: ReviewState; media: Media }) => (
  <span className="l__name">
    {listing.name}
    <b>{called(listing, media)}</b>
  </span>
);

/** One picture over everything else, with the listing's other images along the bottom. */
export function Large({ review }: { review: ReviewState }) {
  const { listing, look, setLook, setLarge, flagged, zoomed } = review;
  const { shown } = groups(listing);
  const i = Math.max(0, shown.findIndex((m) => m.id === look));
  const m = shown[i];
  const go = (by: number) => setLook(shown[(i + by + shown.length) % shown.length].id);
  return (
    <div className="l" role="dialog" aria-label={describe(m)}>
      <div className="l__bar">
        <Named review={review} media={m} />
        <PictureTools review={review} media={m}>
          {flagged(listing).includes(m) && <Why key={m.id} review={review} media={m} />}
        </PictureTools>
        <button type="button" className="t__one is-plain" onClick={() => setLarge(false)}>
          <XIcon weight="bold" /> Close <kbd>Esc</kbd>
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
      <Rail review={review} now={m} onPick={(each) => setLook(each.id)} />
    </div>
  );
}

/** One listing that isn't approved yet: each flagged picture, what is wrong with it, and Edit.
 * Once they are changed, Approve takes Edit's place, after the price if that is still open. A changed
 * picture is the one to judge, so it is shown bigger than one still waiting for its edit. */
function ToFix({ review, listing: l, alone }: { review: ReviewState; listing: Listing; alone: boolean }) {
  const { flagged, wasEdited, reasons, edit, approveFixed, differs, go, listings, see } = review;
  /** What to look for in a changed picture. */
  const was = (m: Media) => {
    const said = reasons(l, m);
    if (said.length === 0) return describe(m);
    if (said.some((r) => !REASONS.includes(r))) return `You said: ${listed(said)}`;
    return `The print was ${said.map((r) => r.toLowerCase()).join(", ")}`;
  };
  const wrong = flagged(l);
  const pictures = l.media.filter((m) => wrong.includes(m) || wasEdited(l).includes(m));
  const decide =
    wrong.length > 0 ? null : differs(l).length > 0 ? (
      <>
        <Choose review={review} listing={l} />
        <button type="button" className="btn f__yes is-waiting" disabled>
          Pick a price first
        </button>
      </>
    ) : (
      <>
        <Picked review={review} listing={l} />
        <button type="button" className="btn btn-primary f__yes" onClick={() => approveFixed(l)}>
          <CheckIcon weight="bold" /> Approve
        </button>
      </>
    );
  return (
    <article className={alone && pictures.length === 1 ? "f__fix" : "f__fix is-many"}>
      <header>
        <h2>{l.name}</h2>
        <button type="button" className="btn-quiet" onClick={() => go(listings.indexOf(l))}>
          See the listing
        </button>
      </header>
      {pictures.map((m) => (
        <div key={m.id} className={wrong.includes(m) ? "f__one" : "f__one is-changed"}>
          <button type="button" className="br-pic" aria-label={`Look closer at ${describe(m)}`} title="Larger" onClick={() => see(l, m)}>
            <Picture media={m} />
            <span className="f__closer">
              <MagnifyingGlassPlusIcon weight="bold" />
            </span>
          </button>
          <div>
            <p>
              {wrong.includes(m) ? <FlagIcon weight="fill" className="is-amber" /> : <CheckIcon weight="bold" />}
              <b>{wrong.includes(m) ? listed(reasons(l, m)) || "Flagged" : "Image changed"}</b>
              <span>{wrong.includes(m) ? describe(m) : was(m)}</span>
              {!wrong.includes(m) && (
                <button type="button" className="btn-link" onClick={() => edit(l, m)}>
                  Edit again
                </button>
              )}
            </p>
            {wrong.includes(m) && (
              <button type="button" className="btn btn-primary" onClick={() => edit(l, m)}>
                <PencilSimpleIcon weight="bold" /> Edit this image
              </button>
            )}
            {m === pictures[pictures.length - 1] && decide}
          </div>
        </div>
      ))}
    </article>
  );
}

const several = (names: string[]) =>
  names.length < 3 ? names.join(" and ") : `${names.length} listings`;

/** On to Etsy, where the main button always is: the thing to do once nothing is flagged, and a
 * quiet choice until then. Beside it, what is held back and what goes at its own price. */
export function Send({ review }: { review: ReviewState }) {
  const { listings, approved, unlike } = review;
  const left = listings.filter((l) => !approved.has(l.id));
  const kept = listings.filter((l) => approved.has(l.id) && unlike(l).length > 0);
  const done = left.length === 0;
  return (
    <>
      <div className="f__say">
        {!done && (
          <p>
            {several(left.map((l) => l.name))} {left.length === 1 ? "stays" : "stay"} here until approved
          </p>
        )}
        {kept.map((l) => (
          <p key={l.id}>
            {l.name} keeps {CHOICES[l.setup[unlike(l)[0].key]].name}
            {unlike(l)[0].key === "pricing" && `, ${CHOICES[l.setup.pricing].about}`}
          </p>
        ))}
      </div>
      <button type="button" className={`btn p__main ${done ? "btn-primary" : "btn-secondary"}`} data-goto="batch-deploy-lofi/review">
        Send {approved.size} {approved.size === 1 ? "draft" : "drafts"} to Etsy <ArrowRightIcon weight="bold" />
      </button>
    </>
  );
}

/** Every listing has been looked at: what is flagged on the left, what is approved on the right. */
export function Finished({ review }: { review: ReviewState }) {
  const { listings, approved, flagged, go } = review;
  const left = listings.filter((l) => !approved.has(l.id));
  const ready = listings.filter((l) => approved.has(l.id));
  const done = left.length === 0;
  const wrong = left.filter((l) => flagged(l).length > 0).length;
  const says = [
    `${ready.length} approved`,
    wrong > 0 && `${wrong} flagged`,
    left.length > wrong && `${left.length - wrong} to approve`,
  ];
  const across = done ? 5 : Math.min(5, Math.max(3, Math.ceil(Math.sqrt(ready.length))));
  return (
    <section className={done ? "f is-done" : "f"}>
      <h1>{done ? `All ${ready.length} approved` : says.filter(Boolean).join(", ")}</h1>
      {!done && (
        <div className="f__left">
          {left.map((l) => (
            <ToFix key={l.id} review={review} listing={l} alone={left.length === 1} />
          ))}
        </div>
      )}
      <ul className="f__ready" style={{ "--across": across } as React.CSSProperties}>
        {ready.map((l) => (
          <li key={l.id}>
            <button type="button" className="br-pic" title={`Open ${l.name}`} onClick={() => go(listings.indexOf(l))}>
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

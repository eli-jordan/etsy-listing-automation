// The pieces every review screen shares. State is local to the frame; nothing is saved.
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { PauseIcon } from "@phosphor-icons/react/dist/csr/Pause";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { SpeakerSlashIcon } from "@phosphor-icons/react/dist/csr/SpeakerSlash";
import { WarningIcon } from "@phosphor-icons/react/dist/csr/Warning";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { BATCH_SETUP, CHOICES, LISTINGS, type Listing, type Media, type Setup } from "./_fixtures";
import "../../../src/tailwind.css";
import "./_review.css";

export const SETUP: { key: keyof Setup; label: string }[] = [
  { key: "garment", label: "Garment" },
  { key: "pricing", label: "Price" },
  { key: "description", label: "Description" },
];

export const flagId = (l: Listing, m: Media) => `${l.id}/${m.id}`;
/** On the picture itself the colour is enough; the photo says the rest. */
export const short = (m: Media) => m.colour ?? m.name;
export const describe = (m: Media) => (m.colour ? `${m.name}, ${m.colour}` : m.name);

export type Start = {
  at: number;
  approved: string[];
  flags?: string[];
  /** The picture being looked at, by its place in the gallery. */
  look?: number;
  finished?: boolean;
};

/** The batch as the seller works through it: what is approved, what is flagged, where they are. */
export function useReview(start: Start) {
  const [listings, setListings] = useState(LISTINGS);
  const [approved, setApproved] = useState(() => new Set(start.approved));
  const [flags, setFlags] = useState(() => new Set(start.flags ?? []));
  const [kept, setKept] = useState(() => new Set<string>());
  const [at, setAt] = useState(start.at);
  const [look, setLook] = useState<number | null>(start.look ?? null);
  const [finished, setFinished] = useState(start.finished ?? false);
  const [last, setLast] = useState<string | null>(null);
  const listing = listings[at];

  const flagged = (l: Listing) => l.media.filter((m) => flags.has(flagId(l, m)));
  const differs = (l: Listing) =>
    kept.has(l.id) || approved.has(l.id) ? [] : SETUP.filter(({ key }) => l.setup[key] !== BATCH_SETUP[key]);
  const patch = (id: string, change: Partial<Listing>) =>
    setListings((all) => all.map((l) => (l.id === id ? { ...l, ...change } : l)));
  const go = (to: number) => {
    setFinished(false);
    setLook(null);
    setAt((to + listings.length) % listings.length);
  };
  /** The next listing with nothing decided, going round to the ones skipped earlier. */
  const onward = (done: Set<string>) => {
    const order = listings.map((_, i) => (at + 1 + i) % listings.length);
    const next = order.find(
      (i) => i !== at && !done.has(listings[i].id) && flagged(listings[i]).length === 0,
    );
    if (next === undefined) setFinished(true);
    else go(next);
  };
  const approve = () => {
    const done = new Set(approved).add(listing.id);
    setApproved(done);
    setLast(listing.id);
    onward(done);
  };
  const unapprove = (id: string) => {
    const now = new Set(approved);
    now.delete(id);
    setApproved(now);
    setLast(null);
    go(listings.findIndex((l) => l.id === id));
  };
  const flag = (l: Listing, m: Media) => {
    const now = new Set(flags);
    if (!now.delete(flagId(l, m))) now.add(flagId(l, m));
    setFlags(now);
    if (approved.has(l.id)) {
      const less = new Set(approved);
      less.delete(l.id);
      setApproved(less);
    }
  };
  return {
    listings,
    listing,
    at,
    go,
    look,
    setLook,
    approved,
    approve,
    unapprove,
    last,
    clearLast: () => setLast(null),
    flagged,
    flag,
    setAside: () => onward(approved),
    differs,
    keep: (id: string) => setKept(new Set(kept).add(id)),
    patch,
    finished,
    setFinished,
  };
}
export type ReviewState = ReturnType<typeof useReview>;

/** A listing's pictures by what there is to check in them. */
export function groups(l: Listing) {
  const [cover, ...rest] = l.media;
  return {
    cover,
    photos: rest.filter((m) => m.kind === "photo" || m.kind === "video"),
    colours: rest.filter((m) => m.kind === "colour"),
    cards: rest.filter((m) => m.kind === "card"),
  };
}

const GAP = 8;
const LABEL = 38;
const CAPTION = 22;
/** The photos and one more cell, which holds the cards every listing shares. */
const MOST_CELLS = Math.max(...LISTINGS.map((l) => groups(l).photos.length)) + 1;

/** Sizes for the board: the cover and the photos sit in the same place on every listing, and the
 * colours share the room under them. Everything shows at once. */
export function useBoard(colours: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 900, h: 760 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () =>
      setSize((was) =>
        was.w === el.clientWidth && was.h === el.clientHeight
          ? was
          : { w: el.clientWidth, h: el.clientHeight },
      );
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const { w, h } = size;
  const rows = 3;
  const cols = Math.ceil(MOST_CELLS / rows);
  const cell = Math.floor(
    Math.min((w - GAP * (rows + cols - 1)) / (rows + cols), (h * 0.62 - GAP * (rows - 1)) / rows),
  );
  const cover = cell * rows + GAP * (rows - 1);
  const left = h - cover - LABEL;
  let best = { tile: 0, across: colours, deep: 1 };
  for (let deep = 1; deep <= 3; deep++) {
    const across = Math.ceil(colours / deep);
    const wide = (w - GAP * (across - 1)) / across;
    const tall = (left - CAPTION * deep - GAP * (deep - 1)) / deep;
    const tile = Math.floor(Math.min(wide, tall, 210));
    if (tile > best.tile) best = { tile, across, deep };
  }
  return { ref, cell, cols, cover, ...best };
}

export function Picture({ media }: { media: Media }) {
  return (
    <>
      <img src={media.src} alt={describe(media)} draggable={false} />
      {media.kind === "video" && (
        <span className="br-pic__play">
          <PlayIcon weight="fill" /> Video
        </span>
      )}
    </>
  );
}

/** The video plays, muted, wherever it is the big picture. The fixture is a still with a slow drift. */
export function Playing({ media }: { media: Media }) {
  if (media.kind !== "video") return <Picture media={media} />;
  return (
    <span className="br-video">
      <img src={media.src} alt="Video, playing" draggable={false} />
      <span className="br-video__bar">
        <PauseIcon weight="fill" /> <i /> <SpeakerSlashIcon weight="fill" />
      </span>
    </span>
  );
}

/** A gallery picture: click to look closer, flag it from its corner. */
export function Tile({
  media,
  flagged,
  now,
  onLook,
  onFlag,
}: {
  media: Media;
  flagged: boolean;
  now?: boolean;
  onLook: () => void;
  onFlag: () => void;
}) {
  return (
    <span className={`br-tile ${flagged ? "is-flagged" : ""} ${now ? "is-now" : ""}`}>
      <button type="button" className="br-pic" aria-label={`Look closer: ${describe(media)}`} onClick={onLook}>
        <Picture media={media} />
        {media.kind !== "video" && <span className="br-chip is-quiet">{short(media)}</span>}
      </button>
      <button
        type="button"
        className="br-flag"
        aria-pressed={flagged}
        aria-label={flagged ? "Remove the flag" : `Flag ${describe(media)}`}
        title={flagged ? "Remove the flag" : "Flag this image (F)"}
        onClick={onFlag}
      >
        <FlagIcon weight={flagged ? "fill" : "bold"} />
      </button>
    </span>
  );
}

/** Reads as text, edits in place: a click puts the cursor in it. */
export function Words({
  label,
  value,
  onChange,
  max,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  max?: number;
  className?: string;
}) {
  const [first] = useState(value);
  const changed = value !== first;
  return (
    <label className={`br-words ${className}`}>
      <span className="br-words__label">
        {label} <PencilSimpleIcon aria-hidden="true" />
        <span className="br-words__end">
          {changed && <span className="br-words__saved">Saved</span>}
          {max !== undefined && (
            <span className={value.length > max ? "br-words__count is-over" : "br-words__count"}>
              {value.length}/{max}
            </span>
          )}
        </span>
      </span>
      <textarea
        rows={1}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
        onKeyDown={(e) => {
          if (e.key === "Escape" || e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.blur();
          }
          e.stopPropagation();
        }}
      />
    </label>
  );
}

/** One quiet block while garment, price and description match the batch. When one doesn't, both
 * sides are shown and the seller picks before approving. */
export function SetupCheck({ review }: { review: ReviewState }) {
  const { listing, differs, patch, keep } = review;
  const odd = differs(listing);
  if (odd.length === 0) {
    const same = SETUP.every(({ key }) => listing.setup[key] === BATCH_SETUP[key]);
    return (
      <div className="br-setup">
        <p className="br-setup__head">
          <CheckIcon weight="bold" /> {same ? "Same setup as the batch" : "Setup checked"}
        </p>
        <dl>
          {SETUP.map(({ key, label }) => {
            const { name, about } = CHOICES[listing.setup[key]];
            return (
              <div key={key}>
                <dt>{label}</dt>
                <dd>
                  {key === "pricing" ? (
                    <>
                      {about} <span>{name}</span>
                    </>
                  ) : (
                    name
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    );
  }
  return (
    <div className="br-setup is-odd">
      {odd.map(({ key }) => {
        const here = CHOICES[listing.setup[key]];
        const batch = CHOICES[BATCH_SETUP[key]];
        return (
          <div key={key}>
            <p className="br-setup__head">
              <WarningIcon weight="fill" /> The price differs from the batch
            </p>
            <div className="br-pick">
              <button
                type="button"
                className="br-pick__one"
                data-first-choice
                onClick={() => patch(listing.id, { setup: { ...listing.setup, [key]: BATCH_SETUP[key] } })}
              >
                <b>Use {batch.about}</b>
                <span>{batch.name}, like the other 9</span>
              </button>
              <button type="button" className="br-pick__one" onClick={() => keep(listing.id)}>
                <b>Keep {here.about}</b>
                <span>{here.name}, only on this one</span>
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function Tags({ tags }: { tags: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="br-tags">
      <button type="button" className="btn-quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
        {tags.length} tags <CaretDownIcon className="br-tags__caret" weight="bold" />
      </button>
      {open && (
        <div className="br-tags__list">
          {tags.map((t) => (
            <span key={t} className="tag tag-neutral">
              {t}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** Keys that work wherever the cursor isn't in a field. */
export function useKeys(keys: Record<string, () => void>) {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (e.metaKey || e.ctrlKey || e.altKey || el.closest?.("textarea, input, select")) return;
      if ((e.key === "Enter" || e.key === " ") && el.closest?.("button, a")) return;
      const run = latest.current[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (!run) return;
      e.preventDefault();
      run();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);
}

/** A click with the mouse leaves no button focused, so Enter always means the main button. */
export const keepEnterFree = (e: React.MouseEvent) => {
  if (!(e.target as HTMLElement).closest("button")) return;
  e.preventDefault();
  (document.activeElement as HTMLElement | null)?.blur?.();
};

// The pieces every review screen shares. State is local to the frame; nothing is saved.
import { FlagIcon } from "@phosphor-icons/react/dist/csr/Flag";
import { PauseIcon } from "@phosphor-icons/react/dist/csr/Pause";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { SpeakerSlashIcon } from "@phosphor-icons/react/dist/csr/SpeakerSlash";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  BATCH_SETUP,
  FIXED,
  LISTINGS,
  type Listing,
  type Media,
  type Setup,
} from "./_fixtures";
import "../../../src/tailwind.css";
import "./_review.css";

export const SETUP: { key: keyof Setup; label: string; what: string }[] = [
  { key: "garment", label: "Garment profile", what: "garment" },
  { key: "pricing", label: "Pricing plan", what: "price" },
  { key: "description", label: "Description template", what: "description" },
];

const flagId = (l: Listing, m: Media) => `${l.id}/${m.id}`;
export const describe = (m: Media) => (m.colour ? `${m.name}, ${m.colour}` : m.name);
/** What a picture is called where it is shown big. */
export const called = (l: Listing, m: Media) =>
  m === l.media[0] ? `First image, ${m.colour}` : describe(m);
/** On the picture itself the colour is enough; the photo says the rest. */
export const short = (m: Media) => m.colour ?? m.name;

export type Start = {
  at: number;
  approved: string[];
  listings?: Listing[];
  flags?: string[];
  notes?: Record<string, string>;
  /** The picture being looked at, by its id. */
  look?: string;
  large?: boolean;
  finished?: boolean;
  zoomed?: boolean;
};

/** The batch as the seller works through it: what is approved, what is flagged, where they are. */
export function useReview(start: Start) {
  const [listings, setListings] = useState(start.listings ?? LISTINGS);
  const [approved, setApproved] = useState(() => new Set(start.approved));
  const [flags, setFlags] = useState(() => new Set(start.flags ?? []));
  /** What is wrong with a listing's flagged pictures, in the seller's words. */
  const [notes, setNotes] = useState<Record<string, string>>(start.notes ?? {});
  const [edited, setEdited] = useState(() => new Set<string>());
  /** Setups the seller has decided on: what the listing had before. */
  const [picked, setPicked] = useState<Record<string, Setup>>({});
  const [at, setAt] = useState(start.at);
  const [look, setLook] = useState<string | null>(start.look ?? null);
  const [large, setLarge] = useState(start.large ?? false);
  const [finished, setFinished] = useState(start.finished ?? false);
  const [last, setLast] = useState<string | null>(null);
  const [nudge, setNudge] = useState(0);
  const [zoomed, setZoomed] = useState(start.zoomed ?? false);
  const listing = listings[at];

  const flagged = (l: Listing) => l.media.filter((m) => flags.has(flagId(l, m)));
  const unlike = (l: Listing) => SETUP.filter(({ key }) => l.setup[key] !== BATCH_SETUP[key]);
  /** What still needs a decision. */
  const differs = (l: Listing) => (l.id in picked || approved.has(l.id) ? [] : unlike(l));
  const patch = (id: string, change: Partial<Listing>) =>
    setListings((all) => all.map((l) => (l.id === id ? { ...l, ...change } : l)));
  const go = (to: number) => {
    setFinished(false);
    setLook(null);
    setLarge(false);
    setAt((to + listings.length) % listings.length);
  };
  const waiting = listings.filter(
    (l) => l.id !== listing.id && !approved.has(l.id) && flagged(l).length === 0,
  );
  /** The next listing with nothing decided, going round to the ones passed over earlier. */
  const onward = () => {
    const after = waiting.find((l) => listings.indexOf(l) > at) ?? waiting[0];
    if (after) go(listings.indexOf(after));
    else setFinished(true);
  };
  const setApproval = (id: string, on: boolean) =>
    setApproved((was) => {
      const now = new Set(was);
      if (on) now.add(id);
      else now.delete(id);
      return now;
    });
  return {
    listings,
    listing,
    at,
    go,
    onward,
    waiting,
    look,
    setLook,
    large,
    setLarge,
    approved,
    approve: () => {
      setApproval(listing.id, true);
      setLast(listing.id);
      onward();
    },
    approveFixed: (l: Listing) => setApproval(l.id, true),
    unapprove: (id: string) => {
      setApproval(id, false);
      setLast(null);
      go(listings.findIndex((l) => l.id === id));
    },
    last,
    clearLast: () => setLast(null),
    flagged,
    flag: (l: Listing, m: Media) => {
      const now = new Set(flags);
      if (!now.delete(flagId(l, m))) now.add(flagId(l, m));
      setFlags(now);
      setApproval(l.id, false);
    },
    note: (l: Listing) => notes[l.id] ?? "",
    setNote: (l: Listing, text: string) => setNotes({ ...notes, [l.id]: text }),
    /** Back from the image editor with the picture changed: the flag has done its job. */
    edit: (l: Listing, m: Media) => {
      const id = flagId(l, m);
      const media = l.media.map((each) => (each === m ? { ...m, src: FIXED[id] ?? m.src } : each));
      patch(l.id, { media });
      const now = new Set(flags);
      now.delete(id);
      setFlags(now);
      setEdited(new Set(edited).add(id));
      setApproval(l.id, false);
    },
    wasEdited: (l: Listing) => l.media.filter((m) => edited.has(flagId(l, m))),
    unlike,
    differs,
    picked,
    pick: (l: Listing, setup: Setup) => {
      setPicked({ ...picked, [l.id]: l.setup });
      patch(l.id, { setup });
    },
    unpick: (l: Listing) => {
      const { [l.id]: was, ...rest } = picked;
      setPicked(rest);
      patch(l.id, { setup: was });
    },
    zoomed,
    setZoomed,
    nudge,
    nudgeSetup: () => setNudge(nudge + 1),
    patch,
    finished,
    setFinished,
  };
}
export type ReviewState = ReturnType<typeof useReview>;

/** A listing's pictures by what there is to check in them, and in the order they are shown. */
export function groups(l: Listing) {
  const [cover, ...rest] = l.media;
  const photos = rest.filter((m) => m.kind === "photo" || m.kind === "video");
  const colours = rest.filter((m) => m.kind === "colour");
  const cards = rest.filter((m) => m.kind === "card");
  return { cover, photos, colours, cards, shown: [cover, ...photos, ...colours] };
}

/** What usually goes wrong with a print, one tap each. */
export const REASONS = ["Too low", "Too big", "Hard to read"];

const GAP = 8;
const HEAD = 36;
const NAME = 22;

const COLUMN_LEAST = 330;
/** The words, the caption bar and the space round them, under the big picture. */
const UNDER = 226;

/** Sizes for the wall: one tile size for the whole batch, from its fullest listing, and as many
 * across as leaves the big picture its own column. Everything shows at once. */
export function useWall(listings: Listing[]) {
  const ref = useRef<HTMLElement>(null);
  const [room, setRoom] = useState({ w: 1392, h: 764 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const s = getComputedStyle(el);
      const w = el.clientWidth - Number.parseFloat(s.paddingLeft) - Number.parseFloat(s.paddingRight);
      const h = el.clientHeight;
      setRoom((was) => (was.w === w && was.h === h ? was : { w, h }));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);
  const all = listings.map(groups);
  const photos = Math.max(...all.map((g) => g.photos.length)) + 2;
  const colours = Math.max(...all.map((g) => g.colours.length));
  let best = { cell: 0, across: 5, picture: 0, score: -Infinity };
  for (let across = 4; across <= 9; across++) {
    const top = Math.ceil(photos / across);
    const low = Math.ceil(colours / across);
    const tall = (room.h - HEAD - NAME * low - GAP * (top + low - 2)) / (top + low);
    const wide = (room.w - 28 - COLUMN_LEAST - GAP * (across - 1)) / across;
    const cell = Math.floor(Math.min(tall, wide, 220));
    const wall = cell * across + GAP * (across - 1);
    const picture = Math.floor(Math.min(room.w - 28 - wall, room.h - UNDER, 620));
    const spare = room.w - 28 - wall - picture;
    const score = picture + cell * 3 - spare * 0.4;
    if (score > best.score) best = { cell, across, picture, score };
  }
  return { ref, ...best };
}

/** Brings the print to the middle of the tile and fills most of it. */
const onThePrint = ({ print }: Media): React.CSSProperties | undefined => {
  if (!print) return undefined;
  const [x, y, width] = print;
  const scale = Math.min(2.6, 64 / width);
  /** To the middle, but never so far that the photo's edge comes into the tile. */
  const to = (c: number) => Math.min(c * (scale - 1), Math.max((c - 100) * (scale - 1), 50 - c));
  return {
    transformOrigin: `${x}% ${y}%`,
    transform: `translate(${to(x)}%, ${to(y)}%) scale(${scale})`,
  };
};

export function Picture({ media, zoomed = false }: { media: Media; zoomed?: boolean }) {
  return (
    <>
      <img
        src={media.src}
        alt={describe(media)}
        draggable={false}
        style={zoomed ? onThePrint(media) : undefined}
      />
      {media.kind === "video" && (
        <span className="br-play">
          <PlayIcon weight="fill" /> Video
        </span>
      )}
    </>
  );
}

/** The video plays, muted, wherever it is the big picture. The fixture is a still with a slow drift. */
export function Playing({ media }: { media: Media }) {
  if (media.kind !== "video") return <img src={media.src} alt={describe(media)} draggable={false} />;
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
  chip,
  zoomed,
  onLook,
  onFlag,
  onHover,
}: {
  media: Media;
  flagged: boolean;
  now?: boolean;
  chip?: string;
  zoomed?: boolean;
  onLook: () => void;
  onFlag: () => void;
  onHover?: (over: boolean) => void;
}) {
  return (
    <span
      className={`br-tile ${flagged ? "is-flagged" : ""} ${now ? "is-now" : ""}`}
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
    >
      <button type="button" className="br-pic" aria-label={`Look at ${describe(media)}`} onClick={onLook}>
        <Picture media={media} zoomed={zoomed} />
        {media.kind === "photo" && <span className="br-chip is-quiet">{short(media)}</span>}
        {chip && <span className="br-chip">{chip}</span>}
      </button>
      <button
        type="button"
        className="br-flag"
        aria-pressed={flagged}
        aria-label={flagged ? "Remove the flag" : `Flag ${describe(media)}`}
        title={flagged ? "Remove the flag (F)" : "Something is wrong with this one (F)"}
        onClick={onFlag}
      >
        <FlagIcon weight={flagged ? "fill" : "bold"} />
      </button>
    </span>
  );
}

export const TITLE_MOST = 140;

/** Reads as text, edits in place: a click puts the cursor in it, Enter keeps it, Escape undoes it. */
export function Words({
  label,
  value,
  onChange,
  max,
  bare = false,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  max?: number;
  /** No label over the text; the pencil sits beside it. */
  bare?: boolean;
  className?: string;
}) {
  const [first] = useState(value);
  const before = useRef(value);
  const says = (
    <>
      {value !== first && <span className="br-words__saved">Saved</span>}
      {max !== undefined && (!bare || value.length > max) && (
        <span className={value.length > max ? "br-words__count is-over" : "br-words__count"}>
          {value.length}/{max}
        </span>
      )}
    </>
  );
  return (
    <label className={`br-words ${bare ? "is-bare" : ""} ${className}`}>
      {!bare && (
        <span className="br-words__label">
          {label} <PencilSimpleIcon aria-hidden="true" />
          <span className="br-words__end">{says}</span>
        </span>
      )}
      <textarea
        rows={1}
        aria-label={label}
        value={value}
        onFocus={() => {
          before.current = value;
        }}
        onChange={(e) => onChange(e.target.value.replace(/\n/g, " "))}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key !== "Escape" && e.key !== "Enter") return;
          e.preventDefault();
          if (e.key === "Escape") onChange(before.current);
          e.currentTarget.blur();
        }}
      />
      {bare && (
        <span className="br-words__side">
          <PencilSimpleIcon aria-hidden="true" /> {says}
        </span>
      )}
    </label>
  );
}

/** A listing's tags, taken out or added in place. */
export function TagList({ review }: { review: ReviewState }) {
  const { listing, patch } = review;
  return (
    <div className="br-tags">
      {listing.tags.map((t) => (
        <span key={t} className="tag tag-neutral">
          {t}
          <button
            type="button"
            aria-label={`Remove ${t}`}
            onClick={() => patch(listing.id, { tags: listing.tags.filter((each) => each !== t) })}
          >
            <XIcon weight="bold" />
          </button>
        </span>
      ))}
      {listing.tags.length < 13 && (
        <input
          placeholder="Add a tag"
          aria-label="Add a tag"
          onKeyDown={(e) => {
            e.stopPropagation();
            const tag = e.currentTarget.value.trim();
            if (e.key !== "Enter" || !tag) return;
            patch(listing.id, { tags: [...listing.tags, tag] });
            e.currentTarget.value = "";
          }}
        />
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

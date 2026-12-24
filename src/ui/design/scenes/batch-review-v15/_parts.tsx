// The pieces every review screen shares. State is local to the frame; nothing is saved.
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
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
/** What a picture is called on it. The colours are one photo, so the colour is enough. */
export const called = (l: Listing, m: Media) =>
  m === l.media[0] ? `First image, ${m.colour}` : m.kind === "colour" ? (m.colour ?? m.name) : describe(m);
/** The size guide and the info card come from the listing template. They are changed there, once, so
 * there is nothing to flag on one listing. */
export const shared = (m: Media) => m.kind === "card";
/** The image editor moves and resizes the print. A video or a shared card has nothing in it to move. */
export const editable = (m: Media) => m.kind === "photo" || m.kind === "colour";

export type Start = {
  at: number;
  approved: string[];
  listings?: Listing[];
  flags?: string[];
  /** What is wrong with a flagged picture, by `listing/picture`. */
  notes?: Record<string, string[]>;
  /** The picture being looked at, by its id. */
  look?: string;
  /** It has only just been flagged, so what is wrong with it is still being asked. */
  asked?: boolean;
  large?: boolean;
  finished?: boolean;
  zoomed?: boolean;
};

/** The batch as the seller works through it: what is approved, what is flagged, where they are. */
export function useReview(start: Start) {
  const [listings, setListings] = useState(start.listings ?? LISTINGS);
  const [approved, setApproved] = useState(() => new Set(start.approved));
  const [flags, setFlags] = useState(() => new Set(start.flags ?? []));
  const [notes, setNotes] = useState<Record<string, string[]>>(start.notes ?? {});
  const [edited, setEdited] = useState(() => new Set<string>());
  /** Flags taken off on the last screen, where the listing then waits for Approve. */
  const [cleared, setCleared] = useState(() => new Set<string>());
  /** Each part of a setup the seller has decided on, and what the listing had before. */
  const [picked, setPicked] = useState<Record<string, Partial<Setup>>>({});
  const [at, setAt] = useState(start.at);
  const [look, setLookAt] = useState<string | null>(start.look ?? null);
  /** Whether what is wrong with the big picture is still being asked: from the flag until it is put
   * away or another picture is looked at. After that the flag itself says it, and a press asks again. */
  const [asking, setAsking] = useState(start.asked ?? false);
  /** The words are being edited, so the keys are theirs. */
  const [typing, setTyping] = useState(false);
  const setLook = (id: string | null) => {
    if (id !== look) setAsking(false);
    setLookAt(id);
  };
  const [finished, setFinished] = useState(start.finished ?? false);
  const [last, setLast] = useState<string | null>(null);
  const [nudge, setNudge] = useState(0);
  const [zoomed, setZoomed] = useState(start.zoomed ?? false);
  const listing = listings[at];

  const flagged = (l: Listing) => l.media.filter((m) => flags.has(flagId(l, m)));
  const unlike = (l: Listing) => SETUP.filter(({ key }) => l.setup[key] !== BATCH_SETUP[key]);
  /** What still needs a decision. */
  const differs = (l: Listing) =>
    approved.has(l.id) ? [] : unlike(l).filter(({ key }) => picked[l.id]?.[key] === undefined);
  const patch = (id: string, change: Partial<Listing>) =>
    setListings((all) => all.map((l) => (l.id === id ? { ...l, ...change } : l)));
  /** The button changes under the pointer when the listing does: a second press straight after the
   * first must not decide about something that has only just come up. */
  const since = useRef(0);
  const settle = () => {
    since.current = Date.now();
  };
  const settled = (after = 450) => Date.now() - since.current > after;
  /** Whatever closes over the page leaves another button where its own Done was. */
  const fold = () => {
    settle();
    setAsking(false);
  };
  const [large, setLargeOn] = useState(start.large ?? false);
  /** Closing the large view ends the question that was asked in it. */
  const setLarge = (on: boolean) => {
    if (!on) fold();
    setLargeOn(on);
  };
  const go = (to: number) => {
    settle();
    setFinished(false);
    setLook(null);
    setLarge(false);
    // Up close a print that sits too low looks fine, so every listing starts with whole shirts.
    setZoomed(false);
    setAt((to + listings.length) % listings.length);
  };
  const waiting = listings.filter(
    (l) => l.id !== listing.id && !approved.has(l.id) && flagged(l).length === 0,
  );
  /** The next listing with nothing decided, going round to the ones passed over earlier. */
  const onward = () => {
    if (!settled()) return;
    const after = waiting.find((l) => listings.indexOf(l) > at) ?? waiting[0];
    if (after) go(listings.indexOf(after));
    else {
      settle();
      setFinished(true);
    }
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
    asking,
    typing,
    setTyping,
    large,
    setLarge,
    /** Done, Close, Esc and the like: not in the same breath as the question that stood over it. */
    shut: () => {
      if (settled()) setLarge(false);
    },
    approved,
    settle,
    settled,
    approve: () => {
      if (!settled()) return;
      setApproval(listing.id, true);
      setLast(listing.id);
      onward();
    },
    approveFixed: (l: Listing) => {
      if (!settled()) return;
      settle();
      setApproval(l.id, true);
    },
    unapprove: (id: string) => {
      if (!settled()) return;
      setApproval(id, false);
      setLast(null);
      go(listings.findIndex((l) => l.id === id));
    },
    last,
    clearLast: () => setLast(null),
    flagged,
    /** Flags a picture and asks what is wrong. Pressed again it only puts the question away, or asks it
     * again: taking a flag off is its own button. */
    flag: (l: Listing, m: Media) => {
      if (shared(m)) return;
      if (flags.has(flagId(l, m))) return setAsking(!asking);
      // Its reasons are asked for on the big picture, so it becomes the big picture.
      setLookAt(m.id);
      setAsking(true);
      setFlags(new Set(flags).add(flagId(l, m)));
      setApproval(l.id, false);
    },
    unflag: (l: Listing, m: Media) => {
      const now = new Set(flags);
      now.delete(flagId(l, m));
      setFlags(now);
      setNotes({ ...notes, [flagId(l, m)]: [] });
      fold();
    },
    fold,
    reasons: (l: Listing, m: Media) => notes[flagId(l, m)] ?? [],
    setReasons: (l: Listing, m: Media, said: string[]) => setNotes({ ...notes, [flagId(l, m)]: said }),
    /** Back from the image editor with the picture changed: the flag has done its job. */
    edit: (l: Listing, m: Media) => {
      settle();
      const id = flagId(l, m);
      const media = l.media.map((each) => (each === m ? { ...m, src: FIXED[id] ?? m.src } : each));
      patch(l.id, { media });
      const now = new Set(flags);
      now.delete(id);
      setFlags(now);
      setEdited(new Set(edited).add(id));
      setApproval(l.id, false);
    },
    /** On second look nothing is wrong with it. */
    clearFlag: (l: Listing, m: Media) => {
      settle();
      const now = new Set(flags);
      now.delete(flagId(l, m));
      setFlags(now);
      setCleared(new Set(cleared).add(flagId(l, m)));
    },
    /** It was the wrong one to clear. */
    unclear: (l: Listing, m: Media) => {
      setFlags(new Set(flags).add(flagId(l, m)));
      const now = new Set(cleared);
      now.delete(flagId(l, m));
      setCleared(now);
    },
    wasEdited: (l: Listing) => l.media.filter((m) => edited.has(flagId(l, m))),
    wasCleared: (l: Listing) => l.media.filter((m) => cleared.has(flagId(l, m))),
    unlike,
    differs,
    picked,
    /** Settles one part of a listing's setup: the batch's, or the one it has. */
    pick: (l: Listing, key: keyof Setup, value: string) => {
      if (!settled()) return;
      settle();
      setPicked({ ...picked, [l.id]: { ...picked[l.id], [key]: l.setup[key] } });
      patch(l.id, { setup: { ...l.setup, [key]: value } });
    },
    /** Asks again about a setup that was settled. */
    unpick: (l: Listing) => {
      settle();
      const { [l.id]: was, ...rest } = picked;
      setPicked(rest);
      patch(l.id, { setup: { ...l.setup, ...was } });
      setApproval(l.id, false);
    },
    /** One picture large, from wherever it is shown. */
    see: (l: Listing, m: Media) => {
      setAt(listings.indexOf(l));
      setLook(m.id);
      setLarge(true);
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
  const [cover] = l.media;
  const photos = l.media.filter((m) => m.kind === "photo" || m.kind === "video");
  const colours = l.media.filter((m) => m.kind === "colour");
  const cards = l.media.filter((m) => m.kind === "card");
  // One order everywhere: the wall's, row by row.
  return { cover, photos, colours, cards, shown: [...photos, ...colours, ...cards] };
}

/** What usually goes wrong with a print, one tap each. */
export const REASONS = ["Too low", "Too big", "Hard to read"];

const GAP = 8;
const EDGE = 24;
const BETWEEN = 28;
/** The heading over the colours, and a pixel for what the browser rounds up. */
const HEAD = 45;
const NAME = 24;
const COLUMN_LEAST = 400;
const PICTURE_MOST = 1000;
/** Space round the words, down to the edge of the window. */
const ROUND = 58;

const cells = (n: number, wall: number) => (wall - GAP * (n - 1)) / n;
/** Lines a text takes in a column, from how wide its letters run on average. */
const lines = (text: string, letter: number, column: number, sign: number) =>
  Math.ceil((text.length * letter) / ((column - sign) * 0.94));
/** Title and lead by the height of the window, as in the stylesheet: width of a letter, height of a line. */
const type = (high: number) =>
  high <= 780
    ? { title: [8.4, 23.6], lead: [6.4, 22.5] }
    : high <= 840
      ? { title: [8.85, 25], lead: [6.7, 23.5] }
      : high < 980
        ? { title: [9.7, 27.3], lead: [7.1, 24.8] }
        : { title: [11, 31], lead: [7.75, 27] };

/** Words this long are set a step smaller, rather than taking their room from every first image. */
const isLong = (l: Listing) => l.title.length > 115 || l.lead.length > 215;
const LONG = { title: 0.86, lead: 0.93 };

/** Sizes for the whole batch, from its fullest listing and its longest words, so nothing moves
 * from one listing to the next. Photos and colours each fill the wall's width, the big picture takes
 * what the window's height leaves it, title and lead are as wide as the picture, and what is over
 * goes to the margins: one shape in every window. Everything shows at once. Nothing is measured again
 * while words are being typed, so the page holds still under them. */
export function useWall(all: Listing[], at: number, page: unknown, typing: boolean) {
  const held = useRef(all);
  if (!typing) held.current = all;
  const listings = held.current;
  const ref = useRef<HTMLElement>(null);
  const [room, setRoom] = useState({ w: 1392, h: 754, below: 78, high: 900 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth - 2 * EDGE;
      const below = Number.parseFloat(getComputedStyle(el).getPropertyValue("--foot"));
      const h = el.clientHeight - below;
      const high = window.innerHeight;
      setRoom((was) => (was.w === w && was.h === h && was.high === high ? was : { w, h, below, high }));
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [page]);
  const each = listings.map(groups);
  const photos = Math.max(...each.map((g) => g.photos.length));
  const colours = Math.max(...each.map((g) => g.colours.length));
  const { title, lead } = type(room.high);
  const words = (width: number) =>
    Math.max(
      ...listings.map((l) => {
        const [t, d] = isLong(l) ? [LONG.title, LONG.lead] : [1, 1];
        return lines(l.title, title[0] * t, width, 44) * title[1] * t + lines(l.lead, lead[0] * d, width, 34) * lead[1] * d;
      }),
    );
  let best = { photo: 0, photosAcross: 4, colour: 0, coloursAcross: 5, wall: 0, spare: 0, picture: 0, edge: EDGE, between: BETWEEN, score: -Infinity };
  for (let p = 3; p <= 8; p++)
    for (let c = 4; c <= 10; c++) {
      const [high, low] = [Math.ceil(photos / p), Math.ceil(colours / c)];
      const fixed = HEAD + NAME * low + GAP * (high + low - 2);
      // Both blocks are as wide as the wall, so its width follows from the height there is.
      const tall =
        (room.h - fixed + (high * GAP * (p - 1)) / p + (low * GAP * (c - 1)) / c) / (high / p + low / c);
      const wall = Math.floor(Math.min(tall, room.w - BETWEEN - COLUMN_LEAST));
      let picture = Math.floor(Math.min(room.w - BETWEEN - wall, PICTURE_MOST));
      while (picture > 200 && picture + words(picture) + ROUND > room.h + room.below) picture -= 2;
      const over = room.w - BETWEEN - wall - picture;
      const [photo, colour] = [cells(p, wall), cells(c, wall)];
      const holes = (high * p - photos) * photo + (low * c - colours) * colour;
      // Under about 104 px a print can't be judged, however much room that leaves the rest.
      const small = Math.max(0, 104 - Math.min(photo, colour));
      const score = picture * 1.8 + photo * 1.6 + colour * 2 - over * 0.4 - holes * 0.45 - small * 8;
      if (score <= best.score) continue;
      const between = BETWEEN + Math.min(16, Math.floor(over / 4));
      best = {
        photo,
        photosAcross: p,
        colour,
        coloursAcross: c,
        wall,
        spare: Math.max(0, Math.floor(room.h - fixed - high * photo - low * colour)),
        picture,
        edge: EDGE + Math.floor((over - (between - BETWEEN)) / 2),
        between,
        score,
      };
    }
  return { ref, room, long: isLong(listings[at]), ...best };
}

/** Brings the print to the middle of the tile and fills most of it, or about half with the collar and
 * the sides of the shirt still round it. */
const onThePrint = ({ print }: Media, half: boolean): React.CSSProperties | undefined => {
  if (!print) return undefined;
  const [x, y, width] = print;
  const scale = half ? Math.max(1, Math.min(1.7, 45 / width)) : Math.min(2.1, 52 / width);
  /** To the middle, but never so far that the photo's edge comes into the tile. */
  const to = (c: number) => Math.min(c * (scale - 1), Math.max((c - 100) * (scale - 1), 50 - c));
  return {
    transformOrigin: `${x}% ${y}%`,
    transform: `translate(${to(x)}%, ${to(y)}%) scale(${scale})`,
  };
};

export function Picture({ media, zoomed = false }: { media: Media; zoomed?: boolean | "half" }) {
  return (
    <>
      <img
        src={media.src}
        alt={describe(media)}
        draggable={false}
        style={zoomed ? onThePrint(media, zoomed === "half") : undefined}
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

/** The sign on a flagged picture where there is no room for its reasons. */
export const Mark = () => (
  <span className="br-mark">
    <FlagIcon weight="fill" />
  </span>
);

/** A gallery picture: click to see it big, flag it from its corner. Once flagged the corner says why,
 * unless the big picture is saying it already, and a click there is a click on the picture. */
export function Tile({
  media,
  flagged,
  reasons,
  now,
  chip,
  zoomed,
  onLook,
  onFlag,
}: {
  media: Media;
  flagged: boolean;
  reasons: string[];
  now?: boolean;
  chip?: string;
  zoomed?: boolean;
  onLook: () => void;
  onFlag: () => void;
}) {
  return (
    <span className={`br-tile ${flagged ? "is-flagged" : ""} ${now ? "is-now" : ""}`}>
      <button type="button" className="br-pic" aria-label={`Look at ${describe(media)}`} onClick={onLook}>
        <Picture media={media} zoomed={zoomed} />
        {media.kind === "photo" && !now && <span className="br-chip is-quiet">{media.colour}</span>}
        {chip && <span className="br-chip">{chip}</span>}
      </button>
      {/* The big picture's own flag is beside it, so its small one doesn't offer a second. */}
      {now && !flagged ? null : flagged ? (
        <span className="br-flag is-on">
          <FlagIcon weight="fill" />
          {reasons.length > 0 && !now && <span>{listed(reasons)}</span>}
        </span>
      ) : (
        <button
          type="button"
          className="br-flag"
          aria-label={`Flag ${describe(media)}`}
          title="Something is wrong with this one"
          onClick={onFlag}
        >
          <FlagIcon weight="bold" />
        </button>
      )}
    </span>
  );
}

/** "Too low, too big" */
export const listed = (reasons: string[]) =>
  reasons.map((r, i) => (i === 0 ? r : r.charAt(0).toLowerCase() + r.slice(1))).join(", ");

export const TITLE_MOST = 140;

/** "T-Shirt" stays on one line. What is saved keeps the plain hyphen. */
const joined = (text: string) => text.replaceAll("T-Shirt", "T\u2011Shirt");
const plain = (text: string) => text.replaceAll("\u2011", "-").replace(/\n/g, " ");

/** Reads as text, edits in place: a click puts the cursor in it, Enter keeps it, Escape undoes it. */
export function Words({
  label,
  value,
  onChange,
  onTyping,
  max,
  className = "",
}: {
  label: string;
  value: string;
  onChange: (next: string) => void;
  onTyping?: (on: boolean) => void;
  max?: number;
  className?: string;
}) {
  const [first] = useState(value);
  const before = useRef(value);
  const over = max !== undefined && value.length > max;
  return (
    <label className={`br-words ${over ? "is-over" : ""} ${className}`}>
      <textarea
        rows={1}
        // "Comfort Colors" is in every title, and a dictionary set to British spelling marks it each time.
        spellCheck={max === undefined}
        aria-label={label}
        value={joined(value)}
        onFocus={() => {
          before.current = value;
          onTyping?.(true);
        }}
        onBlur={() => onTyping?.(false)}
        onChange={(e) => onChange(plain(e.target.value))}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key !== "Escape" && e.key !== "Enter") return;
          e.preventDefault();
          if (e.key === "Escape") onChange(before.current);
          e.currentTarget.blur();
        }}
      />
      <span className="br-words__sign" title={value === first ? `Edit the ${label.toLowerCase()}` : "Saved"}>
        {value === first ? <PencilSimpleIcon /> : <CheckIcon weight="bold" className="is-saved" />}
      </span>
      {max !== undefined && (
        <span className="br-words__count">
          <b>{value.length}</b> of {max}
        </span>
      )}
      <span className="br-words__keys">Enter saves, Esc cancels</span>
    </label>
  );
}

const TAGS_MOST = 13;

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
      {listing.tags.length >= TAGS_MOST ? (
        <span className="br-tags__full">
          {TAGS_MOST} of {TAGS_MOST}. Take one out to add another.
        </span>
      ) : (
        <input
          placeholder="Add a tag"
          aria-label="Add a tag"
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === "Escape") e.currentTarget.blur();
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

/** Says on a scrolling element itself whether there is more below, so that a fade over its end is only
 * there when there is. `whole` is a first screen that ends where it should. */
export function useMore(
  ref: React.RefObject<HTMLElement | null>,
  key: unknown,
  whole: (el: HTMLElement) => boolean = () => false,
) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const look = () =>
      el.toggleAttribute("data-more", !whole(el) && el.scrollTop + el.clientHeight < el.scrollHeight - 12);
    look();
    const size = new ResizeObserver(look);
    size.observe(el);
    for (const each of el.children) size.observe(each);
    el.addEventListener("scroll", look, { passive: true });
    return () => {
      size.disconnect();
      el.removeEventListener("scroll", look);
    };
  }, [key]);
}

/** Keys that work wherever the cursor isn't in a field. */
export function useKeys(keys: Record<string, () => void>) {
  const latest = useRef(keys);
  latest.current = keys;
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      // Held down, a key must not run through listings nobody has looked at.
      if (e.repeat && e.key === "Enter") return e.preventDefault();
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

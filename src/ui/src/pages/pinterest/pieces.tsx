// The pin pieces the week list, the panel and (with PR 7) the phone share, lifted from the
// prototype's pieces.tsx (interactions, *What to copy*) and wired to the review API. Their
// class names and styles are the prototype's.
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { ImageBrokenIcon } from "@phosphor-icons/react/dist/csr/ImageBroken";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { PushPinIcon } from "@phosphor-icons/react/dist/csr/PushPin";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Menu } from "../../components/ui/Menu";
import { Spinner } from "../../components/ui/Spinner";
import { plural } from "../../plural";
import { useMenuDismiss } from "../../hooks/useMenuDismiss";
import { useData } from "../../shell/query";
import {
  dayOfMonth,
  clockTime,
  didntPost,
  monthDay,
  optionsQuery,
  type Pattern,
  type Pin,
  type PinStatus,
  postsAt,
  type Reason,
  reasonOf,
  useWeek,
  type WeekActions,
  whyLine,
  weekday,
} from "./week";

/* ——— Labels ——— */

type PinType = "app" | "scene" | "video";

const TYPE_OF: Record<Pattern, PinType> = {
  mockup: "app",
  artwork: "app",
  model: "scene",
  flatlay: "scene",
  video: "video",
};

const TYPE_ICON: Record<PinType, ReactNode> = {
  app: <PushPinIcon weight="fill" aria-hidden="true" />,
  scene: <SparkleIcon weight="fill" aria-hidden="true" />,
  video: <PlayIcon weight="fill" aria-hidden="true" />,
};

const TYPE_LABEL: Record<PinType, string> = {
  app: "App-made",
  scene: "AI scene",
  video: "App-made video",
};

const PATTERN_LABEL: Record<Pattern, string> = {
  mockup: "Plain mockup",
  artwork: "Artwork alone",
  model: "AI model shot",
  flatlay: "AI flat lay",
  video: "Slideshow",
};

/* ——— Chips ——— */

const REASON_CHIP: Record<Reason, [string, string]> = {
  seasonal: ["tag tag-accent", "Seasonal"],
  new: ["tag tag-accent-2", "New"],
  best: ["tag tag-neutral", "Best seller"],
};

/** The row card's why chip: "Seasonal · New Years Eve", "New" or "Best seller". */
export function WhyChip({ pin }: { pin: Pin }) {
  const reason = reasonOf(pin);
  if (reason === null) return <span className="tag tag-neutral">Your pick</span>;
  const [cls, text] = REASON_CHIP[reason];
  const occasion = pin.reasons.seasonal[0];
  return <span className={cls}>{occasion ? `${text} · ${occasion.name}` : text}</span>;
}

/** The row card's type chip: "App-made", "AI scene" or "App-made video". */
export function TypeChip({ pattern }: { pattern: Pattern }) {
  const type = TYPE_OF[pattern];
  return (
    <span className={`pp-type pp-type--${type}`}>
      {TYPE_ICON[type]}
      {TYPE_LABEL[type]}
    </span>
  );
}

/** The pattern, quietly, under the image: "Plain mockup · App-made · Seasonal · …". */
export function PatternLabel({ pin }: { pin: Pin }) {
  const type = TYPE_OF[pin.pattern];
  return (
    <p className="pp-pattern">
      {TYPE_ICON[type]}
      {PATTERN_LABEL[pin.pattern]} · {TYPE_LABEL[type]} · {whyLine(pin)}
    </p>
  );
}

const check = <CheckIcon key="i" weight="bold" aria-hidden="true" />;

/** Each status's words, chip and icon; text, not colour alone (interactions, *Accessibility*). */
const STATUS: Record<PinStatus, [string, string, ReactNode]> = {
  pending: ["To review", "tag tag-warn", null],
  approved: ["Approved", "tag tag-accent-2", check],
  skipped: ["Skipped", "tag tag-neutral", null],
  uploading: ["Uploading", "tag tag-neutral", <Spinner key="i" size={11} />],
  scheduled: [
    "Scheduled",
    "tag tag-neutral",
    <ClockIcon key="i" weight="bold" aria-hidden="true" />,
  ],
  posted: ["Posted", "tag tag-accent-2", check],
  dropped: ["Missed", "tag tag-neutral", null],
  removed: ["Removed", "tag tag-neutral", null],
};

const DIDNT_POST: [string, string, ReactNode] = [
  "Didn't post",
  "tag tag-warn",
  <WarningCircleIcon key="i" weight="bold" aria-hidden="true" />,
];

/** The pin's status chip; with its slot, its day too: "To review · Mon Dec 28". An approved
 * pin that the check didn't find says "Didn't post" (interactions, *States and failures*). */
export function PinStatusTag({ pin, dated = false }: { pin: Pin; dated?: boolean }) {
  return <StatusTag status={pin.status} at={dated ? pin.slot_at : null} failed={didntPost(pin)} />;
}

/** The status chip; with the pin's slot, its day too: "To review · Mon Dec 28". */
export function StatusTag({
  status,
  at,
  failed = false,
}: {
  status: PinStatus;
  at?: string | null;
  failed?: boolean;
}) {
  const [text, cls, icon] = failed ? DIDNT_POST : STATUS[status];
  return (
    <span className={`${cls} pp-status`}>
      {icon}
      {at ? `${text} · ${weekday(at)} ${monthDay(at)}` : text}
    </span>
  );
}

/** Why a pin didn't post, with Try again, or why it was missed. */
export function PostingNote({ pin }: { pin: Pin }) {
  const { actions } = useWeek();
  if (didntPost(pin))
    return (
      <div className="pp-posting">
        <p className="pp-note pp-note--warn">{pin.error}</p>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => void actions.retryPin(pin.id)}
        >
          Try again
        </button>
      </div>
    );
  if (pin.status === "dropped" && pin.error) return <p className="pp-note">{pin.error}</p>;
  return null;
}

/* ——— The image ——— */

/** The rendered pin: a 2:3 picture, a spinner while it renders, a broken picture when the
 * render failed (interactions, *States and failures*). The logo is in the render itself. */
export function PinImage({ pin, className = "" }: { pin: Pin; className?: string }) {
  const { render } = pin.media;
  return (
    <figure className={`pp-img ${className}`.trimEnd()}>
      {pin.media_url && render !== "failed" && (
        <img
          className="pp-img__photo"
          src={pin.media_url}
          alt={`${pin.listing_name} pin`}
          draggable={false}
        />
      )}
      {render === "pending" && (
        <span className="pp-img__busy" role="status">
          <Spinner />
          <span>Rendering…</span>
        </span>
      )}
      {render === "failed" && (
        <span className="pp-img__broken" role="img" aria-label="The image didn't render">
          <ImageBrokenIcon aria-hidden="true" />
          <span>{pin.media.render_error ?? "The image didn't render"}</span>
        </span>
      )}
    </figure>
  );
}

/* ——— Details ——— */

/** The board the agent matched, or the new one it proposes, with a picker to change it
 * (interactions, *Board*). The bulk CSV makes a missing board when the pin posts. */
function BoardField({ pin, boards }: { pin: Pin; boards: readonly string[] }) {
  const { actions } = useWeek();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  if (pin.locked) return <span>{pin.board}</span>;
  if (naming)
    return (
      <form
        className="pp-board pp-board--new"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void actions.edit(pin.id, { board: name.trim() });
          setNaming(false);
        }}
      >
        <input
          className="input input-sm"
          value={name}
          placeholder="Valentines Day Shirts"
          aria-label="New board name"
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit" className="btn btn-secondary btn-sm">
          Use
        </button>
        <button type="button" className="btn-quiet" onClick={() => setNaming(false)}>
          Cancel
        </button>
      </form>
    );
  const options = boards.includes(pin.board) ? boards : [pin.board, ...boards];
  return (
    <span className="pp-board">
      <select
        className="pp-board__select"
        aria-label="Board"
        value={pin.board}
        onChange={(e) => {
          if (e.target.value !== "__new") void actions.edit(pin.id, { board: e.target.value });
          else {
            setName("");
            setNaming(true);
          }
        }}
      >
        {options.map((b) => (
          <option key={b} value={b}>
            {b}
          </option>
        ))}
        <option value="__new">New board…</option>
      </select>
      {pin.new_board && <span className="tag tag-accent">New board</span>}
    </span>
  );
}

export function PinFacts({ pin, boards }: { pin: Pin; boards: readonly string[] }) {
  return (
    <dl className="pp-facts">
      <div>
        <dt>
          <StorefrontIcon aria-hidden="true" />
          Links to
        </dt>
        <dd className="pp-facts__link">
          <Link
            className="pp-facts__title"
            to={`/listings/${encodeURIComponent(pin.listing_name)}`}
            title={pin.listing_title}
          >
            {pin.listing_title}
          </Link>
          {pin.link && (
            <a className="pp-facts__etsy" href={pin.link} target="_blank" rel="noreferrer">
              Etsy ↗
            </a>
          )}
        </dd>
      </div>
      <div>
        <dt>
          <PushPinIcon aria-hidden="true" />
          Board
        </dt>
        <dd>
          <BoardField pin={pin} boards={boards} />
        </dd>
      </div>
      {pin.slot_at && (
        <div>
          <dt>
            <CalendarBlankIcon aria-hidden="true" />
            {pin.status === "posted" ? "Posted" : "Posts"}
          </dt>
          <dd>{postsAt(pin.slot_at)}</dd>
        </div>
      )}
    </dl>
  );
}

type Variant = { id: string | null; title: string; description: string };

/** The listing's title and description versions; picking one uses it. After Edit text the
 * pin's own words are a version of their own, "Edited" (interactions, *Pin details*). */
export function Variants({ pin, variants }: { pin: Pin; variants: readonly Variant[] }) {
  const { actions } = useWeek();
  const edited = pin.variant_id == null;
  const all: Variant[] = edited
    ? [{ id: null, title: pin.title, description: pin.description }, ...variants]
    : [...variants];
  return (
    <fieldset className="pp-variants">
      <legend className="pp-label">Title and description · {plural(all.length, "version")}</legend>
      {all.map((v) => {
        const on = v.id === (pin.variant_id ?? null);
        return (
          <label key={v.id ?? "edited"} className={on ? "pp-variant is-on" : "pp-variant"}>
            <input
              type="radio"
              name={`variant-${pin.id}`}
              checked={on}
              onChange={() => {
                if (v.id !== null) void actions.edit(pin.id, { variant_id: v.id });
              }}
            />
            <span className="pp-variant__text">
              <span className="pp-variant__title">
                {v.title}
                {v.id === null && <span className="tag tag-neutral ml-2">Edited</span>}
              </span>
              {on && <span className="pp-variant__desc">{v.description}</span>}
            </span>
          </label>
        );
      })}
    </fieldset>
  );
}

/** The app-made Change image choices (interactions, *Pin details*): the listing's mockups as
 * thumbnails, then artwork alone on each colour. Both re-render at once. The AI choices arrive
 * with PR 10 (plan, P1). In the desktop popover they are menu items; in the phone's sheet,
 * plain buttons. */
export function ChangeImageOptions({
  pin,
  onPicked,
  menu = true,
}: {
  pin: Pin;
  onPicked: () => void;
  menu?: boolean;
}) {
  const role = menu ? "menuitem" : undefined;
  const { actions } = useWeek();
  const options = useData(optionsQuery(pin.id)).data;
  const source = pin.source as { mockup?: string; colour?: string };
  const pick = (body: Parameters<WeekActions["changeImage"]>[1]) => {
    void actions.changeImage(pin.id, body);
    onPicked();
  };
  if (!options) return <Spinner />;
  return (
    <>
      <p className="pp-change__head">Plain mockup</p>
      <div className="pp-change__thumbs">
        {options.mockups.map((m, i) => (
          <button
            key={m.path}
            type="button"
            role={role}
            className="pp-change__thumb"
            aria-label={`Mockup ${i + 1}`}
            aria-current={source.mockup === m.path || undefined}
            onClick={() => pick({ pattern: "mockup", mockup: m.path })}
          >
            <img src={m.url} alt="" />
          </button>
        ))}
      </div>
      {options.artwork && (
        <>
          <p className="pp-change__head">Artwork alone</p>
          <div className="pp-change__thumbs">
            {options.colours.map((c) => (
              <button
                key={c.hex}
                type="button"
                role={role}
                className="pp-change__thumb"
                aria-label={`Artwork on ${c.name}`}
                aria-current={source.colour === c.hex.toLowerCase() || undefined}
                onClick={() => pick({ pattern: "artwork", colour: c.hex })}
              >
                <i className="pp-change__swatch" style={{ background: c.hex }} />
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

/** Change image (a popover, or on a phone `onChangeImage`'s sheet) and Edit text, side by
 * side. */
export function PinTools({
  pin,
  onEdit,
  onChangeImage,
}: {
  pin: Pin;
  onEdit: () => void;
  onChangeImage?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useMenuDismiss(open, root, close);
  const rendering = pin.media.render === "pending";
  return (
    <div className="pp-actions">
      <div ref={root} className="pp-change">
        <button
          type="button"
          className="pp-action w-full"
          disabled={rendering}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => (onChangeImage ? onChangeImage() : setOpen((v) => !v))}
        >
          <ArrowsClockwiseIcon aria-hidden="true" />
          {rendering ? "Rendering…" : "Change image"}
        </button>
        {open && (
          <div className="pp-change__float w-full">
            <Menu className="pp-change__menu" label="Change image" origin="top left">
              <ChangeImageOptions pin={pin} onPicked={close} />
            </Menu>
          </div>
        )}
      </div>
      <button type="button" className="pp-action" onClick={onEdit}>
        <PencilSimpleIcon aria-hidden="true" />
        Edit text
      </button>
    </div>
  );
}

const TITLE_MAX = 100;
const DESCRIPTION_MAX = 500;

/** A field with Pinterest's limit counted under it. */
function Counted({
  label,
  value,
  max,
  children,
}: {
  label: string;
  value: string;
  max: number;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1">
      <label className="grid gap-1">
        {label}
        {children}
      </label>
      <span className="pp-edit__count">
        {value.length} / {max}
      </span>
    </div>
  );
}

/** The pin's title and description, edited in place, with Pinterest's limits counted. */
export function EditText({ pin, onDone }: { pin: Pin; onDone: () => void }) {
  const { actions } = useWeek();
  const [title, setTitle] = useState(pin.title);
  const [description, setDescription] = useState(pin.description);
  return (
    <form
      className="pp-edit"
      onSubmit={(event) => {
        event.preventDefault();
        void actions.edit(pin.id, { title, description });
        onDone();
      }}
    >
      <Counted label="Title" value={title} max={TITLE_MAX}>
        <input
          className="input"
          value={title}
          maxLength={TITLE_MAX}
          onChange={(e) => setTitle(e.target.value)}
        />
      </Counted>
      <Counted label="Description" value={description} max={DESCRIPTION_MAX}>
        <textarea
          className="input"
          rows={4}
          value={description}
          maxLength={DESCRIPTION_MAX}
          onChange={(e) => setDescription(e.target.value)}
        />
      </Counted>
      <div className="pp-edit__row">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onDone}>
          Cancel
        </button>
        <button
          type="submit"
          className="btn btn-primary btn-sm"
          disabled={!title.trim() || !description.trim()}
        >
          Save text
        </button>
      </div>
    </form>
  );
}

/** One chip per slot of the week: picking another slot moves the pin there, swapping with
 * the pin it holds, as a drag does. A slot whose pin has gone to Pinterest takes no pin. */
export function DayChips({ pin }: { pin: Pin }) {
  const { week, actions } = useWeek();
  const twice = (at: string) => week.slots.filter((s) => weekday(s.at) === weekday(at)).length > 1;
  return (
    <div>
      <p className="pp-label">Move to another day</p>
      <div className="pp-daychips">
        {week.slots.map((slot) => {
          const here = slot.pin?.id === pin.id;
          const locked = slot.pin?.locked === true;
          return (
            <button
              key={slot.slot}
              type="button"
              className={here ? "pp-daychip is-on" : "pp-daychip is-taken"}
              aria-pressed={here}
              aria-label={[
                `${weekday(slot.at)} ${monthDay(slot.at)}`,
                twice(slot.at) && clockTime(slot.at),
              ]
                .filter(Boolean)
                .join(", ")}
              disabled={!here && locked}
              title={locked && !here ? "Already gone to Pinterest" : undefined}
              onClick={() => {
                if (!here) void actions.move(pin.id, slot.slot);
              }}
            >
              {weekday(slot.at)}
              <b>{dayOfMonth(slot.at)}</b>
              {twice(slot.at) && <small>{clockTime(slot.at)}</small>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// PROTOTYPE (throwaway): the pin pieces both layouts share, ported from the design frames
// (design/components/_pinterest.tsx) onto the app's real primitives and the in-memory store.
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { ImageIcon } from "@phosphor-icons/react/dist/csr/Image";
import { PaletteIcon } from "@phosphor-icons/react/dist/csr/Palette";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { MinusIcon } from "@phosphor-icons/react/dist/csr/Minus";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PauseIcon } from "@phosphor-icons/react/dist/csr/Pause";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { PushPinIcon } from "@phosphor-icons/react/dist/csr/PushPin";
import { ShuffleIcon } from "@phosphor-icons/react/dist/csr/Shuffle";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Menu } from "../../components/ui/Menu";
import { Spinner } from "../../components/ui/Spinner";
import { Tabs } from "../../components/ui/Tabs";
import { useMenuDismiss } from "../../hooks/useMenuDismiss";
import { useIsPhone } from "../../phone/usePhone";
import {
  EXISTING_BOARDS,
  listingLink,
  logo,
  mixFor,
  PATTERN_LABEL,
  type PinStatus,
  type PinType,
  REASON_LABEL,
  TYPE_LABEL,
} from "./data";
import {
  counts,
  type ImageChoice,
  mediaOf,
  proto,
  type ProtoPin,
  promptFor,
  type ScenePrompt,
  scenesLeft,
  useProto,
} from "./store";

const TYPE_ICON: Record<PinType, ReactNode> = {
  app: <PushPinIcon weight="fill" aria-hidden="true" />,
  scene: <SparkleIcon weight="fill" aria-hidden="true" />,
  video: <PlayIcon weight="fill" aria-hidden="true" />,
};

/** The pin as Pinterest will show it: a 2:3 photo with only the small round shop logo top
 * left (and the video badge). The artwork pattern is the print on a flat colour field. */
export function PinImage({
  pin,
  badge = true,
  play = false,
  className,
}: {
  pin: ProtoPin;
  badge?: boolean;
  /** A video pin plays here, muted, with a play/pause control. */
  play?: boolean;
  className?: string;
}) {
  const art = pin.pattern === "artwork";
  const playing = play && pin.type === "video";
  return (
    <figure
      className={["pp-img", art && "pp-img--art", className].filter(Boolean).join(" ")}
      style={art ? { background: pin.bg ?? "transparent" } : undefined}
    >
      {playing ? (
        <PinPlayer pin={pin} />
      ) : (
        <img
          className={art ? "pp-img__art" : "pp-img__photo"}
          src={pin.image}
          alt={`${pin.listing} pin`}
          draggable={false}
        />
      )}
      <img className="pp-img__logo" src={logo} alt="" draggable={false} />
      {badge && !playing && pin.type === "video" && (
        <span className="pp-img__video">
          <PlayIcon weight="fill" aria-hidden="true" />
          0:15
        </span>
      )}
      {pin.busy && (
        <span className="pp-img__busy">
          <Spinner />
          <span>Making an AI {pin.busy === "model" ? "model shot" : "flat lay"} in Kittl…</span>
        </span>
      )}
    </figure>
  );
}

/** A video pin playing: the listing's own slideshow MP4 when it has one, else its slides in
 * turn. Muted and inline, so it plays on an iPhone; the round button pauses it. */
function PinPlayer({ pin }: { pin: ProtoPin }) {
  const src = mediaOf(pin).video;
  const clip = useRef<HTMLVideoElement>(null);
  const [paused, setPaused] = useState(false);
  const slides = [pin.image, ...(pin.slides ?? [])];
  const [at, setAt] = useState(0);
  useEffect(() => {
    if (src || paused) return undefined;
    const timer = window.setInterval(() => setAt((i) => (i + 1) % slides.length), 1600);
    return () => window.clearInterval(timer);
  }, [src, paused, slides.length]);
  const toggle = () => {
    const video = clip.current;
    if (video) {
      if (video.paused) void video.play();
      else video.pause();
    } else setPaused((v) => !v);
  };
  return (
    <>
      {src ? (
        <video
          ref={clip}
          className="pp-img__photo"
          src={src}
          poster={pin.image}
          aria-label={`${pin.listing} slideshow`}
          muted
          loop
          autoPlay
          playsInline
          onPlay={() => setPaused(false)}
          onPause={() => setPaused(true)}
        />
      ) : (
        <img
          className="pp-img__photo"
          src={slides[at % slides.length]}
          alt={`${pin.listing} slideshow, slide ${(at % slides.length) + 1}`}
          draggable={false}
        />
      )}
      <button
        type="button"
        className="pp-img__playpause"
        aria-label={paused ? "Play video" : "Pause video"}
        onClick={(event) => {
          event.stopPropagation();
          toggle();
        }}
      >
        {paused ? (
          <PlayIcon weight="fill" aria-hidden="true" />
        ) : (
          <PauseIcon weight="fill" aria-hidden="true" />
        )}
      </button>
    </>
  );
}

/** The pattern, quietly, under or beside the image: "Model shot · AI scene". */
export function PatternLabel({ pin, className = "" }: { pin: ProtoPin; className?: string }) {
  return (
    <p className={`pp-pattern ${className}`.trimEnd()}>
      {TYPE_ICON[pin.type]}
      {PATTERN_LABEL[pin.pattern]} · {TYPE_LABEL[pin.type]} · {whyLine(pin)}
    </p>
  );
}

/** Why the pin was picked, for the pattern line: "Seasonal: New Years Eve in 3 days". */
function whyLine(pin: ProtoPin): string {
  if (pin.reason === "seasonal") return `Seasonal: ${pin.why}`;
  return pin.reason === "new" ? "New listing" : "Best seller";
}

/** The row card's why chip: "Seasonal · New Years Eve", "New" or "Best seller". */
export function WhyChip({ pin }: { pin: ProtoPin }) {
  const text = pin.reason === "seasonal" ? `Seasonal · ${pin.section}` : REASON_LABEL[pin.reason];
  return <span className={REASON_CLASS[pin.reason]}>{text}</span>;
}

const CHIP_TYPE: Record<PinType, string> = {
  app: "App-made",
  scene: "AI scene",
  video: "App-made video",
};

/** The row card's type chip: "App-made", "AI scene" or "App-made video". */
export function TypeChip({ type }: { type: PinType }) {
  return (
    <span className={`pp-type pp-type--${type}`}>
      {TYPE_ICON[type]}
      {CHIP_TYPE[type]}
    </span>
  );
}

export function TypeTag({ type }: { type: PinType }) {
  return (
    <span className={`pp-type pp-type--${type}`}>
      {TYPE_ICON[type]}
      {TYPE_LABEL[type]}
    </span>
  );
}

const REASON_CLASS = {
  seasonal: "tag tag-accent",
  new: "tag tag-accent-2",
  best: "tag tag-neutral",
} as const;

export function ReasonTag({ pin }: { pin: ProtoPin }) {
  return <span className={REASON_CLASS[pin.reason]}>{REASON_LABEL[pin.reason]}</span>;
}

const STATUS: Record<PinStatus, [string, string, ReactNode]> = {
  pending: ["To review", "tag tag-warn", null],
  approved: [
    "Approved",
    "tag tag-accent-2",
    <CheckIcon key="i" weight="bold" aria-hidden="true" />,
  ],
  skipped: ["Skipped", "tag tag-neutral", null],
  scheduled: [
    "Scheduled",
    "tag tag-neutral",
    <ClockIcon key="i" weight="bold" aria-hidden="true" />,
  ],
  posted: ["Posted", "tag tag-accent-2", <CheckIcon key="i" weight="bold" aria-hidden="true" />],
  failed: [
    "Failed",
    "tag tag-dirty",
    <WarningCircleIcon key="i" weight="bold" aria-hidden="true" />,
  ],
};

/** The status chip; with a pin, its day too: "Scheduled · Mon Dec 28". */
export function StatusTag({ status, pin }: { status: PinStatus; pin?: ProtoPin }) {
  const [text, cls, icon] = STATUS[status];
  return (
    <span className={`${cls} pp-status`}>
      {icon}
      {pin ? `${text} · ${pin.day} ${pin.date}` : text}
    </span>
  );
}

/** The board the agent matched, or the new one it proposes, with a picker to change it. New
 * boards are only made when the pin posts (the bulk CSV makes a missing board by itself). */
function BoardField({ pin }: { pin: ProtoPin }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const posted = pin.status === "posted";
  const options = EXISTING_BOARDS.includes(pin.board)
    ? EXISTING_BOARDS
    : [pin.board, ...EXISTING_BOARDS];
  if (naming)
    return (
      <form
        className="pp-board pp-board--new"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) proto.setBoard(pin.id, name.trim(), true);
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
  return (
    <span className="pp-board">
      {posted ? (
        <span>{pin.board}</span>
      ) : (
        <select
          className="pp-board__select"
          aria-label="Board"
          value={pin.board}
          onChange={(e) => {
            if (e.target.value === "__new") {
              setName("");
              setNaming(true);
            } else
              proto.setBoard(pin.id, e.target.value, !EXISTING_BOARDS.includes(e.target.value));
          }}
        >
          {options.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
          <option value="__new">New board…</option>
        </select>
      )}
      {pin.newBoard && !posted && <span className="tag tag-accent">New board</span>}
    </span>
  );
}

export function PinFacts({ pin, compact = false }: { pin: ProtoPin; compact?: boolean }) {
  return (
    <dl className={compact ? "pp-facts pp-facts--compact" : "pp-facts"}>
      <div>
        <dt>
          <StorefrontIcon aria-hidden="true" />
          Links to
        </dt>
        <dd className="pp-facts__link">
          <Link to={`/listings/${listingLink(pin.listing).slug}`}>{pin.listing}</Link>
          <a
            className="pp-facts__etsy"
            href={`https://www.etsy.com/listing/${listingLink(pin.listing).etsyId}`}
            target="_blank"
            rel="noreferrer"
          >
            Etsy ↗
          </a>
        </dd>
      </div>
      <div>
        <dt>
          <PushPinIcon aria-hidden="true" />
          Board
        </dt>
        <dd>
          <BoardField pin={pin} />
        </dd>
      </div>
      <div>
        <dt>
          <CalendarBlankIcon aria-hidden="true" />
          {pin.status === "posted" ? "Posted" : "Posts"}
        </dt>
        <dd>
          {pin.day} {pin.date}, {pin.time}
        </dd>
      </div>
    </dl>
  );
}

/** The 3–5 title and description versions; picking one uses it. */
export function Variants({ pin }: { pin: ProtoPin }) {
  return (
    <fieldset className="pp-variants">
      <legend className="pp-label">Title and description · {pin.titles.length} versions</legend>
      {pin.titles.map((title, i) => (
        <label key={i} className={i === pin.pick ? "pp-variant is-on" : "pp-variant"}>
          <input
            type="radio"
            name={`variant-${pin.id}`}
            checked={i === pin.pick}
            onChange={() => proto.pick(pin.id, i)}
          />
          <span className="pp-variant__text">
            <span className="pp-variant__title">{title}</span>
            {i === pin.pick && <span className="pp-variant__desc">{pin.descriptions[i]}</span>}
          </span>
        </label>
      ))}
    </fieldset>
  );
}

type ChangeOption = {
  id: ImageChoice | "video";
  icon: ReactNode;
  title: string;
  what: string;
  cost: string;
  disabled?: boolean;
  swatch?: string;
};

function changeOptions(pin: ProtoPin, left: number): ChangeOption[] {
  const m = mediaOf(pin);
  const others = m.mockups.length - (pin.pattern === "mockup" ? 1 : 0);
  const colour =
    m.colours[(pin.pattern === "artwork" ? pin.colourAt + 1 : pin.colourAt) % m.colours.length];
  const ai = left > 0 ? `Uses 1 of the ${left} AI scenes left this month · about a minute` : "";
  const options: ChangeOption[] = [
    {
      id: "mockup",
      icon: <ImageIcon aria-hidden="true" />,
      title: "Another mockup photo",
      what:
        others > 0
          ? `One of the listing's ${m.mockups.length} mockup photos, cropped to 2:3`
          : "The listing has no other mockup photo",
      cost: "Free · instant",
      disabled: others === 0,
    },
    {
      id: "artwork",
      icon: <PaletteIcon aria-hidden="true" />,
      title: "Artwork on a colour",
      what: `The print file on ${colour?.name ?? "a colour"}, one of the listing's shirt colours`,
      cost: "Free · instant",
      ...(colour ? { swatch: colour.hex } : {}),
    },
    {
      id: "model",
      icon: <SparkleIcon weight="fill" aria-hidden="true" />,
      title: "New AI model shot",
      what: "The print on a person, made in Kittl",
      cost: ai || "No AI scenes left this month",
      disabled: left === 0,
    },
    {
      id: "flatlay",
      icon: <SparkleIcon weight="fill" aria-hidden="true" />,
      title: "New AI flat lay",
      what: "A tight flat lay with one prop, made in Kittl",
      cost: ai || "No AI scenes left this month",
      disabled: left === 0,
    },
  ];
  if (pin.type !== "video") return options;
  return [
    {
      id: "video",
      icon: <ShuffleIcon aria-hidden="true" />,
      title: "Another slideshow",
      what: "The same video, the listing's photos in another order",
      cost: "Free · instant",
    },
    ...options,
  ];
}

/** The Change image choices: each says what it does and what it costs. Free ones swap at
 * once; AI ones take a moment and use one of the month's AI scenes. */
export function ChangeImageOptions({
  pin,
  onPicked,
  item = false,
}: {
  pin: ProtoPin;
  onPicked: () => void;
  /** Menu items (desktop popover) rather than plain buttons (phone sheet). */
  item?: boolean;
}) {
  const { settings } = useProto();
  const left = scenesLeft(settings);
  const [prompting, setPrompting] = useState<"model" | "flatlay" | null>(null);
  if (prompting)
    return (
      <PromptForm
        pin={pin}
        choice={prompting}
        onBack={() => setPrompting(null)}
        onGenerate={(prompt) => {
          proto.changeImage(pin.id, prompting, prompt);
          onPicked();
        }}
      />
    );
  return (
    <>
      <p className="pp-change__head">
        {left} of {settings.sceneBudget} AI scenes left this month
      </p>
      {changeOptions(pin, left).map((o) => (
        <button
          key={o.id}
          type="button"
          role={item ? "menuitem" : undefined}
          className="pp-change__opt"
          disabled={o.disabled}
          onClick={() => {
            if (o.id === "model" || o.id === "flatlay") return setPrompting(o.id);
            if (o.id === "video") proto.newVideo(pin.id);
            else proto.changeImage(pin.id, o.id);
            onPicked();
          }}
        >
          <span className="pp-change__icon">
            {o.swatch ? (
              <i className="pp-change__swatch" style={{ background: o.swatch }} />
            ) : (
              o.icon
            )}
          </span>
          <span className="pp-change__text">
            <b>{o.title}</b>
            <span>{o.what}</span>
            <span
              className={o.cost.startsWith("Free") ? "pp-change__cost is-free" : "pp-change__cost"}
            >
              {o.cost}
            </span>
          </span>
        </button>
      ))}
    </>
  );
}

const PROMPT_FIELDS: { key: keyof ScenePrompt; label: string }[] = [
  { key: "setting", label: "Setting" },
  { key: "person", label: "Model or person" },
  { key: "props", label: "Props" },
  { key: "mood", label: "Mood" },
];

/** The AI options' "Edit prompt" step: the scene prompt as fields, then Generate. */
function PromptForm({
  pin,
  choice,
  onBack,
  onGenerate,
}: {
  pin: ProtoPin;
  choice: "model" | "flatlay";
  onBack: () => void;
  onGenerate: (prompt: ScenePrompt) => void;
}) {
  const { style } = useProto();
  const [prompt, setPrompt] = useState<ScenePrompt>(() => promptFor(pin, choice, style));
  return (
    <form
      className="pp-prompt"
      onSubmit={(event) => {
        event.preventDefault();
        onGenerate(prompt);
      }}
    >
      <p className="pp-change__head">
        Edit prompt · new AI {choice === "model" ? "model shot" : "flat lay"}
      </p>
      {PROMPT_FIELDS.map((f) => (
        <label key={f.key} className="ps-field">
          {f.label}
          <input
            className="input"
            value={prompt[f.key]}
            onChange={(e) => setPrompt({ ...prompt, [f.key]: e.target.value })}
          />
        </label>
      ))}
      <p className="pp-prompt__fixed">
        <PushPinIcon aria-hidden="true" />
        The shirt print is placed from the listing's print file automatically.
      </p>
      <p className="pp-note">
        Adds the shop style: {style.shop}
        {style.never.length > 0 && ` Never: ${style.never.join(", ").toLowerCase()}.`}
      </p>
      <div className="pp-edit__row">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onBack}>
          Back
        </button>
        <button type="submit" className="btn btn-primary btn-sm">
          <SparkleIcon weight="fill" aria-hidden="true" />
          Generate
        </button>
      </div>
    </form>
  );
}

/** The prompt an AI pin was made with, read-only. */
export function PromptUsed({ pin }: { pin: ProtoPin }) {
  const { style } = useProto();
  if (pin.type !== "scene") return null;
  const choice = pin.pattern === "flatlay" ? "flatlay" : "model";
  const prompt = pin.prompt ?? promptFor(pin, choice, style);
  return (
    <div className="pp-used">
      <p className="pp-label">Prompt used</p>
      <dl className="pp-facts pp-facts--compact pp-prompt__used">
        {PROMPT_FIELDS.map((f) => (
          <div key={f.key}>
            <dt>{f.label}</dt>
            <dd>{prompt[f.key]}</dd>
          </div>
        ))}
      </dl>
      <p className="pp-note">Print placed from the listing's print file. Shop style added.</p>
    </div>
  );
}

/** Change image and Edit text (and, with Move day, a third) as tool buttons. On a desktop
 * Change image opens a popover; on a phone it calls `onChangeImage` for a sheet. */
export function PinTools({
  pin,
  onEdit,
  onMove,
  onChangeImage,
  className = "pp-actions",
}: {
  pin: ProtoPin;
  onEdit: () => void;
  onMove?: () => void;
  onChangeImage?: () => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<CSSProperties>({});
  const close = useCallback(() => setOpen(false), []);
  useMenuDismiss(open, root, close);
  // Fixed to the window, at the tool row's width, above the row when there is no room below;
  // placed again whenever the popover's content changes size (the Edit prompt step).
  useLayoutEffect(() => {
    if (!open) return undefined;
    const placeIt = () => {
      const box = row.current?.getBoundingClientRect();
      if (!box) return;
      const height = menu.current?.offsetHeight ?? 0;
      const below = box.bottom + 6 + height <= window.innerHeight - 8;
      const top = below ? box.bottom + 6 : Math.max(8, box.top - 6 - height);
      setPlace({ position: "fixed", left: box.left, width: box.width, top });
    };
    placeIt();
    const watch = new ResizeObserver(placeIt);
    if (menu.current) watch.observe(menu.current);
    return () => watch.disconnect();
  }, [open]);
  return (
    <div ref={row} className={className}>
      <div ref={root} className="pp-change">
        <button
          type="button"
          className="pp-action w-full"
          disabled={pin.busy !== null}
          aria-haspopup={onChangeImage ? "dialog" : "menu"}
          aria-expanded={onChangeImage ? undefined : open}
          onClick={() => {
            if (onChangeImage) return onChangeImage();
            const width = row.current?.getBoundingClientRect().width ?? 0;
            setPlace({ position: "fixed", visibility: "hidden", width });
            setOpen((v) => !v);
          }}
        >
          <ArrowsClockwiseIcon aria-hidden="true" />
          {pin.busy ? "Making…" : "Change image"}
        </button>
        {open && (
          <div ref={menu} className="pp-change__float" style={place}>
            <Menu className="pp-change__menu" label="Change image" origin="top left">
              <ChangeImageOptions pin={pin} item onPicked={close} />
            </Menu>
          </div>
        )}
      </div>
      <button type="button" className="pp-action" onClick={onEdit}>
        <PencilSimpleIcon aria-hidden="true" />
        Edit text
      </button>
      {onMove && (
        <button type="button" className="pp-action" onClick={onMove}>
          <CalendarBlankIcon aria-hidden="true" />
          Move day
        </button>
      )}
    </div>
  );
}

/** The chosen version's title and description, edited in place. */
export function EditText({ pin, onDone }: { pin: ProtoPin; onDone: () => void }) {
  const [title, setTitle] = useState(pin.titles[pin.pick] ?? "");
  const [description, setDescription] = useState(pin.descriptions[pin.pick] ?? "");
  return (
    <form
      className="pp-edit"
      onSubmit={(event) => {
        event.preventDefault();
        proto.editText(pin.id, title, description);
        onDone();
      }}
    >
      <label className="ps-field">
        Title
        <input
          className="input"
          value={title}
          maxLength={100}
          onChange={(e) => setTitle(e.target.value)}
        />
      </label>
      <label className="ps-field">
        Description
        <textarea
          className="input"
          rows={4}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
      </label>
      <div className="pp-edit__row">
        <button type="button" className="btn btn-secondary btn-sm" onClick={onDone}>
          Cancel
        </button>
        <button type="submit" className="btn btn-primary btn-sm">
          Save text
        </button>
      </div>
    </form>
  );
}

/** One chip per slot of the week: picking another slot swaps the two pins. */
export function DayChips({ pin }: { pin: ProtoPin }) {
  const { pins } = useProto();
  const twice = (p: ProtoPin) => pins.filter((q) => q.day === p.day).length > 1;
  return (
    <div>
      <p className="pp-label">Move to another day</p>
      <div className="pp-daychips">
        {pins.map((slot, i) => (
          <button
            key={slot.id}
            type="button"
            className={slot.id === pin.id ? "pp-daychip is-on" : "pp-daychip is-taken"}
            aria-pressed={slot.id === pin.id}
            disabled={slot.status === "posted"}
            title={slot.status === "posted" ? "Already posted" : undefined}
            onClick={() => proto.move(pin.id, i)}
          >
            {slot.day}
            <b>{slot.date.split(" ")[1]}</b>
            {twice(slot) && <small>{slot.time.startsWith("12") ? "noon" : "8 pm"}</small>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Seven days as bars: what each slot holds and how far the review is. */
export function WeekDots({ pins, current }: { pins: ProtoPin[]; current?: string }) {
  return (
    <ol className="pp-dots" aria-label="This week's pins">
      {pins.map((p) => (
        <li
          key={p.id}
          className={`pp-dot pp-dot--${p.status}${p.id === current ? " is-current" : ""}`}
        >
          <span className="pp-dot__day">{p.day.slice(0, 1)}</span>
          <span className="pp-dot__mark" aria-label={`${p.day}: ${STATUS[p.status][0]}`} />
        </li>
      ))}
    </ol>
  );
}

export function MixLine({ pins }: { pins: ProtoPin[] }) {
  const n = (t: PinType) => pins.filter((p) => p.type === t && p.status !== "skipped").length;
  const everyOther = mixFor(pins.length).videoEveryOther;
  return (
    <p className="pp-mix">
      <span>
        {TYPE_ICON.app}
        {n("app")} app-made
      </span>
      <span>
        {TYPE_ICON.scene}
        {n("scene")} AI {n("scene") === 1 ? "scene" : "scenes"}
      </span>
      {n("video") > 0 ? (
        <span>
          {TYPE_ICON.video}
          {n("video")} video
        </span>
      ) : (
        everyOther && (
          <span className="pp-mix__quiet">
            {TYPE_ICON.video}
            Video every other week, next Jan 4–10
          </span>
        )
      )}
    </p>
  );
}

export type PinterestTab = "week" | "year" | "stats" | "settings";

/** The Pinterest page's tabs, under the page head: the week, This Year, Pin stats and Settings. */
export function PinterestTabs({ value }: { value: PinterestTab }) {
  const { phase } = useProto();
  const navigate = useNavigate();
  const to: Record<PinterestTab, string> = {
    week: "/pinterest",
    year: "/pinterest/year",
    stats: "/pinterest/stats",
    settings: "/pinterest/settings",
  };
  return (
    <Tabs
      label="Pinterest"
      className="pp-tabs"
      value={value}
      onChange={(tab) => navigate(to[tab], { replace: true })}
      tabs={[
        { id: "week", label: phase === "review" ? "Next week" : "This week" },
        { id: "year", label: "This Year" },
        { id: "stats", label: "Pin stats" },
        { id: "settings", label: "Settings" },
      ]}
    />
  );
}

export function Stepper({
  value,
  label,
  onChange,
  min = 0,
  max = 99,
}: {
  value: number;
  label: string;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
}) {
  return (
    <span className="ps-stepper" role="group" aria-label={label}>
      <button
        type="button"
        aria-label={`Fewer ${label}`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        <MinusIcon weight="bold" />
      </button>
      <output>{value}</output>
      <button
        type="button"
        aria-label={`More ${label}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        <PlusIcon weight="bold" />
      </button>
    </span>
  );
}

/** PROTOTYPE ONLY: a floating control to reset the fake week, jump to Thursday, and see the
 * state. Not part of the design being judged. */
export function PrototypeBar() {
  const state = useProto();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const isPhone = useIsPhone();
  const c = counts(state.pins);
  const summary =
    state.phase === "review"
      ? `Reviewing · ${c.approved} approved · ${c.skipped} skipped · ${c.pending} to review`
      : `Week scheduled · ${c.posted} posted · ${c.failed} failed · ${c.scheduled} scheduled · ${c.skipped} skipped`;
  const go = (to: string) => {
    setOpen(false);
    if (to !== pathname) navigate(to);
  };
  return (
    <div className="proto-bar" data-open={open || undefined}>
      {open && (
        <div className="proto-bar__panel" role="dialog" aria-label="Prototype controls">
          <p className="proto-bar__state">{summary}</p>
          <p className="proto-bar__last">Last: {state.last}</p>
          <div className="proto-bar__buttons">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                proto.reset();
                go(isPhone ? "/pinterest/push" : "/pinterest");
              }}
            >
              Reset prototype
            </button>
            {state.phase === "week" && !state.thursday && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  proto.jumpToThursday();
                  go("/pinterest");
                }}
              >
                Jump to Thursday
              </button>
            )}
            {isPhone && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => go("/pinterest/push")}
              >
                Push screen
              </button>
            )}
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => go("/")}>
              Dashboard
            </button>
          </div>
        </div>
      )}
      <button
        type="button"
        className="proto-bar__toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        Prototype {open ? "▴" : "▾"}
      </button>
    </div>
  );
}

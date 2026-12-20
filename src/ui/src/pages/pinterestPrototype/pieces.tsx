// PROTOTYPE (throwaway): the pin pieces both layouts share, ported from the design frames
// (design/components/_pinterest.tsx) onto the app's real primitives and the in-memory store.
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { MinusIcon } from "@phosphor-icons/react/dist/csr/Minus";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { PushPinIcon } from "@phosphor-icons/react/dist/csr/PushPin";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import { StorefrontIcon } from "@phosphor-icons/react/dist/csr/Storefront";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import { type ReactNode, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Segmented } from "../../components/ui/Segmented";
import { Spinner } from "../../components/ui/Spinner";
import { useIsPhone } from "../../phone/usePhone";
import { logo, type PinStatus, type PinType, REASON_LABEL, TYPE_LABEL } from "./data";
import { counts, proto, type ProtoPin, SLOTS, useProto } from "./store";

const TYPE_ICON: Record<PinType, ReactNode> = {
  app: <PushPinIcon weight="fill" aria-hidden="true" />,
  scene: <SparkleIcon weight="fill" aria-hidden="true" />,
  video: <PlayIcon weight="fill" aria-hidden="true" />,
};

/** What "make another" is called for each pin type. */
export const NEW_LABEL: Record<PinType, string> = {
  app: "New image",
  scene: "New scene",
  video: "New video",
};

/** The pin as Pinterest will show it: 2:3 photo, the shop logo, the video badge and, with the
 * bottom-line layout, five words or fewer along the bottom. */
export function PinImage({
  pin,
  strip = pin.withStrip,
  badge = true,
  className,
}: {
  pin: ProtoPin;
  strip?: boolean;
  badge?: boolean;
  className?: string;
}) {
  return (
    <figure className={["pp-img", className].filter(Boolean).join(" ")}>
      <img className="pp-img__photo" src={pin.image} alt={`${pin.listing} pin`} draggable={false} />
      <img className="pp-img__logo" src={logo} alt="" draggable={false} />
      {badge && pin.type === "video" && (
        <span className="pp-img__video">
          <PlayIcon weight="fill" aria-hidden="true" />
          0:15
        </span>
      )}
      {strip && <figcaption className="pp-img__strip">{pin.strip}</figcaption>}
      {pin.busy && (
        <span className="pp-img__busy">
          <Spinner />
        </span>
      )}
    </figure>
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

export function StatusTag({ status }: { status: PinStatus }) {
  const [text, cls, icon] = STATUS[status];
  return (
    <span className={`${cls} pp-status`}>
      {icon}
      {text}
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
        <dd>
          {pin.listing}
          {!compact && <span className="pp-facts__why">{pin.why}</span>}
        </dd>
      </div>
      <div>
        <dt>
          <PushPinIcon aria-hidden="true" />
          Board
        </dt>
        <dd>{pin.board}</dd>
      </div>
      <div>
        <dt>
          <CalendarBlankIcon aria-hidden="true" />
          Posts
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

export function StripToggle({ pin }: { pin: ProtoPin }) {
  return (
    <Segmented
      label="Pin layout"
      className="pp-seg"
      value={pin.withStrip ? "strip" : "photo"}
      options={[
        { value: "photo", label: "Photo only" },
        { value: "strip", label: "With bottom line" },
      ]}
      onChange={(v) => proto.setStrip(pin.id, v === "strip")}
    />
  );
}

/** New image / scene / video and Edit text, as two (or with Move day, three) tool buttons. */
export function PinTools({
  pin,
  onEdit,
  onMove,
  className = "pp-actions",
}: {
  pin: ProtoPin;
  onEdit: () => void;
  onMove?: () => void;
  className?: string;
}) {
  return (
    <div className={className}>
      <button
        type="button"
        className="pp-action"
        disabled={pin.busy}
        onClick={() => proto.newImage(pin.id)}
      >
        <ArrowsClockwiseIcon aria-hidden="true" />
        {pin.busy ? "Making…" : NEW_LABEL[pin.type]}
      </button>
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

/** Seven day chips: picking another day swaps the two pins. */
export function DayChips({ pin }: { pin: ProtoPin }) {
  const { pins } = useProto();
  const here = pins.findIndex((p) => p.id === pin.id);
  const posted = (i: number) => pins[i]?.status === "posted";
  return (
    <div>
      <p className="pp-label">Move to another day</p>
      <div className="pp-daychips">
        {SLOTS.map((slot, i) => (
          <button
            key={slot.day}
            type="button"
            className={i === here ? "pp-daychip is-on" : "pp-daychip is-taken"}
            aria-pressed={i === here}
            disabled={posted(i)}
            title={posted(i) ? "Already posted" : undefined}
            onClick={() => proto.move(pin.id, i)}
          >
            {slot.day}
            <b>{slot.date.split(" ")[1]}</b>
          </button>
        ))}
      </div>
      <p className="pp-note mt-[6px]">Moving onto a taken day swaps the two pins.</p>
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
  return (
    <p className="pp-mix">
      <span>
        {TYPE_ICON.app}
        {n("app")} app-made
      </span>
      <span>
        {TYPE_ICON.scene}
        {n("scene")} AI scenes
      </span>
      <span>
        {TYPE_ICON.video}
        {n("video")} video
      </span>
    </p>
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

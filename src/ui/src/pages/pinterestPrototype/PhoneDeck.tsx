// PROTOTYPE (throwaway): direction B on a phone, second round. One pin at a time, the card
// filling the screen. Approve and Skip are buttons and the card shows the decision; swiping
// only pages to the next or previous pin (the app's usePager), so a decision can be swiped
// back to and changed. Tapping the card opens the edit sheet.
import { CaretLeftIcon } from "@phosphor-icons/react/dist/csr/CaretLeft";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { PageHead } from "../../components/ui/PageHead";
import { PhoneSheet } from "../../phone/PhoneSheet";
import { usePager } from "../../phone/usePager";
import {
  ChangeImageOptions,
  DayChips,
  EditText,
  PatternLabel,
  PinFacts,
  PinImage,
  PinTools,
  ReasonTag,
  WeekDots,
} from "./pieces";
import { counts, longDay, proto, type ProtoPin, useProto } from "./store";
/** Where Back goes: the dashboard card and the push both say where they came from. */
export function useBackCrumb() {
  const from = (useLocation().state as { from?: string } | null)?.from;
  return from === "dashboard"
    ? { label: "Dashboard", to: "/" }
    : { label: "Pinterest", to: "/pinterest" };
}

function dotClass(i: number, shown: number, pick: number): string {
  if (i === shown) return "is-on";
  return i === pick ? "is-use" : "";
}

function Wordings({ pin }: { pin: ProtoPin }) {
  const [shown, setShown] = useState(pin.pick);
  const zone = useRef<HTMLDivElement>(null);
  const items = useMemo(() => pin.titles.map((_, i) => i), [pin.titles]);
  const { previous, next } = usePager(zone, { items, current: shown, onPick: setShown });
  const inUse = shown === pin.pick;
  return (
    <div>
      <p className="pp-label">
        Wording · {shown + 1} of {pin.titles.length}, swipe for others
      </p>
      <div ref={zone} className={inUse ? "pb-version is-on" : "pb-version"}>
        <span className="pb-version__n">{inUse ? "In use" : `Version ${shown + 1}`}</span>
        <span className="pb-version__title">{pin.titles[shown]}</span>
        <span className="pb-version__desc">{pin.descriptions[shown]}</span>
      </div>
      <div className="pb-version-nav">
        <button
          type="button"
          className="btn btn-icon"
          aria-label="Previous wording"
          disabled={previous === null}
          onClick={() => previous !== null && setShown(previous)}
        >
          <CaretLeftIcon aria-hidden="true" />
        </button>
        <span className="pb-version-dots" aria-hidden="true">
          {items.map((i) => (
            <span key={i} className={dotClass(i, shown, pin.pick)} />
          ))}
        </span>
        <button
          type="button"
          className="btn btn-icon"
          aria-label="Next wording"
          disabled={next === null}
          onClick={() => next !== null && setShown(next)}
        >
          <CaretRightIcon aria-hidden="true" />
        </button>
      </div>
      {!inUse && (
        <button
          type="button"
          className="btn btn-primary w-full"
          onClick={() => proto.pick(pin.id, shown)}
        >
          Use this wording
        </button>
      )}
    </div>
  );
}

/** Change image on a phone: the same choices as the desktop popover, in a sheet. */
export function ChangeImageSheet({ pin, onClose }: { pin: ProtoPin; onClose: () => void }) {
  return (
    <PhoneSheet title="Change image" onClose={onClose} className="pb-sheet">
      <div className="pb-sheet__body pp-change--sheet">
        <ChangeImageOptions pin={pin} onPicked={onClose} />
      </div>
    </PhoneSheet>
  );
}

function EditSheet({ pin, onClose }: { pin: ProtoPin; onClose: () => void }) {
  const [mode, setMode] = useState<"main" | "text" | "move">("main");
  const [picking, setPicking] = useState(false);
  return (
    <>
      <PhoneSheet
        open={!picking}
        title={`${longDay(pin.day)}'s pin`}
        onClose={onClose}
        className="pb-sheet"
      >
        <div className="pb-sheet__body">
          <div className="pb-sheet__pin">
            <div className="grid gap-1">
              <PinImage pin={pin} />
            </div>
            <div className="grid content-start gap-2">
              <PatternLabel pin={pin} />
              <PinFacts pin={pin} compact />
            </div>
          </div>
          {mode === "text" ? (
            <EditText key={`${pin.id}-${pin.pick}`} pin={pin} onDone={() => setMode("main")} />
          ) : (
            <Wordings key={pin.id} pin={pin} />
          )}
          <PinTools
            pin={pin}
            className="pb-tools"
            onEdit={() => setMode("text")}
            onMove={() => setMode(mode === "move" ? "main" : "move")}
            onChangeImage={() => setPicking(true)}
          />
          {mode === "move" && <DayChips pin={pin} />}
        </div>
      </PhoneSheet>
      {picking && <ChangeImageSheet pin={pin} onClose={() => setPicking(false)} />}
    </>
  );
}

const DECIDED_LABEL = { approved: "Approved", skipped: "Skipped" } as const;

type Decided = keyof typeof DECIDED_LABEL | null;

/** Skip, Edit and Approve. A pressed Skip or Approve shows the decision; pressing it again
 * takes it back. */
function DecideRow({
  pin,
  decided,
  onDecide,
  onEdit,
}: {
  pin: ProtoPin;
  decided: Decided;
  onDecide: (approve: boolean) => void;
  onEdit: () => void;
}) {
  const skipped = decided === "skipped";
  const approved = decided === "approved";
  return (
    <div className="pb-decide">
      <button
        type="button"
        className={skipped ? "pb-btn pb-btn--skip is-on" : "pb-btn pb-btn--skip"}
        aria-pressed={skipped}
        onClick={() => (skipped ? proto.undo(pin.id, true) : onDecide(false))}
      >
        <XIcon weight="bold" aria-hidden="true" />
        {skipped ? "Skipped" : "Skip"}
      </button>
      <button type="button" className="pb-btn pb-btn--edit" aria-label="Edit" onClick={onEdit}>
        <PencilSimpleIcon aria-hidden="true" />
      </button>
      <button
        type="button"
        className={approved ? "pb-btn pb-btn--ok is-on" : "pb-btn pb-btn--ok"}
        aria-pressed={approved}
        onClick={() => (approved ? proto.undo(pin.id, true) : onDecide(true))}
      >
        <CheckIcon weight="bold" aria-hidden="true" />
        {approved ? "Approved" : "Approve"}
      </button>
    </div>
  );
}

export function PhoneDeck() {
  const { pins, phase } = useProto();
  const navigate = useNavigate();
  const back = useBackCrumb();
  const [editing, setEditing] = useState(false);
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      pins.findIndex((p) => p.status === "pending"),
    ),
  );
  const zone = useRef<HTMLDivElement>(null);
  const advance = useRef<number | undefined>(undefined);
  const items = useMemo(() => pins.map((_, i) => i), [pins]);
  const { previous, next } = usePager(zone, {
    items,
    current: at,
    onPick: (i) => {
      window.clearTimeout(advance.current);
      setAt(i);
    },
    enabled: !editing,
    waitForPictures: true,
  });
  const c = counts(pins);
  useEffect(() => () => window.clearTimeout(advance.current), []);
  useEffect(() => {
    if (phase === "week")
      navigate("/pinterest/done", {
        replace: true,
        state: { from: back.to === "/" ? "dashboard" : undefined },
      });
  }, [phase, navigate, back.to]);
  const pin = pins[at] ?? pins[0];
  if (!pin || phase === "week") return null;

  /** Decide this pin; after a beat, move to the next one still to review. */
  const decide = (approve: boolean) => {
    if (approve) proto.approve(pin.id, true);
    else proto.skip(pin.id, true);
    const order = [...pins.keys()];
    const after = [...order.slice(at + 1), ...order.slice(0, at)];
    const to = after.find((i) => pins[i]?.status === "pending");
    window.clearTimeout(advance.current);
    if (to !== undefined) advance.current = window.setTimeout(() => setAt(to), 450);
  };
  const decided: Decided =
    pin.status === "approved" || pin.status === "skipped" ? pin.status : null;

  return (
    <div className="pb-deck pb-deck--paged">
      <PageHead
        className="pp-headless"
        crumbs={[back]}
        title={<h1 className="sr-only">Review next week's pins</h1>}
      />
      <p className="pb-count">
        <b>
          {at + 1} of {pins.length}
        </b>
        <span className="pp-note">
          {longDay(pin.day)} {pin.date}, {pin.time}
        </span>
      </p>
      <WeekDots pins={pins} current={pin.id} />
      <div ref={zone} className="pb-pager">
        <article
          className={decided ? `pb-card is-${decided}` : "pb-card"}
          role="button"
          tabIndex={0}
          aria-label={`${longDay(pin.day)} pin, tap for details`}
          onClick={() => setEditing(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") setEditing(true);
            if (e.key === "ArrowRight" && next !== null) setAt(next);
            if (e.key === "ArrowLeft" && previous !== null) setAt(previous);
          }}
        >
          <PinImage pin={pin} />
          {decided && (
            <span className={`pb-decided pb-decided--${decided}`}>
              {decided === "approved" ? (
                <CheckIcon weight="bold" aria-hidden="true" />
              ) : (
                <XIcon weight="bold" aria-hidden="true" />
              )}
              {DECIDED_LABEL[decided]}
            </span>
          )}
          <div className="pb-card__body">
            <div className="pb-card__tags">
              <PatternLabel pin={pin} />
              <ReasonTag pin={pin} />
            </div>
            <p className="pb-card__title">{pin.titles[pin.pick]}</p>
            <p className="pb-card__meta">
              {pin.listing} · {pin.board}
            </p>
          </div>
        </article>
        <button
          type="button"
          className="pb-page pb-page--prev"
          aria-label="Previous pin"
          disabled={previous === null}
          onClick={() => previous !== null && setAt(previous)}
        >
          <CaretLeftIcon weight="bold" aria-hidden="true" />
        </button>
        <button
          type="button"
          className="pb-page pb-page--next"
          aria-label="Next pin"
          disabled={next === null}
          onClick={() => next !== null && setAt(next)}
        >
          <CaretRightIcon weight="bold" aria-hidden="true" />
        </button>
      </div>
      <DecideRow pin={pin} decided={decided} onDecide={decide} onEdit={() => setEditing(true)} />
      {c.pending > 0 ? (
        <button type="button" className="btn btn-ghost pb-all" onClick={() => proto.approveRest()}>
          Approve all {c.pending} left
        </button>
      ) : (
        <button type="button" className="btn btn-primary pb-all" onClick={() => proto.finish()}>
          All decided · schedule {c.approved} pin{c.approved === 1 ? "" : "s"}
        </button>
      )}
      {editing && <EditSheet pin={pin} onClose={() => setEditing(false)} />}
    </div>
  );
}

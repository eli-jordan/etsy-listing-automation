// The weeks on a phone (interactions, *The week on a phone*), lifted from the prototype's
// PhoneWeek.tsx and built like the listing editor's phone images list: a fixed slot per day
// whose card's ⋮⋮ handle drags it to another day (`useReorder`), a swipe left that shows Remove
// (`SwipeReveal`), and a tap that opens the pin's full-screen page (`PinnedScreen`), whose
// picture a sideways swipe pages through the week (`usePager`). Swiping never approves or skips.
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { CalendarBlankIcon } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { DotsSixVerticalIcon } from "@phosphor-icons/react/dist/csr/DotsSixVertical";
import { LockIcon } from "@phosphor-icons/react/dist/csr/Lock";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useMemo, useRef, useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ActionLink } from "../../components/ActionLink";
import { PhoneSheet } from "../../phone/PhoneSheet";
import { SwipeReveal } from "../../phone/SwipeReveal";
import { usePager } from "../../phone/usePager";
import { useReorder } from "../../phone/useReorder";
import { PinnedScreen } from "../editor/phone/PinnedScreen";
import { FillPanel } from "./DesktopWeek";
import { PinDetails } from "./PinDetails";
import { PinImage } from "./PinImage";
import {
  ChangeImageOptions,
  DayChips,
  EditText,
  PatternLabel,
  PinChips,
  PinStatusTag,
  PostingNote,
} from "./pieces";
import type { Pin, PinWeek, WeekSlot } from "./week";
import { canApprove, clockTime, longWeekday, monthDay, weekday } from "./weekPage";
import { type ShownWeek, useWeek, WeekContext } from "./weekActions";
import { WeekSection } from "./WeekSection";

const LIST = "/pinterest";
/** How long a decided pin stays on screen before the next one to review slides in. */
const DECIDED_BEAT_MS = 350;

/** "Mon Dec 28 · 8 pm". */
const when = (at: string) => `${weekday(at)} ${monthDay(at)} · ${clockTime(at)}`;

function RowThumb({ pin }: { pin: Pin }) {
  return (
    <span className="pl-thumb">
      <PinImage pin={pin} />
      {pin.pattern === "video" && (
        <span className="pl-thumb__play" aria-label="Video">
          <PlayIcon weight="fill" aria-hidden="true" />
        </span>
      )}
    </span>
  );
}

type Handle = ReturnType<ReturnType<typeof useReorder>["handle"]>;

/** The row's left edge: the ⋮⋮ that drags a pin, a lock on one gone to Pinterest, nothing on
 * an empty slot (it moves only as the others take the slots in order). */
function RowGrip({ pin, handle }: { pin: Pin | null; handle: Handle }) {
  if (pin === null) return <span className="w-[40px] flex-none" aria-hidden="true" />;
  if (pin.locked)
    return (
      <span
        className="grid min-h-[64px] w-[40px] flex-none place-items-center text-ink-faint"
        title="Gone to Pinterest: it keeps its day"
      >
        <LockIcon size={16} aria-hidden="true" />
      </span>
    );
  return (
    <span
      {...handle}
      data-swipe-ignore
      className="grid min-h-[84px] w-[40px] flex-none cursor-grab place-items-center text-ink-faint select-none"
      title="Drag to another day"
      aria-hidden="true"
    >
      <DotsSixVerticalIcon size={22} weight="bold" />
    </span>
  );
}

/** A slot's card, the part of the row that moves when a pin is dragged to another day. */
function PinCard({
  slot,
  cardRef,
  handle,
}: {
  slot: WeekSlot;
  cardRef: (element: HTMLElement | null) => (() => void) | undefined;
  handle: Handle;
}) {
  const { week, actions } = useWeek();
  const navigate = useNavigate();
  const { pin } = slot;
  const open = () =>
    pin
      ? navigate(`${LIST}/pin/${pin.id}`, { state: { from: "list" } })
      : navigate(`${LIST}/fill/${week.id}/${slot.slot}`, { state: { from: "list" } });
  const remove =
    pin && !pin.locked
      ? [
          {
            label: `Remove ${pin.title} from the week`,
            short: "Remove",
            icon: <TrashIcon />,
            tone: "bad" as const,
            onPress: () => void actions.edit(pin.id, { status: "removed" }),
          },
        ]
      : [];
  return (
    <div
      ref={cardRef}
      className={`pl-row relative rounded-[12px] data-lifted:[box-shadow:var(--shadow-md)] is-${pin?.status ?? "empty"}`}
    >
      <SwipeReveal
        actions={remove}
        reachable
        className="flex h-full items-center rounded-[12px] border border-divider bg-surface"
      >
        <RowGrip pin={pin} handle={handle} />
        <button
          type="button"
          className="pl-row__open"
          aria-label={
            pin
              ? `Open ${when(slot.at)}: ${pin.title}`
              : `${weekday(slot.at)} ${monthDay(slot.at)}: no pin, tap to fill`
          }
          onClick={open}
        >
          {pin ? <RowThumb pin={pin} /> : <span className="pl-thumb pl-thumb--gap" />}
          <span className="pl-row__text">
            <span className="pl-row__title">{pin ? pin.title : "No pin"}</span>
            {pin ? <PinChips pin={pin} /> : <span className="pp-note">Tap to fill</span>}
          </span>
          <CaretRightIcon className="flex-none text-ink-faint" aria-hidden="true" />
        </button>
      </SwipeReveal>
    </div>
  );
}

/** The week as a list of fixed slots, as on the desktop: each day and time stays put and only
 * the cards move. A drop that would move a pin gone to Pinterest slides back; any other takes
 * the pins' slots in their new order (`actions.reorder`). */
function PhoneWeekList({ slots }: { slots: readonly WeekSlot[] }) {
  const { week, view, actions } = useWeek();
  // The list may leave out folded days, so its rows are counted among the week's slots.
  const at = (row: number) => week.slots.findIndex((s) => s.slot === slots[row]?.slot);
  const reorder = useReorder({
    count: slots.length,
    onCommit: (from, to) => void actions.reorder(at(from), at(to)),
    arrange: (from, to) => {
      const order = slots.map((_, i) => i);
      order.splice(from, 1);
      order.splice(to, 0, from);
      const keepsLocked = order.every((row, i) => row === i || !slots[row]?.pin?.locked);
      return keepsLocked ? order : null;
    },
  });
  return (
    <ol className="pl-list" aria-label={`${view.name}'s pins`}>
      {slots.map((slot, i) => (
        <li key={slot.slot} className="pl-slot">
          <span className="pl-slot__when">{when(slot.at)}</span>
          <PinCard
            key={slot.pin?.id ?? "empty"}
            slot={slot}
            cardRef={reorder.row(i).ref}
            handle={reorder.handle(i)}
          />
        </li>
      ))}
    </ol>
  );
}

/** Skip and Approve, pinned under the page while the pin waits; once decided, the chosen one
 * stays pressed and pressing it again undoes, as the desktop row's Undo does. */
function DecideBar({ pin, onDecided }: { pin: Pin; onDecided: () => void }) {
  const { actions } = useWeek();
  if (pin.status !== "pending" && pin.status !== "approved" && pin.status !== "skipped")
    return null;
  const decide = (status: "approved" | "skipped") => {
    if (pin.status === status) {
      void actions.edit(pin.id, { status: "pending" });
      return;
    }
    void actions.edit(pin.id, { status });
    if (pin.status === "pending") onDecided();
  };
  const skipped = pin.status === "skipped";
  const approved = pin.status === "approved";
  return (
    <div className="pd-bar">
      <button
        type="button"
        className={skipped ? "pb-btn pb-btn--skip is-on" : "pb-btn pb-btn--skip"}
        aria-pressed={skipped}
        onClick={() => decide("skipped")}
      >
        <XIcon weight="bold" aria-hidden="true" />
        {skipped ? "Skipped" : "Skip"}
      </button>
      <button
        type="button"
        className={approved ? "pb-btn pb-btn--ok is-on" : "pb-btn pb-btn--ok"}
        aria-pressed={approved}
        disabled={!canApprove(pin)}
        onClick={() => decide("approved")}
      >
        <CheckIcon weight="bold" aria-hidden="true" />
        {approved ? "Approved" : "Approve"}
      </button>
    </div>
  );
}

type Sheet = "image" | "text" | "move" | null;

/** The page's sheets: Change image, Edit text and Move to another day. */
function PinSheets({ pin, sheet, onClose }: { pin: Pin; sheet: Sheet; onClose: () => void }) {
  if (sheet === "image")
    return (
      <PhoneSheet title="Change image" onClose={onClose} className="pb-sheet">
        <div className="pb-sheet__body pp-change--sheet">
          <ChangeImageOptions pin={pin} onPicked={onClose} menu={false} />
        </div>
      </PhoneSheet>
    );
  if (sheet === "text")
    return (
      <PhoneSheet title="Edit text" onClose={onClose} done={false} className="pb-sheet">
        <div className="pb-sheet__body">
          <EditText pin={pin} onDone={onClose} />
        </div>
      </PhoneSheet>
    );
  if (sheet === "move")
    return (
      <PhoneSheet title="Move to another day" onClose={onClose} className="pb-sheet">
        <div className="pb-sheet__body">
          <DayChips pin={pin} />
        </div>
      </PhoneSheet>
    );
  return null;
}

/** The ⋯'s actions: what Pin details offers, and Remove (the swipe's alternative). */
function PinMore({
  pin,
  onSheet,
  onRemove,
}: {
  pin: Pin;
  onSheet: (sheet: Sheet) => void;
  onRemove: () => void;
}) {
  return (
    <>
      <ActionLink
        icon={<ArrowsClockwiseIcon aria-hidden="true" />}
        disabled={pin.media.render === "pending" || pin.remaking != null}
        onClick={() => onSheet("image")}
      >
        Change image
      </ActionLink>
      <ActionLink icon={<PencilSimpleIcon aria-hidden="true" />} onClick={() => onSheet("text")}>
        Edit text
      </ActionLink>
      <ActionLink icon={<CalendarBlankIcon aria-hidden="true" />} onClick={() => onSheet("move")}>
        Move to another day
      </ActionLink>
      <ActionLink tone="danger" icon={<TrashIcon aria-hidden="true" />} onClick={onRemove}>
        Remove
      </ActionLink>
    </>
  );
}

/** Back to the list: back through history when the list opened the page, else to its address. */
function useClose() {
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from;
  return {
    from,
    close: () => (from === "list" ? navigate(-1) : navigate(LIST, { replace: true })),
  };
}

/** The next pin to review after `pin`, round the week's end; none once every pin is decided. */
function nextToReview(week: PinWeek, pin: Pin): string | null {
  const pins = week.slots.flatMap((s) => (s.pin ? [s.pin] : []));
  const i = pins.findIndex((p) => p.id === pin.id);
  const after = [...pins.slice(i + 1), ...pins.slice(0, Math.max(i, 0))];
  return after.find((p) => p.status === "pending")?.id ?? null;
}

/** One pin's full-screen page: the picture, which a sideways swipe pages through the week's
 * pins, then its pattern, status and details; Skip and Approve stay at the bottom. */
function PhonePinPage({ id }: { id: string }) {
  const { week, actions } = useWeek();
  const navigate = useNavigate();
  const { from, close } = useClose();
  const [sheet, setSheet] = useState<Sheet>(null);
  const zone = useRef<HTMLDivElement>(null);
  const items = useMemo(() => week.slots.flatMap((s) => (s.pin ? [s.pin.id] : [])), [week.slots]);
  const go = (to: string) => navigate(`${LIST}/pin/${to}`, { replace: true, state: { from } });
  usePager(zone, { items, current: id, onPick: go, waitForPictures: true });
  const slot = week.slots.find((s) => s.pin?.id === id);
  const pin = slot?.pin;
  if (!slot || !pin) return <Navigate to={LIST} replace />;
  const onDecided = () => {
    const next = nextToReview(week, pin);
    window.setTimeout(() => (next ? go(next) : close()), DECIDED_BEAT_MS);
  };
  const remove = () => {
    void actions.edit(pin.id, { status: "removed" });
    close();
  };
  return (
    <PinnedScreen
      title={`${weekday(slot.at)} ${monthDay(slot.at)} · ${items.indexOf(pin.id) + 1} of ${items.length}`}
      back="The week"
      onClose={close}
      routed
      {...(pin.locked
        ? {}
        : {
            more: <PinMore pin={pin} onSheet={setSheet} onRemove={remove} />,
            moreTitle: pin.listing_title,
          })}
    >
      <div className="pd-page">
        <div className="pd-scroll">
          <div ref={zone} className="pd-pic">
            <PinImage key={pin.id} pin={pin} play />
          </div>
          <div className="pd-body">
            <PatternLabel pin={pin} />
            <span>
              <PinStatusTag pin={pin} dated />
            </span>
            <PostingNote pin={pin} />
            <PinDetails
              pin={pin}
              sheets={{ changeImage: () => setSheet("image"), editText: () => setSheet("text") }}
            />
          </div>
        </div>
        <DecideBar pin={pin} onDecided={onDecided} />
      </div>
      <PinSheets pin={pin} sheet={sheet} onClose={() => setSheet(null)} />
    </PinnedScreen>
  );
}

/** Fill an empty day on its own page (`/pinterest/fill/<week>/<slot>`), the desktop's Fill panel
 * inside. A slot that has a pin by now goes back to the list. */
function PhoneFillPage({ slot }: { slot: number }) {
  const { week } = useWeek();
  const { close } = useClose();
  const found = week.slots.find((s) => s.slot === slot);
  if (!found || found.pin) return <Navigate to={LIST} replace />;
  return (
    <PinnedScreen
      title={`Fill ${longWeekday(found.at)}, ${monthDay(found.at)}`}
      back="The week"
      onClose={close}
      routed
    >
      <div className="pd-body">
        <FillPanel slot={found} onDone={close} titled={false} />
      </div>
    </PinnedScreen>
  );
}

/** The page open over the lists, in the week it belongs to; the list when no week on show has
 * it (a push about a pin whose week is over). */
function OpenPage({
  shown,
  pin,
  fill,
}: {
  shown: readonly ShownWeek[];
  pin: string | undefined;
  fill: PhoneFill | undefined;
}) {
  const held = shown.find(({ week }) =>
    pin === undefined ? week.id === fill?.week : week.slots.some((s) => s.pin?.id === pin),
  );
  if (!held) return <Navigate to={LIST} replace />;
  return (
    <WeekContext.Provider value={held}>
      {pin !== undefined && <PhonePinPage id={pin} />}
      {fill !== undefined && <PhoneFillPage slot={fill.slot} />}
    </WeekContext.Provider>
  );
}

export interface PhoneFill {
  week: string;
  slot: number;
}

/** The phone's weeks, one list under the other, and over them the open pin's page or a day's
 * Fill (interactions, *Where it sits*: `/pinterest/pin/<id>`, `/pinterest/fill/<week>/<slot>`). */
export function PhoneWeeks({
  shown,
  pin,
  fill,
}: {
  shown: readonly ShownWeek[];
  pin: string | undefined;
  fill: PhoneFill | undefined;
}) {
  return (
    <>
      <div className="pp-weeks">
        {shown.map((one) => (
          <WeekSection key={one.week.id} shown={one}>
            {(slots) => <PhoneWeekList slots={slots} />}
          </WeekSection>
        ))}
      </div>
      {(pin !== undefined || fill !== undefined) && (
        <OpenPage shown={shown} pin={pin} fill={fill} />
      )}
    </>
  );
}

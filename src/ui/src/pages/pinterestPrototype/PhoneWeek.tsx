// PROTOTYPE (throwaway): the phone's week, round 3. One list-plus-detail pattern for both Next
// week (to review) and This week (scheduled or posted), modelled on the listing editor's phone
// images list (pages/editor/phone/ImagesList.tsx): a row per pin with a ⋮⋮ handle that drags it
// to another day (`useReorder`), a swipe left that shows Remove (`SwipeReveal`), and a tap that
// opens the pin's full-screen page (`PinnedScreen`), whose picture a sideways swipe pages
// through the week (`usePager`). Swiping never approves or skips.
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { DotsSixVerticalIcon } from "@phosphor-icons/react/dist/csr/DotsSixVertical";
import { LockIcon } from "@phosphor-icons/react/dist/csr/Lock";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ActionLink } from "../../components/ActionLink";
import { PhoneSheet } from "../../phone/PhoneSheet";
import { SwipeReveal } from "../../phone/SwipeReveal";
import { usePager } from "../../phone/usePager";
import { useReorder } from "../../phone/useReorder";
import { PinnedScreen } from "../editor/phone/PinnedScreen";
import { describeDays, FAILED_REASON, WEEK } from "./data";
import { PinDetails } from "./PinDetails";
import { RemakeBar } from "./Remake";
import { ChangeImageOptions, PatternLabel, PinImage, StatusTag } from "./pieces";
import { counts, longDay, proto, type ProtoPin, useProto } from "./store";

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

const shortTime = (pin: ProtoPin) => (pin.time.startsWith("12") ? "noon" : "8 pm");

/** A posted or failed pin keeps its day: it has gone out (or tried to). */
const locked = (pin: ProtoPin) => pin.status === "posted" || pin.status === "failed";

function RowThumb({ pin }: { pin: ProtoPin }) {
  return (
    <span className="pl-thumb">
      <PinImage pin={pin} badge={false} />
      {pin.type === "video" && (
        <span className="pl-thumb__play" aria-label="Video">
          <PlayIcon weight="fill" aria-hidden="true" />
        </span>
      )}
    </span>
  );
}

function PinRow({
  pin,
  slot,
  rowRef,
  handle,
}: {
  pin: ProtoPin;
  slot: number;
  rowRef: (element: HTMLElement | null) => (() => void) | undefined;
  handle: ReturnType<ReturnType<typeof useReorder>["handle"]> | null;
}) {
  const navigate = useNavigate();
  const empty = pin.status === "skipped";
  const when = `${pin.day} ${pin.date} · ${shortTime(pin)}`;
  const open = () =>
    empty
      ? navigate(`/pinterest/fill/${slot}`)
      : navigate(`/pinterest/pin/${pin.id}`, { state: { from: "list" } });
  return (
    <li
      ref={rowRef}
      className="pl-row relative rounded-[12px] data-lifted:[box-shadow:var(--shadow-md)]"
    >
      <SwipeReveal
        actions={
          empty || locked(pin)
            ? []
            : [
                {
                  label: `Remove ${pin.listing} from the week`,
                  short: "Remove",
                  icon: <TrashIcon />,
                  tone: "bad",
                  onPress: () => proto.skip(pin.id, true),
                },
              ]
        }
        reachable
        className="flex items-center rounded-[12px] border border-divider bg-surface"
      >
        {handle === null ? (
          <span
            className="grid min-h-[64px] w-[40px] flex-none place-items-center text-ink-faint"
            title="Already gone out: it keeps its day"
          >
            <LockIcon size={16} aria-hidden="true" />
          </span>
        ) : (
          <span
            {...handle}
            className="grid min-h-[84px] w-[40px] flex-none cursor-grab place-items-center text-ink-faint select-none"
            title="Drag to another day"
            aria-hidden="true"
          >
            <DotsSixVerticalIcon size={22} weight="bold" />
          </span>
        )}
        <button
          type="button"
          className="pl-row__open"
          aria-label={
            empty ? `${longDay(pin.day)}: no pin, tap to fill` : `Open ${when}: ${pin.listing}`
          }
          onClick={open}
        >
          {empty ? (
            <span className="pl-thumb pl-thumb--gap" aria-hidden="true" />
          ) : (
            <RowThumb pin={pin} />
          )}
          <span className="pl-row__text">
            <span className="pl-row__when">{when}</span>
            {empty ? (
              <>
                <span className="pl-row__title">No pin</span>
                <span className="pp-note">Tap to fill</span>
              </>
            ) : (
              <>
                <span className="pl-row__title">{pin.titles[pin.pick]}</span>
                <StatusTag status={pin.status} />
              </>
            )}
          </span>
          <CaretRightIcon className="flex-none text-ink-faint" aria-hidden="true" />
        </button>
      </SwipeReveal>
    </li>
  );
}

function NeedsYou({ pins }: { pins: ProtoPin[] }) {
  const failed = pins.filter((p) => p.status === "failed");
  if (failed.length === 0) return null;
  return (
    <section className="pp-section">
      <h2 className="pp-label">Needs you</h2>
      <div className="grid gap-2">
        {failed.map((p) => (
          <div key={p.id} className="pb-need">
            <PinImage pin={p} badge={false} />
            <div className="grid content-start gap-[6px]">
              <StatusTag status="failed" />
              <b className="text-md">
                {p.day} {p.date} · {p.listing}
              </b>
              <span className="pp-note pp-note--danger">{FAILED_REASON}</span>
              <div className="flex gap-2">
                <button type="button" className="btn btn-primary" onClick={() => proto.retry(p.id)}>
                  <ArrowCounterClockwiseIcon weight="bold" aria-hidden="true" />
                  Retry tonight
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => proto.skip(p.id)}
                >
                  Skip
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

/** Start, Approve all and, once every pin is decided, Schedule: the way to finish the review. */
function ReviewActions({ pins }: { pins: ProtoPin[] }) {
  const navigate = useNavigate();
  const c = counts(pins);
  const first = pins.find((p) => p.status === "pending");
  if (!first)
    return (
      <div className="pl-actions">
        <button type="button" className="btn btn-primary" onClick={() => proto.finish()}>
          <CheckIcon weight="bold" aria-hidden="true" />
          Finish review · schedule {c.approved} pin{c.approved === 1 ? "" : "s"}
        </button>
      </div>
    );
  return (
    <div className="pl-actions">
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => navigate(`/pinterest/pin/${first.id}`, { state: { from: "list" } })}
      >
        {c.pending === c.total ? "Review pins" : `Review the ${c.pending} left`}
      </button>
      <button type="button" className="btn btn-secondary" onClick={() => proto.approveRest(true)}>
        Approve all {c.pending} left
      </button>
    </div>
  );
}

/** The week as a list, in day order. */
export function PhoneWeekList() {
  const state = useProto();
  const { pins, phase } = state;
  const reorder = useReorder({
    count: pins.length,
    onCommit: (from, to) => proto.reorder(from, to),
    // A posted or failed pin keeps its day: refuse a drop that would move one.
    arrange: (from, to) => {
      const order = pins.map((_, i) => i);
      order.splice(from, 1);
      order.splice(to, 0, from);
      return order.every((row, i) => row === i || !locked(pins[row] as ProtoPin)) ? order : null;
    },
  });
  const c = counts(pins);
  const review = phase === "review";
  const meta = review
    ? `${WEEK} · ${describeDays(state.settings.days)}, 8 pm ET · ${c.approved} of ${c.total} approved`
    : [WEEK, `${c.posted} posted`, `${c.scheduled} to come`, c.failed && `${c.failed} failed`]
        .filter(Boolean)
        .join(" · ");
  return (
    <div className="pl-week">
      <p className="pp-note mb-3">{meta}</p>
      {review ? <ReviewActions pins={pins} /> : <NeedsYou pins={pins} />}
      <RemakeBar />
      <ol className="pl-list" aria-label={review ? "Next week's pins" : "This week's pins"}>
        {pins.map((p, i) => (
          <PinRow
            key={p.id}
            pin={p}
            slot={i}
            rowRef={reorder.row(i).ref}
            handle={locked(p) ? null : reorder.handle(i)}
          />
        ))}
      </ol>
      <p className="pp-note mt-3 mb-3">
        {review
          ? "Drag ⋮⋮ to move a pin to another day. Swipe left to take one out. Nothing posts until you approve it."
          : "Next week's pins arrive Saturday at 9 am, with a push."}
      </p>
    </div>
  );
}

/** Approve and Skip, sticky under the page; a decided pin says so and can change its mind. */
function DecideBar({ pin, onDecided }: { pin: ProtoPin; onDecided: () => void }) {
  const { pins } = useProto();
  const navigate = useNavigate();
  const c = counts(pins);
  if (pin.status !== "pending" && pin.status !== "approved") return null;
  const approved = pin.status === "approved";
  if (approved && c.pending === 0)
    return (
      <div className="pd-bar">
        <button
          type="button"
          className="btn btn-primary pd-bar__wide"
          onClick={() => {
            proto.finish();
            navigate("/pinterest", { replace: true });
          }}
        >
          <CheckIcon weight="bold" aria-hidden="true" />
          All decided · schedule {c.approved} pin{c.approved === 1 ? "" : "s"}
        </button>
      </div>
    );
  return (
    <div className="pd-bar">
      <button
        type="button"
        className="pb-btn pb-btn--skip"
        onClick={() => {
          proto.skip(pin.id, true);
          onDecided();
        }}
      >
        <XIcon weight="bold" aria-hidden="true" />
        Skip
      </button>
      <button
        type="button"
        className={approved ? "pb-btn pb-btn--ok is-on" : "pb-btn pb-btn--ok"}
        aria-pressed={approved}
        onClick={() => {
          if (approved) proto.undo(pin.id, true);
          else {
            proto.approve(pin.id, true);
            onDecided();
          }
        }}
      >
        <CheckIcon weight="bold" aria-hidden="true" />
        {approved ? "Approved" : "Approve"}
      </button>
    </div>
  );
}

/** One pin's full-screen page: the picture or video on top, which a sideways swipe pages
 * through the week's pins, then its pattern and details; Approve and Skip stay at the bottom. */
export function PhonePinPage({ id }: { id: string }) {
  const { pins } = useProto();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;
  const [picking, setPicking] = useState(false);
  const zone = useRef<HTMLDivElement>(null);
  const shown = useMemo(() => pins.filter((p) => p.status !== "skipped").map((p) => p.id), [pins]);
  const go = (to: string) => navigate(`/pinterest/pin/${to}`, { replace: true, state: { from } });
  const pin = pins.find((p) => p.id === id);
  const items = pin && !shown.includes(pin.id) ? [...shown, pin.id] : shown;
  usePager(zone, { items, current: id, onPick: go, waitForPictures: true });
  const close = () => (from === "list" ? navigate(-1) : navigate("/pinterest", { replace: true }));
  if (!pin) return null;
  const at = items.indexOf(pin.id);
  /** After a decision, the next pin still to review, after a beat. */
  const onDecided = () => {
    const order = pins.map((p) => p.id);
    const i = order.indexOf(pin.id);
    const after = [...order.slice(i + 1), ...order.slice(0, i)];
    const next = after.find((q) => pins.find((p) => p.id === q)?.status === "pending");
    if (next) window.setTimeout(() => go(next), 350);
  };
  return (
    <PinnedScreen
      title={`${pin.day} ${pin.date} · ${at + 1} of ${items.length}`}
      back="The week"
      onClose={close}
      routed
      {...(locked(pin)
        ? {}
        : {
            more: (
              <ActionLink
                tone="danger"
                icon={<TrashIcon aria-hidden="true" />}
                onClick={() => {
                  proto.skip(pin.id, true);
                  close();
                }}
              >
                Take out of the week
              </ActionLink>
            ),
            moreTitle: pin.listing,
          })}
    >
      <div className="pd-page">
        <div className="pd-scroll">
          <div ref={zone} className="pd-pic">
            <PinImage key={pin.id} pin={pin} play />
          </div>
          <div className="pd-body">
            <PatternLabel pin={pin} />
            <PinDetails pin={pin} phone onChangeImage={() => setPicking(true)} />
          </div>
        </div>
        <DecideBar pin={pin} onDecided={onDecided} />
      </div>
      {picking && <ChangeImageSheet pin={pin} onClose={() => setPicking(false)} />}
    </PinnedScreen>
  );
}

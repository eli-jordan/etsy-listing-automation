// The week on a desktop (interactions, *The week on a desktop*), lifted from the prototype's
// DesktopWeek.tsx: one fixed row per slot whose pin card drags to another slot, and the
// selected slot in the panel with its Pin and Details tabs, or Fill for an empty slot.
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { DotsSixVerticalIcon } from "@phosphor-icons/react/dist/csr/DotsSixVertical";
import { TrashIcon } from "@phosphor-icons/react/dist/csr/Trash";
import { type MouseEvent, useMemo, useState } from "react";
import { Alert } from "../../components/ui/Alert";
import { LoadingLine } from "../../components/ui/EmptyState";
import { Tabs } from "../../components/ui/Tabs";
import { useData } from "../../shell/query";
import { PinDetails } from "./PinDetails";
import { PatternLabel, PinImage, PinStatusTag, PostingNote, TypeChip, WhyChip } from "./pieces";
import {
  canApprove,
  imageBusy,
  fillListingsQuery,
  longWeekday,
  monthDay,
  type Pin,
  type PinWeek,
  useWeek,
  type WeekActions,
  WeekContext,
  weekday,
  type WeekSlot,
} from "./week";

const stop = (fn: () => void) => (event: MouseEvent) => {
  event.stopPropagation();
  fn();
};

/** What a row offers: the decision while the pin waits, Undo once decided. */
function RowActions({ pin }: { pin: Pin }) {
  const { actions } = useWeek();
  if (pin.status === "pending")
    return (
      <>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={stop(() => void actions.edit(pin.id, { status: "skipped" }))}
        >
          Skip
        </button>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          disabled={!canApprove(pin)}
          onClick={stop(() => void actions.edit(pin.id, { status: "approved" }))}
        >
          Approve
        </button>
      </>
    );
  if (pin.status === "approved" || pin.status === "skipped")
    return (
      <button
        type="button"
        className="btn-quiet"
        onClick={stop(() => void actions.edit(pin.id, { status: "pending" }))}
      >
        Undo
      </button>
    );
  return null;
}

function CardBody({ pin }: { pin: Pin }) {
  return (
    <>
      <PinImage pin={pin} compact />
      <span className="pad-main">
        <span className="pad-title">{pin.title}</span>
        <span className="pad-chips">
          {imageBusy(pin) && <span className="tag tag-neutral">{imageBusy(pin)}</span>}
          {pin.status !== "pending" && <PinStatusTag pin={pin} />}
          <WhyChip pin={pin} />
          <TypeChip pattern={pin.pattern} />
        </span>
      </span>
    </>
  );
}

type Drag = {
  dragId: string | null;
  over: number | null;
  landed: string[];
  start: (id: string) => void;
  enter: (slot: number | null) => void;
  drop: (slot: WeekSlot) => void;
  end: () => void;
};

/** How long both cards play their landing after a drop (interactions, *Drag to another day*). */
const LANDED_MS = 400;

function useDrag(onMove: (pin: string, slot: number) => Promise<unknown>): Drag {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<number | null>(null);
  const [landed, setLanded] = useState<string[]>([]);
  const end = () => {
    setDragId(null);
    setOver(null);
  };
  return {
    dragId,
    over,
    landed,
    start: setDragId,
    enter: setOver,
    drop: (slot) => {
      if (dragId && !slot.pin?.locked) {
        const moved = slot.pin ? [dragId, slot.pin.id] : [dragId];
        // The landing plays once the cards stand where the server put them, not on the old
        // places while a slow answer is on its way.
        void onMove(dragId, slot.slot).then(() => {
          setLanded(moved);
          window.setTimeout(() => setLanded([]), LANDED_MS);
        });
      }
      end();
    },
    end,
  };
}

function rowClass(
  pin: Pin | null,
  state: { selected: boolean; movable: boolean; leaving: boolean; drag: Drag },
): string {
  const { selected, movable, leaving, drag } = state;
  return [
    "pad-row",
    selected && "is-sel",
    pin ? `is-${pin.status}` : "is-skipped",
    movable && "is-movable",
    pin && drag.dragId === pin.id && "is-dragging",
    leaving && "is-leaving",
    pin && drag.landed.includes(pin.id) && "is-landed",
  ]
    .filter(Boolean)
    .join(" ");
}

/** The card's picture, words and actions, or "No pin" with Fill. */
function SlotCard({ pin, onFill }: { pin: Pin | null; onFill: () => void }) {
  if (pin)
    return (
      <>
        <CardBody pin={pin} />
        <span className="pad-act">
          <RowActions pin={pin} />
        </span>
      </>
    );
  return (
    <>
      <span className="pad-gap" aria-hidden="true" />
      <span className="pad-main pad-empty">No pin</span>
      <span className="pad-act">
        <button type="button" className="btn btn-secondary btn-sm" onClick={stop(onFill)}>
          Fill
        </button>
      </span>
    </>
  );
}

/** One fixed slot: the day label stays put, the pin card in it is what moves. Dropping a card
 * on another slot swaps the two pins (an empty slot just takes it); pins gone to Pinterest,
 * missed or removed have no handle and take no drops. */
function Slot({
  slot,
  selected,
  drag,
  onSelect,
  onFill,
}: {
  slot: WeekSlot;
  selected: boolean;
  drag: Drag;
  onSelect: () => void;
  onFill: () => void;
}) {
  const { pin } = slot;
  const movable = pin !== null && !pin.locked;
  const target = drag.dragId !== null && drag.dragId !== pin?.id && !pin?.locked;
  const leaving = target && drag.over === slot.slot;
  const cls = rowClass(pin, { selected, movable, leaving, drag });
  const day = `${longWeekday(slot.at)} ${monthDay(slot.at)}`;
  return (
    <li
      className={["pad-slot", leaving && "is-target"].filter(Boolean).join(" ")}
      onDragOver={(e) => {
        if (!target) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (drag.over !== slot.slot) drag.enter(slot.slot);
      }}
      onDragLeave={(e) => {
        if (target && !e.currentTarget.contains(e.relatedTarget as Node | null)) drag.enter(null);
      }}
      onDrop={(e) => {
        if (!target) return;
        e.preventDefault();
        drag.drop(slot);
      }}
    >
      <span className="pad-date">
        <b>{weekday(slot.at)}</b> {monthDay(slot.at)}
      </span>
      <div
        className={cls}
        role="button"
        draggable={movable}
        onDragStart={(e) => {
          if (!pin) return;
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", pin.id);
          drag.start(pin.id);
        }}
        onDragEnd={drag.end}
        onClick={onSelect}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect();
          }
        }}
        tabIndex={0}
        aria-label={pin ? `${day}: ${pin.listing_name}` : `${day}: no pin`}
        aria-current={selected || undefined}
      >
        <span className="pad-grip" aria-hidden="true">
          {movable && <DotsSixVerticalIcon weight="bold" />}
        </span>
        <SlotCard pin={pin} onFill={onFill} />
      </div>
    </li>
  );
}

/** Fill an empty slot: a search over the listings Fill may use, the week's shortlist first
 * with its reason; picking one makes an app-made pin (interactions, *The week on a desktop*). */
export function FillPanel({
  slot,
  onDone,
  titled = true,
}: {
  slot: WeekSlot;
  onDone: () => void;
  /** False on a phone's Fill page, whose bar already names the day. */
  titled?: boolean;
}) {
  const { actions } = useWeek();
  const [q, setQ] = useState("");
  const read = useData(fillListingsQuery(q.trim()));
  const day = `${longWeekday(slot.at)}, ${monthDay(slot.at)}`;
  return (
    <aside className="pp-panel" aria-label={`Fill ${day}`}>
      {titled && <h2 className="pp-panel__title">Fill {day}</h2>}
      <input
        className="input"
        type="search"
        value={q}
        placeholder="Search listings"
        aria-label="Search listings"
        onChange={(e) => setQ(e.target.value)}
      />
      {read.isPending && <LoadingLine>Finding listings…</LoadingLine>}
      <div className="grid gap-2">
        {read.data?.map((listing) => (
          <div key={listing.name} className="pa-pick grid-cols-[minmax(0,1fr)_auto]!">
            <span>
              <b className="block text-md">{listing.title}</b>
              <span className="pp-note">
                {listing.shortlisted
                  ? "On this week's shortlist"
                  : (listing.section ?? listing.name)}
              </span>
            </span>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              aria-label={`Pin ${listing.title}`}
              onClick={() => {
                void actions.fill(slot.slot, listing.name);
                onDone();
              }}
            >
              Pin this
            </button>
          </div>
        ))}
      </div>
    </aside>
  );
}

function EmptyPanel({ slot, onFill }: { slot: WeekSlot; onFill: () => void }) {
  return (
    <aside className="pp-panel" aria-label={`${longWeekday(slot.at)} pin`}>
      <h2 className="pp-panel__title">No pin on {longWeekday(slot.at)}</h2>
      <p className="pp-note">Fill the day with any listing, or leave it empty.</p>
      <button type="button" className="btn btn-primary btn-sm justify-self-start" onClick={onFill}>
        Fill
      </button>
    </aside>
  );
}

type PanelTab = "pin" | "details";

/** What the Pin tab offers under the picture: the decision while the pin waits. */
function PinPaneActions({ pin }: { pin: Pin }) {
  const { actions } = useWeek();
  if (pin.status !== "pending") return null;
  return (
    <div className="pp-panel__decide">
      <button
        type="button"
        className="btn btn-secondary"
        onClick={() => void actions.edit(pin.id, { status: "skipped" })}
      >
        Skip
      </button>
      <button
        type="button"
        className="btn btn-primary"
        disabled={!canApprove(pin)}
        onClick={() => void actions.edit(pin.id, { status: "approved" })}
      >
        <CheckIcon weight="bold" aria-hidden="true" />
        Approve
      </button>
    </div>
  );
}

/** The selected pin in two tabs: Pin, the picture sized to the window with the decision, and
 * Details, the rest. The panel never scrolls by itself: the Details tab lets the page scroll. */
function PinPanel({ pin }: { pin: Pin }) {
  const { actions } = useWeek();
  const [tab, setTab] = useState<PanelTab>("pin");
  return (
    <aside
      className={tab === "pin" ? "pp-panel pp-panel--fit" : "pp-panel pp-panel--grow"}
      aria-label={pin.slot_at ? `${longWeekday(pin.slot_at)} pin` : "Pin"}
    >
      <div className="pp-panel__tabrow">
        <Tabs<PanelTab>
          label="Pin"
          className="pp-panel__tabs"
          value={tab}
          onChange={setTab}
          tabs={[
            { id: "pin", label: "Pin" },
            { id: "details", label: "Details" },
          ]}
        />
        <PinStatusTag pin={pin} dated />
        {!pin.locked && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void actions.edit(pin.id, { status: "removed" })}
          >
            <TrashIcon aria-hidden="true" />
            Remove
          </button>
        )}
      </div>
      <PostingNote pin={pin} />
      {tab === "pin" ? (
        <div className="pp-pane">
          <PinImage pin={pin} className="pp-pane__pic" play />
          <PatternLabel pin={pin} />
          <PinPaneActions pin={pin} />
        </div>
      ) : (
        <PinDetails pin={pin} />
      )}
    </aside>
  );
}

/** The warnings above the list (interactions, *States and failures*). */
export function WeekAlerts({ week, actions }: { week: PinWeek; actions: WeekActions }) {
  const { failure } = actions;
  const days = week.empty === 1 ? "1 day has" : `${week.empty} days have`;
  return (
    <>
      {week.status === "building" && (
        <Alert tone="info" className="mb-4">
          Preparing next week's pins…
        </Alert>
      )}
      {week.timed_out && week.empty > 0 && (
        <Alert tone="warn" className="mb-4">
          {days} no pin. Fill them or leave them empty.
        </Alert>
      )}
      {week.needs_you && (
        <Alert tone="danger" className="mb-4">
          <div className="pp-needs-you">
            <p>
              <strong>Pinterest posting needs you</strong>
              <br />
              {week.needs_you}
            </p>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void actions.retryWeek()}
            >
              Try again
            </button>
          </div>
        </Alert>
      )}
      {failure && (
        <Alert tone="danger" className="mb-4">
          {failure}
        </Alert>
      )}
    </>
  );
}

/** The slot first shown: the first pin to review, else the first slot. */
function firstSlot(week: PinWeek): number {
  return (week.slots.find((s) => s.pin?.status === "pending") ?? week.slots[0])?.slot ?? 1;
}

export function DesktopWeek({ week, actions }: { week: PinWeek; actions: WeekActions }) {
  // The selection follows its pin when the pin moves, and stays on its slot once it's gone.
  const [sel, setSel] = useState(() => ({ slot: firstSlot(week), pin: null as string | null }));
  const [filling, setFilling] = useState<number | null>(null);
  const drag = useDrag(actions.move);
  const context = useMemo(() => ({ week, actions }), [week, actions]);
  const selected =
    week.slots.find((s) => sel.pin !== null && s.pin?.id === sel.pin) ??
    week.slots.find((s) => s.slot === sel.slot) ??
    week.slots[0];
  const select = (slot: WeekSlot) => setSel({ slot: slot.slot, pin: slot.pin?.id ?? null });
  if (!selected) return null;
  let panel;
  if (selected.pin) panel = <PinPanel key={selected.pin.id} pin={selected.pin} />;
  else if (filling === selected.slot)
    panel = <FillPanel slot={selected} onDone={() => setFilling(null)} />;
  else panel = <EmptyPanel slot={selected} onFill={() => setFilling(selected.slot)} />;
  return (
    <WeekContext.Provider value={context}>
      <WeekAlerts week={week} actions={actions} />
      <div className="pp-split">
        <ul className="pad-list" aria-label="The week's pins">
          {week.slots.map((slot) => (
            <Slot
              key={slot.slot}
              slot={slot}
              drag={drag}
              selected={slot.slot === selected.slot}
              onSelect={() => select(slot)}
              onFill={() => {
                select(slot);
                setFilling(slot.slot);
              }}
            />
          ))}
        </ul>
        {panel}
      </div>
    </WeekContext.Provider>
  );
}

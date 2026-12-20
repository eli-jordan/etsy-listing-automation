// PROTOTYPE (throwaway): direction A on a desktop. The seven days as rows with Skip and
// Approve, the selected day open in the side panel; once every day is decided the same page
// becomes "This week's pins" with each pin's status.
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { type MouseEvent, useState } from "react";
import { useParams } from "react-router-dom";
import { Alert } from "../../components/ui/Alert";
import { PageHead } from "../../components/ui/PageHead";
import { Tabs } from "../../components/ui/Tabs";
import { describeDays, FAILED_REASON, REPLACEMENTS, WEEK } from "./data";
import { PinDetails } from "./PinDetails";
import { RemakeBar } from "./Remake";
import {
  MixLine,
  PatternLabel,
  PinImage,
  PinterestTabs,
  ReasonTag,
  StatusTag,
  TypeTag,
} from "./pieces";
import { counts, longDay, proto, type ProtoPin, useProto } from "./store";

function RowActions({ pin, onFill }: { pin: ProtoPin; onFill: () => void }) {
  const stop = (fn: () => void) => (event: MouseEvent) => {
    event.stopPropagation();
    fn();
  };
  switch (pin.status) {
    case "pending":
      return (
        <>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={stop(() => proto.skip(pin.id))}
          >
            Skip
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={stop(() => proto.approve(pin.id))}
          >
            Approve
          </button>
        </>
      );
    case "approved":
      return (
        <>
          <StatusTag status="approved" />
          <button type="button" className="btn-quiet" onClick={stop(() => proto.undo(pin.id))}>
            Undo
          </button>
        </>
      );
    case "skipped":
      return (
        <button type="button" className="btn btn-secondary btn-sm" onClick={stop(onFill)}>
          Pull in a listing
        </button>
      );
    case "failed":
      return (
        <>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={stop(() => proto.retry(pin.id))}
          >
            <ArrowCounterClockwiseIcon weight="bold" aria-hidden="true" />
            Retry
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={stop(() => proto.skip(pin.id))}
          >
            Skip
          </button>
        </>
      );
    case "posted":
      return <span className="pp-note">{pin.stats?.clicks ?? 0} clicks so far</span>;
    default:
      return <span className="pp-note">Posts 8 pm ET</span>;
  }
}

function rowNote(pin: ProtoPin): string {
  if (pin.status === "failed") return FAILED_REASON;
  if (pin.status === "posted")
    return `Posted ${pin.day} 8:02 pm · ${pin.stats?.clicks ?? 0} clicks so far`;
  return `${pin.listing} · ${pin.board}`;
}

function RowBody({ pin, week }: { pin: ProtoPin; week: boolean }) {
  if (pin.status === "skipped") {
    return (
      <>
        <span className="pad-gap" aria-hidden="true" />
        <span className="pad-main">
          <span className="pad-title">No pin on {longDay(pin.day)}</span>
          <span className="pp-note">You skipped {pin.listing}.</span>
        </span>
        <span className="pad-tags" />
      </>
    );
  }
  return (
    <>
      <PinImage pin={pin} badge={false} />
      <span className="pad-main">
        <span className="pad-title">{pin.titles[pin.pick]}</span>
        <span className="pp-note">{rowNote(pin)}</span>
      </span>
      <span className="pad-tags">
        <TypeTag type={pin.type} />
        {week ? <StatusTag status={pin.status} /> : <ReasonTag pin={pin} />}
      </span>
    </>
  );
}

function Row({
  pin,
  selected,
  week,
  onSelect,
  onFill,
}: {
  pin: ProtoPin;
  selected: boolean;
  week: boolean;
  onSelect: () => void;
  onFill: () => void;
}) {
  const cls = ["pad-row", selected && "is-sel", `is-${pin.status}`].filter(Boolean).join(" ");
  return (
    <li
      className={cls}
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect();
        }
      }}
      tabIndex={0}
      aria-label={`${longDay(pin.day)} ${pin.date}: ${pin.listing}`}
      aria-current={selected || undefined}
    >
      <span className="pad-date">
        <b>{pin.day}</b> {pin.date}
      </span>
      <RowBody pin={pin} week={week} />
      <span className="pad-act">
        <RowActions pin={pin} onFill={onFill} />
      </span>
    </li>
  );
}

function FillPanel({ slot, pin, onDone }: { slot: number; pin: ProtoPin; onDone: () => void }) {
  return (
    <aside className="pp-panel" aria-label={`Fill ${longDay(pin.day)}`}>
      <h2 className="pp-panel__title">
        Fill {longDay(pin.day)}, {pin.date}
      </h2>
      <p className="pp-note">
        You skipped {pin.listing}. The agent makes an app-made pin for the listing you pick, ready
        to approve.
      </p>
      <div className="grid gap-2">
        {REPLACEMENTS.map((r) => (
          <div key={r.listing} className="pa-pick" aria-disabled={r.blocked || undefined}>
            <img src={r.image} alt="" />
            <span>
              <b className="block text-md">{r.listing}</b>
              <span className="pp-note">{r.why}</span>
            </span>
            {!r.blocked && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  proto.pullIn(slot, r.listing);
                  onDone();
                }}
              >
                Pin this
              </button>
            )}
          </div>
        ))}
      </div>
      <p className="pp-note">
        Valentine's Day starts Jan 1, but none of its 9 listings are on Etsy yet.
      </p>
      <button
        type="button"
        className="btn-quiet justify-self-start"
        onClick={() => proto.undo(pin.id)}
      >
        Put {pin.listing} back instead
      </button>
    </aside>
  );
}

/** What the Pin tab offers under the picture: the decision, or what became of the pin. */
function PinPaneActions({ pin }: { pin: ProtoPin }) {
  switch (pin.status) {
    case "pending":
      return (
        <div className="pp-panel__decide">
          <button type="button" className="btn btn-secondary" onClick={() => proto.skip(pin.id)}>
            Skip
          </button>
          <button type="button" className="btn btn-primary" onClick={() => proto.approve(pin.id)}>
            <CheckIcon weight="bold" aria-hidden="true" />
            Approve
          </button>
        </div>
      );
    case "approved":
      return (
        <p className="pp-note">
          Approved. It posts {longDay(pin.day)} at {pin.time}.{" "}
          <button type="button" className="btn-quiet" onClick={() => proto.undo(pin.id)}>
            Undo
          </button>
        </p>
      );
    case "failed":
      return (
        <div className="pp-panel__decide">
          <button type="button" className="btn btn-secondary" onClick={() => proto.skip(pin.id)}>
            Skip
          </button>
          <button type="button" className="btn btn-primary" onClick={() => proto.retry(pin.id)}>
            <ArrowCounterClockwiseIcon weight="bold" aria-hidden="true" />
            Retry tonight
          </button>
        </div>
      );
    case "posted":
      return (
        <p className="pp-note">
          Posted {longDay(pin.day)} · {pin.stats?.impressions ?? 0} impressions ·{" "}
          {pin.stats?.clicks ?? 0} clicks. Its numbers and link are under Details.
        </p>
      );
    default:
      return (
        <p className="pp-note">
          Posts {longDay(pin.day)}, {pin.date} at {pin.time}. Change it under Details.
        </p>
      );
  }
}

type PanelTab = "pin" | "details";

/** The selected pin in two tabs: Pin, the picture (or playing video) sized to the window with
 * Approve and Skip, and Details, the rest. The panel never scrolls by itself: the Pin tab fits
 * the window and the Details tab lets the page scroll. */
function PinPanel({ pin }: { pin: ProtoPin }) {
  const [tab, setTab] = useState<PanelTab>("pin");
  return (
    <aside
      className={tab === "pin" ? "pp-panel pp-panel--fit" : "pp-panel pp-panel--grow"}
      aria-label={`${longDay(pin.day)} pin`}
    >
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
      {tab === "pin" ? (
        <div className="pp-pane">
          <PinImage pin={pin} play className="pp-pane__pic" />
          <div className="pp-pane__line">
            <span>
              <b>
                {longDay(pin.day)}, {pin.date}
              </b>{" "}
              · {pin.titles[pin.pick]}
            </span>
            {pin.status !== "pending" && <StatusTag status={pin.status} />}
          </div>
          <PatternLabel pin={pin} />
          <PinPaneActions pin={pin} />
        </div>
      ) : (
        <PinDetails pin={pin} picture={false} />
      )}
    </aside>
  );
}

function weekMeta(week: boolean, c: ReturnType<typeof counts>, days: string): string {
  if (!week) return `${WEEK} · ${days}, 8 pm ET · ${c.approved} of ${c.total} approved`;
  const empty = c.skipped > 0 ? ` · ${c.skipped} empty` : "";
  return `${WEEK} · ${c.posted} posted · ${c.failed} failed · ${c.scheduled} scheduled${empty}`;
}

function SidePanel({
  pin,
  slot,
  filling,
  onFill,
  onFilled,
}: {
  pin: ProtoPin;
  slot: number;
  filling: boolean;
  onFill: () => void;
  onFilled: () => void;
}) {
  if (pin.status !== "skipped") return <PinPanel key={pin.id} pin={pin} />;
  if (filling) return <FillPanel slot={slot} pin={pin} onDone={onFilled} />;
  return (
    <aside className="pp-panel">
      <h2 className="pp-panel__title">No pin on {longDay(pin.day)}</h2>
      <p className="pp-note">You skipped {pin.listing}.</p>
      <div className="flex gap-2">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={() => proto.undo(pin.id)}
        >
          Undo skip
        </button>
        <button type="button" className="btn btn-primary btn-sm" onClick={onFill}>
          Pull in a listing
        </button>
      </div>
    </aside>
  );
}

function WeekAlerts({
  week,
  thursday,
  c,
  days,
}: {
  week: boolean;
  thursday: boolean;
  c: ReturnType<typeof counts>;
  days: string;
}) {
  if (!week) return null;
  return (
    <>
      {!thursday && (
        <Alert tone="ok" className="mb-4">
          <span>
            <strong>The week is scheduled.</strong> {c.scheduled} pins post at 8 pm ET ({days}).
            Next week's pins arrive Saturday at 9 am.
          </span>
        </Alert>
      )}
      {c.failed > 0 && (
        <Alert tone="danger" className="mb-4">
          <span>
            <strong>
              {c.failed === 1 ? "1 pin didn't post." : `${c.failed} pins didn't post.`}
            </strong>{" "}
            {FAILED_REASON} Retry it tonight, or skip it.
          </span>
        </Alert>
      )}
    </>
  );
}

export function DesktopWeek() {
  const state = useProto();
  const { pins, phase } = state;
  const { id } = useParams();
  const [selId, setSelId] = useState(id ?? pins[0]?.id ?? "");
  const [fillId, setFillId] = useState<string | null>(null);
  const sel = pins.find((p) => p.id === selId) ?? pins[0];
  if (!sel) return null;
  const slot = pins.indexOf(sel);
  const c = counts(pins);
  const week = phase === "week";
  const approveLabel =
    c.pending === c.total ? `Approve all ${c.total}` : `Approve the other ${c.pending}`;
  const days = describeDays(state.settings.days);

  return (
    <div className="pp-page">
      <div className="pp-sticky-head">
        <PageHead
          title="Pinterest"
          meta={weekMeta(week, c, days)}
          actions={
            <>
              {!week && c.pending > 0 && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => proto.approveRest()}
                >
                  <CheckIcon weight="bold" aria-hidden="true" />
                  {approveLabel}
                </button>
              )}
            </>
          }
        />
        <PinterestTabs value="week" />
      </div>
      <WeekAlerts week={week} thursday={state.thursday} c={c} days={days} />
      <div className="pp-split">
        <div>
          <RemakeBar />
          <MixLine pins={pins} />
          <ul className="pad-list">
            {pins.map((p) => (
              <Row
                key={p.id}
                pin={p}
                week={week}
                selected={p.id === sel.id}
                onSelect={() => setSelId(p.id)}
                onFill={() => {
                  setSelId(p.id);
                  setFillId(p.id);
                }}
              />
            ))}
          </ul>
          <p className="pp-note mt-4">
            {week
              ? "Next week's pins arrive Saturday at 9 am, with a push."
              : "Nothing posts until you approve it. Days you skip stay empty unless you pull in a listing."}
          </p>
        </div>
        <SidePanel
          pin={sel}
          slot={slot}
          filling={fillId === sel.id || week}
          onFill={() => setFillId(sel.id)}
          onFilled={() => {
            setFillId(null);
            setSelId(`live-${slot}`);
          }}
        />
      </div>
    </div>
  );
}

// PROTOTYPE (throwaway): one pin's details, the picture first. The desktop side panel and the
// phone's details sheet both show it. What follows the picture depends on the pin's status:
// to review or scheduled it can still change; posted shows its numbers and a link to Pinterest;
// failed says why, with Retry and Skip.
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { ArrowSquareOutIcon } from "@phosphor-icons/react/dist/csr/ArrowSquareOut";
import { useState } from "react";
import { FAILED_REASON, REASON_LABEL } from "./data";
import {
  DayChips,
  EditText,
  PatternLabel,
  PinFacts,
  PinImage,
  PinTools,
  PromptUsed,
  ReasonTag,
  StatusTag,
  Variants,
} from "./pieces";
import { longDay, proto, type ProtoPin } from "./store";

function Stats({ pin }: { pin: ProtoPin }) {
  const s = pin.stats ?? { impressions: 0, saves: 0, clicks: 0 };
  return (
    <div className="pb-sofar">
      <div>
        <b>{s.impressions.toLocaleString("en-US")}</b>impressions
      </div>
      <div>
        <b>{s.saves}</b>saves
      </div>
      <div>
        <b>{s.clicks}</b>clicks to Etsy
      </div>
    </div>
  );
}

function StatusBlock({ pin }: { pin: ProtoPin }) {
  switch (pin.status) {
    case "posted":
      return (
        <div className="pp-details__status">
          <p className="pp-note">
            Posted {longDay(pin.day)}, {pin.date} at {pin.time.replace(":00", ":02")}. So far:
          </p>
          <Stats pin={pin} />
          {pin.url && (
            <a
              className="btn btn-secondary justify-self-start"
              href={pin.url}
              target="_blank"
              rel="noreferrer"
            >
              View on Pinterest
              <ArrowSquareOutIcon aria-hidden="true" />
            </a>
          )}
        </div>
      );
    case "failed":
      return (
        <div className="pp-fail">
          <span>
            <b>Didn't post on {longDay(pin.day)}.</b> {FAILED_REASON}
          </span>
          <div className="pp-fail__row">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => proto.retry(pin.id)}
            >
              <ArrowCounterClockwiseIcon weight="bold" aria-hidden="true" />
              Retry tonight
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => proto.skip(pin.id)}
            >
              Skip
            </button>
          </div>
        </div>
      );
    case "scheduled":
      return (
        <p className="pp-note">
          Posts {longDay(pin.day)}, {pin.date} at {pin.time}. You can still change it until then.
        </p>
      );
    case "approved":
      return (
        <p className="pp-note">
          Approved. It posts {longDay(pin.day)}, {pin.date} at {pin.time}.{" "}
          <button type="button" className="btn-quiet" onClick={() => proto.undo(pin.id, true)}>
            Undo
          </button>
        </p>
      );
    default:
      return null;
  }
}

/** The title and description going out, read-only (a posted or failed pin). */
function UsedText({ pin }: { pin: ProtoPin }) {
  return (
    <div className="pp-used">
      <p className="pp-label">Title and description</p>
      <p className="pp-used__title">{pin.titles[pin.pick]}</p>
      <p className="pp-note">{pin.descriptions[pin.pick]}</p>
    </div>
  );
}

export function PinDetails({
  pin,
  phone = false,
  picture = !phone,
  onChangeImage,
}: {
  pin: ProtoPin;
  /** The phone sheet: Move day behind a button, Change image as a sheet. */
  phone?: boolean;
  /** The picture first: the phone's pin page draws its own. */
  picture?: boolean;
  onChangeImage?: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState(!phone);
  const editable =
    pin.status === "pending" || pin.status === "approved" || pin.status === "scheduled";
  return (
    <div className="pp-details">
      {picture && (
        <div className="pp-details__pic">
          <PinImage key={pin.id} pin={pin} play />
          <PatternLabel pin={pin} />
        </div>
      )}
      <div className="pp-details__head">
        <h2 className="pp-panel__title">
          {longDay(pin.day)}, {pin.date}
        </h2>
        <span className="flex flex-wrap gap-2">
          <ReasonTag pin={pin} />
          {pin.status !== "pending" && <StatusTag status={pin.status} />}
        </span>
      </div>
      <p className="pp-why">
        <b>Why this pin</b> {REASON_LABEL[pin.reason]} · {pin.why}
      </p>
      <StatusBlock pin={pin} />
      {editable && (
        <PinTools
          pin={pin}
          className={phone ? "pb-tools" : "pp-actions"}
          onEdit={() => setEditing(true)}
          {...(phone ? { onMove: () => setMoving((v) => !v) } : {})}
          {...(onChangeImage ? { onChangeImage } : {})}
        />
      )}
      {editable && editing && (
        <EditText key={`${pin.id}-${pin.pick}`} pin={pin} onDone={() => setEditing(false)} />
      )}
      {editable && !editing && <Variants pin={pin} />}
      {!editable && <UsedText pin={pin} />}
      <PinFacts pin={pin} />
      <PromptUsed pin={pin} />
      {editable && moving && <DayChips pin={pin} />}
      {pin.status === "scheduled" && (
        <button
          type="button"
          className="btn-quiet justify-self-start"
          onClick={() => proto.skip(pin.id)}
        >
          Take it out of the week
        </button>
      )}
    </div>
  );
}

// One day of direction A: the date, then the pin card (or an empty slot).
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PinImage, ReasonTag, StatusTag, TypeTag } from "../../components/_pinterest";
import { FAILED_REASON, type Pin } from "../../components/_pinterestData";
import "./_a.css";

export function DayRow({ pin, after = false }: { pin: Pin; after?: boolean }) {
  const [dow, num] = [pin.day, pin.date.split(" ")[1]];
  const date = (
    <div className="pa-date" aria-label={`${pin.day} ${pin.date}`}>
      <span className="pa-date__dow">{dow}</span>
      <span className="pa-date__num">{num}</span>
    </div>
  );
  if (pin.status === "skipped")
    return (
      <li className="pa-day">
        {date}
        <div className="pa-empty">
          <span>
            <b>No pin on {pin.day}.</b> You skipped {pin.listing}.
          </span>
          <button type="button" className="btn btn-secondary btn-sm" data-goto="pinterest-a-week/fill">
            Pull in a listing
          </button>
        </div>
      </li>
    );
  const cls = ["pa-card", pin.status === "approved" && "is-approved", pin.status === "failed" && "is-failed"].filter(Boolean).join(" ");
  return (
    <li className="pa-day">
      {date}
      <div className={cls} data-goto="pinterest-a-week/edit" role="button" tabIndex={0} aria-label={`Open ${pin.day} pin`}>
        <PinImage pin={pin} />
        <div className="pa-card__body">
          <div className="pa-card__tags">
            <TypeTag type={pin.type} />
            {after ? <StatusTag status={pin.status} /> : <ReasonTag pin={pin} />}
          </div>
          <p className="pa-card__title">{pin.titles[pin.pick]}</p>
          <p className="pa-card__meta">
            {pin.listing} · {pin.board}
          </p>
          {pin.status === "pending" && (
            <div className="pa-card__buttons">
              <button type="button" className="btn btn-secondary btn-sm">
                Skip
              </button>
              <button type="button" className="btn btn-primary btn-sm">
                <CheckIcon weight="bold" aria-hidden="true" />
                Approve
              </button>
            </div>
          )}
          {pin.status === "approved" && (
            <div className="pa-done">
              <span>
                <CheckIcon weight="bold" aria-hidden="true" /> Approved
              </span>
              <button type="button" className="btn-quiet">
                Undo
              </button>
            </div>
          )}
          {pin.status === "failed" && (
            <div className="pp-fail">
              {FAILED_REASON}
              <div className="pp-fail__row">
                <button type="button" className="btn btn-primary btn-sm">
                  <ArrowCounterClockwiseIcon weight="bold" aria-hidden="true" />
                  Retry tonight
                </button>
                <button type="button" className="btn btn-secondary btn-sm">
                  Skip
                </button>
              </div>
            </div>
          )}
          {after && pin.status === "posted" && <p className="pa-card__meta">Posted {pin.day} 8:02 pm · 3 clicks so far</p>}
          {after && pin.status === "scheduled" && <p className="pa-card__meta">Posts {pin.day} {pin.date}, 8 pm ET</p>}
        </div>
      </div>
    </li>
  );
}

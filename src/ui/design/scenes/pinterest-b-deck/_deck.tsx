// Direction B's deck: the current pin as a card, the next one peeking behind it.
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { PencilSimpleIcon } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import type { ReactNode } from "react";
import { PhonePage, PinImage, ReasonTag, TypeTag, WeekDots } from "../../components/_pinterest";
import { pendingWeek } from "../../components/_pinterestData";
import "./_b.css";

export const WEEK_B = pendingWeek().map((p) => (p.id === "mon" ? { ...p, status: "approved" as const } : p));
export const CURRENT = WEEK_B[1]!;

export function Deck({ overlay }: { overlay?: ReactNode }) {
  const pin = CURRENT;
  return (
    <PhonePage back="Dashboard">
      <div className="pb-top">
        <span>2 of 7</span>
        <span className="pp-note">
          {pin.day} {pin.date}, 8 pm
        </span>
      </div>
      <WeekDots pins={WEEK_B} current={pin.id} />
      <span className="pb-hint pb-hint--l">SWIPE TO SKIP</span>
      <span className="pb-hint pb-hint--r">SWIPE TO APPROVE</span>
      <div className="pb-stack">
        <div className="pb-behind" aria-hidden="true" />
        <article className="pb-card" data-goto="pinterest-b-deck/edit" role="button" tabIndex={0} aria-label={`${pin.day} pin, tap to edit`}>
          <PinImage pin={pin} />
          <div className="pb-card__body">
            <div className="pb-card__tags">
              <TypeTag type={pin.type} />
              <ReasonTag pin={pin} />
            </div>
            <p className="pb-card__title">{pin.titles[pin.pick]}</p>
            <p className="pb-card__meta">
              {pin.listing} · {pin.board}
            </p>
          </div>
        </article>
      </div>
      <div className="pb-round-row">
        <button type="button" className="pb-round pb-round--skip">
          <span className="pb-round__face">
            <XIcon weight="bold" aria-hidden="true" />
          </span>
          Skip
        </button>
        <button type="button" className="pb-round pb-round--edit" data-goto="pinterest-b-deck/edit">
          <span className="pb-round__face">
            <PencilSimpleIcon aria-hidden="true" />
          </span>
          Edit
        </button>
        <button type="button" className="pb-round pb-round--ok" data-goto="pinterest-b-deck/done">
          <span className="pb-round__face">
            <CheckIcon weight="bold" aria-hidden="true" />
          </span>
          Approve
        </button>
      </div>
      <button type="button" className="btn btn-ghost btn-sm pb-all" data-goto="pinterest-b-deck/done">
        Approve all 6 left without looking
      </button>
      {overlay}
    </PhonePage>
  );
}

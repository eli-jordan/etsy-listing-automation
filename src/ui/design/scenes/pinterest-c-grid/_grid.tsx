// Direction C: the week laid out as Pinterest will show it, every pin ticked unless left out.
import { CheckIcon } from "@phosphor-icons/react/dist/csr/Check";
import { ClockIcon } from "@phosphor-icons/react/dist/csr/Clock";
import { PlayIcon } from "@phosphor-icons/react/dist/csr/Play";
import { WarningCircleIcon } from "@phosphor-icons/react/dist/csr/WarningCircle";
import type { ReactNode } from "react";
import { GlassBar, PhonePage, PinImage, StripToggle } from "../../components/_pinterest";
import { approvedWeek, logo, type Pin, pendingWeek, WEEK } from "../../components/_pinterestData";
import "./_c.css";

/** Saturday is left out, to show an unticked pin. */
export const WEEK_C = pendingWeek().map((p) => (p.id === "sat" ? { ...p, status: "skipped" as const } : p));

function Tile({ pin, strip, after }: { pin: Pin; strip: boolean; after: boolean }) {
  const out = pin.status === "skipped";
  if (after && out)
    return (
      <div className="pc-tile">
        <div className="pc-gap">
          <span>
            <b>{pin.day} {pin.date}</b>
            <br />
            Left out, nothing posts
          </span>
          <button type="button" className="btn btn-secondary btn-sm">
            Pull in a listing
          </button>
        </div>
      </div>
    );
  const over: Record<string, ReactNode> = {
    posted: (
      <span className="pc-over pc-over--posted">
        <CheckIcon weight="bold" aria-hidden="true" />
        Posted {pin.day}
      </span>
    ),
    failed: (
      <span className="pc-over pc-over--failed">
        <WarningCircleIcon weight="bold" aria-hidden="true" />
        Failed · tap to retry
      </span>
    ),
    scheduled: (
      <span className="pc-over">
        <ClockIcon weight="bold" aria-hidden="true" />
        {pin.day} 8 pm
      </span>
    ),
  };
  return (
    <div className={out ? "pc-tile is-out" : "pc-tile"} data-goto="pinterest-c-grid/sheet" role="button" tabIndex={0} aria-label={`Open ${pin.day} pin`}>
      <div className={after && pin.status === "failed" ? "pc-imgwrap pc-failwrap" : "pc-imgwrap"}>
        <PinImage pin={pin} strip={strip} badge={false} />
        {after ? (
          over[pin.status]
        ) : (
          <>
            <span className="pc-over">
              {pin.type === "video" && <PlayIcon weight="fill" aria-label="Video" />}
              {out ? `${pin.day} · left out` : `${pin.day} ${pin.date} · 8 pm`}
            </span>
            <button type="button" className="pc-tick" role="checkbox" aria-checked={!out} aria-label={`Post ${pin.day}'s pin`}>
              {!out && <CheckIcon weight="bold" aria-hidden="true" />}
            </button>
          </>
        )}
      </div>
      <p className="pc-tile__title">{pin.titles[pin.pick]}</p>
      <p className="pc-tile__sub">{pin.board}</p>
    </div>
  );
}

export function BoardPreview({ strip = false, after = false, overlay }: { strip?: boolean; after?: boolean; overlay?: ReactNode }) {
  const pins = after ? approvedWeek() : WEEK_C;
  const ticked = pins.filter((p) => p.status !== "skipped").length;
  return (
    <PhonePage
      back="Dashboard"
      more
      bar={
        after || overlay ? undefined : (
          <GlassBar>
            <span className="pp-bar__text">
              <strong>{ticked} of 7 ticked</strong>
              Saturday left out
            </span>
            <button type="button" className="btn btn-primary" data-goto="pinterest-c-grid/after">
              Approve {ticked} pins
            </button>
          </GlassBar>
        )
      }
    >
      <header className="pp-head">
        <h1 className="pp-head__title">{after ? "This week on Pinterest" : "Next week on Pinterest"}</h1>
        <p className="pp-head__meta">
          {WEEK} · {after ? "2 posted · 1 failed · 3 to come" : "untick any pin you don't want"}
        </p>
      </header>
      <div className="pc-profile">
        <img src={logo} alt="" />
        <span>
          <b>Naturally Inked Studio</b>
          <span className="pp-note">How your profile will look by Sunday</span>
        </span>
      </div>
      <div className="pc-boards chips" role="tablist" aria-label="Boards">
        <button type="button" className="chip chip--on" role="tab" aria-selected="true">All 7</button>
        <button type="button" className="chip" role="tab" aria-selected="false">New Years Eve Shirts · 6</button>
        <button type="button" className="chip" role="tab" aria-selected="false">Funny DevOps Shirts · 1</button>
      </div>
      {!after && <StripToggle on={strip} goto={strip ? "pinterest-c-grid/review" : "pinterest-c-grid/review-strip"} />}
      <div className="pc-grid">
        {[0, 1].map((col) => (
          <div key={col} className="pc-col">
            {pins
              .filter((_, i) => i % 2 === col)
              .map((p) => (
                <Tile key={p.id} pin={p} strip={strip} after={after} />
              ))}
          </div>
        ))}
      </div>
      {after && (
        <p className="pp-note">
          Next week's preview arrives Saturday at 9 am.{" "}
          <button type="button" className="btn-link" data-goto="pinterest-shared/results">
            See results
          </button>{" "}
          ·{" "}
          <button type="button" className="btn-link" data-goto="pinterest-shared/settings">
            Settings
          </button>
        </p>
      )}
      {overlay}
    </PhonePage>
  );
}

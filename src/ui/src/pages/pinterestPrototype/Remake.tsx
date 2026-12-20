// PROTOTYPE (throwaway): steering the weekly batch outside the year's occasions. The Remake sheet
// on Next week (an optional note and "Make sure these are in it"), and Settings' "Adjusted from
// clicks" (what to pin, pin types) and "Leave out".
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Dialog } from "../../components/ui/Dialog";
import { Switch } from "../../components/ui/Switch";
import {
  DECISION_BARS,
  describeMix,
  mixFor,
  type PinType,
  type Reason,
  REASON_LABEL,
  SAMPLE_GOAL,
  SECTIONS,
  TYPE_LABEL,
} from "./data";
import { isActive, windowOf } from "./occasions";
import { Stepper, TypeTag } from "./pieces";
import { toShares } from "./shares";
import { SplitBar } from "./SplitBar";
import { AUTO_BALANCE, LISTINGS, proto, useProto } from "./store";

/** A search box over the shop's listings (and sections), adding picks as chips. */
export function Picker({
  title,
  hint,
  picked,
  sections = false,
  onChange,
}: {
  title: string;
  hint: string;
  picked: string[];
  sections?: boolean;
  onChange: (next: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const options = [
    ...LISTINGS.map((l) => ({ name: l.listing, sub: l.section, image: l.image as string | null })),
    ...(sections
      ? SECTIONS.map((s) => ({
          name: s.section,
          sub: `Section · ${s.listings} listings`,
          image: null,
        }))
      : []),
  ];
  const q = query.trim().toLowerCase();
  const found = q
    ? options.filter(
        (o) => !picked.includes(o.name) && `${o.name} ${o.sub}`.toLowerCase().includes(q),
      )
    : [];
  return (
    <div className="pn-pick">
      <p className="pp-label mb-0">{title}</p>
      <p className="pp-note">{hint}</p>
      {picked.length > 0 && (
        <div className="pn-chips">
          {picked.map((name) => (
            <span key={name} className="pn-chip">
              {name}
              <button
                type="button"
                aria-label={`Remove ${name}`}
                onClick={() => onChange(picked.filter((n) => n !== name))}
              >
                <XIcon aria-hidden="true" />
              </button>
            </span>
          ))}
        </div>
      )}
      <input
        className="input"
        type="search"
        placeholder={sections ? "Search listings or sections" : "Search listings"}
        aria-label={title}
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {found.length > 0 && (
        <ul className="pn-found">
          {found.slice(0, 6).map((o) => (
            <li key={o.name}>
              <button
                type="button"
                onClick={() => {
                  onChange([...picked, o.name]);
                  setQuery("");
                }}
              >
                {o.image ? <img src={o.image} alt="" /> : <span className="pn-found__sec" />}
                <span>
                  <b>{o.name}</b>
                  <span className="pp-note">{o.sub}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The Remake sheet: an optional note and listings to make sure of, then Remake. */
function RemakeSheet({ onClose }: { onClose: () => void }) {
  const { plan, occasions } = useProto();
  const active = occasions.filter((o) => isActive(windowOf(o))).map((o) => o.name);
  return (
    <Dialog title="Remake next week" onClose={onClose} closeButton className="pn-sheet">
      <div className="pn-sheet__body">
        <label className="ps-field">
          Note for the agent (optional)
          <textarea
            className="input pn-note"
            rows={3}
            placeholder="e.g. lean into Valentine's, no programmer humour"
            value={plan.note}
            onChange={(e) => proto.plan({ note: e.target.value })}
          />
        </label>
        <Picker
          title="Make sure these are in it (optional)"
          hint="Pinned into the batch, whatever else the agent picks."
          picked={plan.include}
          onChange={(include) => proto.plan({ include })}
        />
        <p className="pp-note">
          Active now: {active.length ? active.join(", ") : "no occasions"} (
          <Link to="/pinterest/year">This Year</Link>). What to pin and Leave out are in{" "}
          <Link to="/pinterest/settings">Settings</Link>.
        </p>
      </div>
      <div className="pn-sheet__foot">
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            proto.remake();
            onClose();
          }}
        >
          <ArrowsClockwiseIcon aria-hidden="true" />
          Remake batch
        </button>
      </div>
    </Dialog>
  );
}

/** Next week's "Remake batch…": opens the sheet, then a second of progress and what changed. */
export function RemakeBar() {
  const { remaking, remade, phase } = useProto();
  const [open, setOpen] = useState(false);
  if (phase !== "review") return null;
  return (
    <div className="pn-remake">
      <button
        type="button"
        className="btn btn-secondary"
        disabled={remaking}
        onClick={() => setOpen(true)}
      >
        <ArrowsClockwiseIcon aria-hidden="true" className={remaking ? "pn-spin" : undefined} />
        {remaking ? "Remaking next week…" : "Remake batch…"}
      </button>
      {remaking && (
        <span className="pn-progress" aria-hidden="true">
          <span />
        </span>
      )}
      {!remaking && remade && (
        <span className="pp-note" role="status">
          {remade}
        </span>
      )}
      {open && <RemakeSheet onClose={() => setOpen(false)} />}
    </div>
  );
}

/* ——— Settings: Adjusted from clicks, Leave out ——— */

const REASONS: Reason[] = ["seasonal", "new", "best"];
const reasonLabel = (r: Reason) => (r === "best" ? "Best sellers" : REASON_LABEL[r]);

const REASON_COLORS = [
  "var(--color-accent-600)",
  "var(--color-accent-2-600)",
  "var(--color-neutral-600)",
];

/** A visible "Auto-adjust from clicks" switch, so it reads as turning auto-adjust on or off. */
function AutoSwitch({
  on,
  onChange,
  what,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  what: string;
}) {
  return (
    <Switch checked={on} onChange={onChange} className="pn-auto">
      <span className="text-sm font-semibold">
        Auto-adjust from clicks
        <span className="sr-only"> ({what})</span>
      </span>
    </Switch>
  );
}

function WhatToPin() {
  const { plan } = useProto();
  const source = plan.balanceAuto ? AUTO_BALANCE : plan.balance;
  const shares = toShares(REASONS.map((r) => source[r]));
  return (
    <div className="pp-card pn-balance">
      <div className="ps-sec__head">
        <span className="ps-row__label">What to pin</span>
        <AutoSwitch
          on={plan.balanceAuto}
          onChange={(v) => proto.plan({ balanceAuto: v })}
          what="what to pin"
        />
      </div>
      <SplitBar
        labels={REASONS.map(reasonLabel)}
        colors={REASON_COLORS}
        shares={shares}
        locked={plan.balanceAuto}
        onChange={(next) =>
          proto.plan({
            balance: { seasonal: next[0] ?? 0, new: next[1] ?? 0, best: next[2] ?? 0 },
          })
        }
      />
      {plan.balanceAuto ? (
        <p className="pp-note">
          Seasonal pins got 2.6 clicks each over the last 8 weeks against 1.4 for new listings, so
          seasonal is now {shares[0]}%. Re-checked weekly once each kind has 20+ clicks. Turn
          auto-adjust off to set it yourself.
        </p>
      ) : (
        <p className="pp-note">
          Drag the dividers to share out 100%; arrow keys move a focused divider.
        </p>
      )}
    </div>
  );
}

const TYPES: PinType[] = ["app", "scene", "video"];

/** Clicks per pin by type over the mix decision's 8 weeks. */
function perPin() {
  return TYPES.map((t) => {
    const clicks = DECISION_BARS.reduce((n, b) => n + b.clicks[t], 0);
    const pins = DECISION_BARS.reduce((n, b) => n + b.pins[t], 0);
    return { t, clicks, each: pins ? clicks / pins : 0 };
  });
}

function PinTypes() {
  const { settings: s } = useProto();
  const auto = mixFor(s.perWeek);
  const hand = {
    scene: Math.min(s.mixHand.scene, s.perWeek),
    video: Math.min(s.mixHand.video, Math.max(0, s.perWeek - s.mixHand.scene)),
  };
  const mix = s.shift ? auto : { ...hand, app: s.perWeek - hand.scene - hand.video };
  const stats = perPin();
  const short = stats.filter((x) => x.clicks < SAMPLE_GOAL);
  const line = stats.map((x) => `${TYPE_LABEL[x.t].toLowerCase()} ${x.each.toFixed(1)}`).join(", ");
  return (
    <div className="pp-card pn-balance">
      <div className="ps-sec__head">
        <span className="ps-row__label">Pin types</span>
        <AutoSwitch on={s.shift} onChange={(v) => proto.settings({ shift: v })} what="pin types" />
      </div>
      <div className="ps-row--mix pn-mix">
        {TYPES.map((t) => (
          <span key={t} className="ps-mix">
            <b>{mix[t]}</b>
            <TypeTag type={t} />
          </span>
        ))}
      </div>
      {s.shift ? (
        <p className="pp-note">
          Clicks per pin over the last 8 weeks: {line}.{" "}
          {short.length
            ? `${short.map((x) => TYPE_LABEL[x.t] + "s have " + x.clicks + " clicks").join(", ")}, under ${SAMPLE_GOAL}, so the mix holds at the default: ${describeMix(s.perWeek)}`
            : "The mix leans toward the best."}{" "}
          Re-checked weekly once each type has {SAMPLE_GOAL}+ clicks.
        </p>
      ) : (
        <>
          <div className="ps-sec__head">
            <span>AI scenes a week</span>
            <Stepper
              value={hand.scene}
              max={s.perWeek}
              label="AI scenes a week"
              onChange={(v) => proto.settings({ mixHand: { ...s.mixHand, scene: v } })}
            />
          </div>
          <div className="ps-sec__head">
            <span>Videos a week</span>
            <Stepper
              value={hand.video}
              max={Math.max(0, s.perWeek - hand.scene)}
              label="videos a week"
              onChange={(v) => proto.settings({ mixHand: { ...s.mixHand, video: v } })}
            />
          </div>
          <p className="pp-note">The rest are app-made pins.</p>
        </>
      )}
    </div>
  );
}

/** Settings' "Adjusted from clicks" and "Leave out". */
export function SettingsSteering() {
  return (
    <>
      <section className="pp-section">
        <h2 className="pp-section__title">Adjusted from clicks</h2>
        <div className="grid gap-3">
          <WhatToPin />
          <PinTypes />
        </div>
      </section>
    </>
  );
}

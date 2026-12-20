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

function BalanceBar({ balance }: { balance: Record<Reason, number> }) {
  const total = REASONS.reduce((n, r) => n + balance[r], 0) || 1;
  return (
    <div className="pn-balance__bar" aria-hidden="true">
      {REASONS.map((r) => (
        <span key={r} className={`is-${r}`} style={{ flexGrow: balance[r] }}>
          {reasonLabel(r)} {Math.round((balance[r] / total) * 100)}%
        </span>
      ))}
    </div>
  );
}

function WhatToPin() {
  const { plan } = useProto();
  return (
    <div className="pp-card pn-balance">
      <div className="ps-sec__head">
        <span className="ps-row__label">What to pin</span>
        <Switch
          checked={plan.balanceAuto}
          onChange={(v) => proto.plan({ balanceAuto: v })}
          label="Adjust what to pin from clicks"
        />
      </div>
      <BalanceBar balance={plan.balanceAuto ? AUTO_BALANCE : plan.balance} />
      {plan.balanceAuto ? (
        <p className="pp-note">
          Seasonal pins got 2.6 clicks each over the last 8 weeks against 1.4 for new listings, so
          seasonal is now {AUTO_BALANCE.seasonal}%. Re-checked weekly once each kind has 20+ clicks.
        </p>
      ) : (
        REASONS.map((r) => (
          <label key={r} className="pn-balance__row">
            <span>{reasonLabel(r)}</span>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={plan.balance[r]}
              onChange={(e) =>
                proto.plan({ balance: { ...plan.balance, [r]: Number(e.target.value) } })
              }
            />
          </label>
        ))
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
        <Switch
          checked={s.shift}
          onChange={(v) => proto.settings({ shift: v })}
          label="Adjust pin types from clicks"
        />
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
  const { plan } = useProto();
  return (
    <>
      <section className="pp-section">
        <h2 className="pp-section__title">Adjusted from clicks</h2>
        <div className="grid gap-3">
          <WhatToPin />
          <PinTypes />
        </div>
      </section>
      <section className="pp-section">
        <h2 className="pp-section__title">Leave out</h2>
        <div className="pp-card">
          <Picker
            title="Never pin"
            hint="Listings or whole sections the agent never pins while they're here."
            picked={plan.leaveOut}
            sections
            onChange={(leaveOut) => proto.plan({ leaveOut })}
          />
        </div>
      </section>
    </>
  );
}

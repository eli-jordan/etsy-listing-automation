// PROTOTYPE (throwaway): the Plan tab, how the seller steers the weekly batch. The occasions
// ahead on a timeline (each Focus, Normal or Skip, with its lead time), listings to pin into the
// next batch, listings or sections to leave out, the balance of seasonal, new and best sellers,
// and a note the agent reads. "Remake batch" (RemakeBar) rebuilds next week from it.
import { ArrowsClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowsClockwise";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useState } from "react";
import { Link } from "react-router-dom";
import { Segmented } from "../../components/ui/Segmented";
import { OCCASIONS, type Reason, REASON_LABEL, SECTIONS, TIMELINE_DAYS } from "./data";
import { LISTINGS, type OccasionChoice, proto, useProto } from "./store";

const CHOICES: { value: OccasionChoice; label: string }[] = [
  { value: "focus", label: "Focus" },
  { value: "normal", label: "Normal" },
  { value: "skip", label: "Skip" },
];

const pct = (day: number) => `${Math.max(0, Math.min(100, (day / TIMELINE_DAYS) * 100))}%`;

function Occasions() {
  const { plan } = useProto();
  return (
    <section className="pp-section">
      <h2 className="pp-section__title">Upcoming occasions</h2>
      <p className="pp-note mb-2">
        Each bar is when its pins go out: from the lead time before the day to the day itself.
      </p>
      <div className="pp-card pn-occasions">
        <div className="pn-scale" aria-hidden="true">
          <span>Today</span>
          <span>Jan</span>
          <span>Feb</span>
          <span>Mar</span>
          <span>Apr</span>
          <span>May</span>
        </div>
        {OCCASIONS.map((o) => {
          const lead = plan.lead[o.id] ?? o.lead;
          const choice = plan.occasions[o.id] ?? "normal";
          const from = o.day - lead;
          return (
            <div key={o.id} className={`pn-occ is-${choice}`}>
              <div className="pn-occ__head">
                <span>
                  <b>{o.name}</b> <span className="pp-note">{o.date}</span>
                </span>
                <Segmented
                  label={`${o.name}: focus, normal or skip`}
                  soft
                  value={choice}
                  options={CHOICES}
                  onChange={(v) => proto.plan({ occasions: { ...plan.occasions, [o.id]: v } })}
                />
              </div>
              <div className="pn-track" aria-hidden="true">
                <span
                  className="pn-track__bar"
                  style={{ left: pct(from), right: `calc(100% - ${pct(o.day)})` }}
                />
                <span className="pn-track__day" style={{ left: pct(o.day) }} />
              </div>
              <label className="pn-occ__lead pp-note">
                Start pinning
                <select
                  className="input ps-select"
                  value={lead}
                  onChange={(e) =>
                    proto.plan({ lead: { ...plan.lead, [o.id]: Number(e.target.value) } })
                  }
                >
                  {[14, 30, 45, 60, 90].map((d) => (
                    <option key={d} value={d}>
                      {d} days before
                    </option>
                  ))}
                </select>
                {from <= 0
                  ? "· pinning now"
                  : `· from day ${from}, in ${Math.round(from / 7)} weeks`}
              </label>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** A search box over the shop's listings (and sections), adding picks as chips. */
function Picker({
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
    <section className="pp-section">
      <h2 className="pp-section__title">{title}</h2>
      <div className="pp-card pn-pick">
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
    </section>
  );
}

const REASONS: Reason[] = ["seasonal", "new", "best"];

function Balance() {
  const { plan } = useProto();
  const total = REASONS.reduce((n, r) => n + plan.balance[r], 0) || 1;
  return (
    <section className="pp-section">
      <h2 className="pp-section__title">Balance</h2>
      <div className="pp-card pn-balance">
        <div className="pn-balance__bar" aria-hidden="true">
          {REASONS.map((r) => (
            <span key={r} className={`is-${r}`} style={{ flexGrow: plan.balance[r] }}>
              {Math.round((plan.balance[r] / total) * 100)}%
            </span>
          ))}
        </div>
        {REASONS.map((r) => (
          <label key={r} className="pn-balance__row">
            <span>{REASON_LABEL[r] === "Best seller" ? "Best sellers" : REASON_LABEL[r]}</span>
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
        ))}
      </div>
    </section>
  );
}

export function PlanPage() {
  const { plan } = useProto();
  return (
    <div className="pn-page">
      <p className="pp-note mb-4">
        What goes into next week's batch. The agent reads this every Saturday; change it and{" "}
        <Link to="/pinterest">remake next week</Link> to see the difference now.
      </p>
      <div className="pn-cols">
        <div>
          <Occasions />
          <Balance />
        </div>
        <div>
          <Picker
            title="Must include"
            hint="Pinned into the next batch, whatever else the agent picks."
            picked={plan.include}
            onChange={(include) => proto.plan({ include })}
          />
          <Picker
            title="Leave out"
            hint="Never pinned while they're here."
            picked={plan.leaveOut}
            sections
            onChange={(leaveOut) => proto.plan({ leaveOut })}
          />
          <section className="pp-section">
            <h2 className="pp-section__title">Note for this week's batch</h2>
            <textarea
              className="input pn-note"
              rows={3}
              placeholder="e.g. lean into Valentine's, no programmer humour"
              value={plan.note}
              onChange={(e) => proto.plan({ note: e.target.value })}
            />
            <p className="pp-note mt-1">The agent reads it with the rest of the plan.</p>
          </section>
        </div>
      </div>
      <RemakeBar />
    </div>
  );
}

/** Remake next week from the plan: a second of progress, then the changed week. */
export function RemakeBar() {
  const { remaking, remade, phase } = useProto();
  if (phase !== "review") return null;
  return (
    <div className="pn-remake">
      <button
        type="button"
        className="btn btn-secondary"
        disabled={remaking}
        onClick={() => proto.remake()}
      >
        <ArrowsClockwiseIcon aria-hidden="true" className={remaking ? "pn-spin" : undefined} />
        {remaking ? "Remaking next week…" : "Remake batch with these settings"}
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
    </div>
  );
}

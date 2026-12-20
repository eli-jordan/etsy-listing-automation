// PROTOTYPE (throwaway): the This Year tab. The year's occasions in date order on a 12-month
// timeline with today marked; each is active from its lead-time start to its day, and active ones
// lead next week's batch on their own. Tap an occasion to edit it, its count to see the listings
// it matches (and pin one in or keep one out by hand). See occasions.ts.
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import { useState } from "react";
import { Dialog } from "../../components/ui/Dialog";
import { Spinner } from "../../components/ui/Spinner";
import { SECTIONS } from "./data";
import {
  dateLine,
  isActive,
  LONG_MONTHS,
  matchCount,
  matchReason,
  MONTHS,
  NTH,
  type Occasion,
  type Rule,
  SHOP_LISTINGS,
  suggestFor,
  TODAY,
  WEEKDAYS,
  whenText,
  windowOf,
} from "./occasions";
import { proto, useProto } from "./store";

const START = new Date(TODAY.getFullYear(), TODAY.getMonth(), 1);
const END = new Date(START.getFullYear() + 1, START.getMonth(), 1);
const at = (d: Date) =>
  Math.max(
    0,
    Math.min(100, ((d.getTime() - START.getTime()) / (END.getTime() - START.getTime())) * 100),
  );
const listings = (n: number) => `${n} listing${n === 1 ? "" : "s"} match`;
const TICKS = Array.from(
  { length: 12 },
  (_, i) => new Date(START.getFullYear(), START.getMonth() + i, 1),
);

type Patch = (patch: Partial<Occasion>) => void;

/** The listings an occasion matches, from the data's 8, with Always and Never by hand. */
function MatchedDialog({
  occasion,
  onChange,
  onClose,
}: {
  occasion: Occasion;
  onChange: Patch;
  onClose: () => void;
}) {
  const { count, shown } = matchCount(occasion);
  const rest = SHOP_LISTINGS.filter((l) => !shown.includes(l));
  const toggle = (key: "always" | "never", name: string) =>
    onChange({
      [key]: occasion[key].includes(name)
        ? occasion[key].filter((n) => n !== name)
        : [...occasion[key], name],
    });
  return (
    <Dialog
      title={`${occasion.name}: ${listings(count)}`}
      onClose={onClose}
      closeButton
      className="pn-sheet"
    >
      <div className="pn-sheet__body">
        <p className="pp-label mb-0">Matched</p>
        {shown.length === 0 && <p className="pp-note">None of the prototype's 8 listings.</p>}
        <ul className="py-matched">
          {shown.map((l) => (
            <li key={l.listing}>
              <img src={l.image} alt="" />
              <span>
                <b>{l.listing}</b>
                <span className="pp-note">{matchReason(occasion, l)}</span>
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  occasion.always.includes(l.listing)
                    ? toggle("always", l.listing)
                    : toggle("never", l.listing)
                }
              >
                {occasion.always.includes(l.listing) ? "Undo always" : "Never"}
              </button>
            </li>
          ))}
        </ul>
        {count > shown.length && (
          <p className="pp-note">and {count - shown.length} more in the shop.</p>
        )}
        <p className="pp-label mb-0">Not matched</p>
        <ul className="py-matched">
          {rest.map((l) => (
            <li
              key={l.listing}
              className={occasion.never.includes(l.listing) ? "is-never" : undefined}
            >
              <img src={l.image} alt="" />
              <span>
                <b>{l.listing}</b>
                <span className="pp-note">
                  {occasion.never.includes(l.listing) ? "Never, by hand" : l.section}
                </span>
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() =>
                  occasion.never.includes(l.listing)
                    ? toggle("never", l.listing)
                    : toggle("always", l.listing)
                }
              >
                {occasion.never.includes(l.listing) ? "Undo never" : "Always"}
              </button>
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}

const KINDS: { value: Rule["kind"]; label: string; rule: Rule }[] = [
  { value: "fixed", label: "Fixed date", rule: { kind: "fixed", month: 0, day: 1 } },
  { value: "nth", label: "Yearly rule", rule: { kind: "nth", n: 2, weekday: 0, month: 4 } },
  { value: "month", label: "Whole month", rule: { kind: "month", month: 0 } },
  { value: "easter", label: "Easter", rule: { kind: "easter" } },
];

const MonthSelect = ({ value, onChange }: { value: number; onChange: (m: number) => void }) => (
  <select
    className="input"
    aria-label="Month"
    value={value}
    onChange={(e) => onChange(Number(e.target.value))}
  >
    {LONG_MONTHS.map((m, i) => (
      <option key={m} value={i}>
        {m}
      </option>
    ))}
  </select>
);

function RuleFields({ rule, onChange }: { rule: Rule; onChange: (r: Rule) => void }) {
  if (rule.kind === "fixed")
    return (
      <div className="py-rule">
        <MonthSelect value={rule.month} onChange={(month) => onChange({ ...rule, month })} />
        <input
          className="input"
          type="number"
          min={1}
          max={31}
          aria-label="Day"
          value={rule.day}
          onChange={(e) => onChange({ ...rule, day: Number(e.target.value) || 1 })}
        />
      </div>
    );
  if (rule.kind === "month")
    return (
      <div className="py-rule">
        <MonthSelect value={rule.month} onChange={(month) => onChange({ ...rule, month })} />
      </div>
    );
  if (rule.kind === "easter") return null;
  return (
    <div className="py-rule">
      <select
        className="input"
        aria-label="Which"
        value={rule.n}
        onChange={(e) => onChange({ ...rule, n: Number(e.target.value) })}
      >
        {[1, 2, 3, 4, -1].map((n) => (
          <option key={n} value={n}>
            {NTH[n]}
          </option>
        ))}
      </select>
      <select
        className="input"
        aria-label="Weekday"
        value={rule.weekday}
        onChange={(e) => onChange({ ...rule, weekday: Number(e.target.value) })}
      >
        {WEEKDAYS.map((d, i) => (
          <option key={d} value={i}>
            {d}
          </option>
        ))}
      </select>
      <span className="pp-note">in</span>
      <MonthSelect value={rule.month} onChange={(month) => onChange({ ...rule, month })} />
    </div>
  );
}

const LEADS = [7, 14, 21, 30, 45, 60, 90];

/** Add or edit an occasion: name, date, lead time, and how it matches listings. */
let added = 0;
const nextId = () => {
  added += 1;
  return `occ-new-${added}`;
};

function OccasionForm({ start, onClose }: { start: Occasion | null; onClose: () => void }) {
  const [draft, setDraft] = useState<Occasion>(
    () =>
      start ?? {
        id: nextId(),
        name: "",
        rule: { kind: "fixed", month: 0, day: 1 },
        lead: 30,
        sections: [],
        keywords: [],
        always: [],
        never: [],
      },
  );
  const [words, setWords] = useState(draft.keywords.join(", "));
  const [thinking, setThinking] = useState(false);
  const [viewing, setViewing] = useState(false);
  const patch: Patch = (p) => setDraft((d) => ({ ...d, ...p }));
  const { count } = matchCount(draft);
  const w = windowOf(draft);
  const suggest = () => {
    setThinking(true);
    window.setTimeout(() => {
      const s = suggestFor(draft.name || "occasion");
      patch({ sections: s.sections, keywords: s.keywords });
      setWords(s.keywords.join(", "));
      setThinking(false);
    }, 1000);
  };
  return (
    <Dialog
      title={start ? `Edit ${start.name}` : "Add occasion"}
      onClose={onClose}
      closeButton
      className="pn-sheet"
    >
      <div className="pn-sheet__body">
        <label className="ps-field">
          Name
          <input
            className="input"
            value={draft.name}
            placeholder="e.g. Graduation"
            onChange={(e) => patch({ name: e.target.value })}
          />
        </label>
        <div className="ps-field">
          Date
          <select
            className="input"
            aria-label="Date type"
            value={draft.rule.kind}
            onChange={(e) =>
              patch({ rule: KINDS.find((k) => k.value === e.target.value)?.rule ?? draft.rule })
            }
          >
            {KINDS.map((k) => (
              <option key={k.value} value={k.value}>
                {k.label}
              </option>
            ))}
          </select>
          <RuleFields rule={draft.rule} onChange={(rule) => patch({ rule })} />
          <span className="pp-note">This year: {dateLine(draft)}</span>
        </div>
        <label className="ps-field">
          Start pinning
          <select
            className="input"
            value={draft.lead}
            onChange={(e) => patch({ lead: Number(e.target.value) })}
          >
            {LEADS.map((d) => (
              <option key={d} value={d}>
                {d} days before
              </option>
            ))}
          </select>
          <span className="pp-note">
            {isActive(w) ? "Active now. " : ""}
            {whenText(draft)}
          </span>
        </label>
        <div className="py-match">
          <div className="ps-sec__head">
            <span className="pp-label mb-0">How it matches listings</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={thinking}
              onClick={suggest}
            >
              {thinking ? <Spinner /> : <SparkleIcon weight="fill" aria-hidden="true" />}
              {thinking ? "Suggesting…" : "Suggest sections and keywords"}
            </button>
          </div>
          <span className="pp-note">Shop sections linked to it</span>
          <div className="pn-chips" role="group" aria-label="Shop sections">
            {SECTIONS.map((s) => {
              const on = draft.sections.includes(s.section);
              return (
                <button
                  key={s.section}
                  type="button"
                  className={on ? "py-sec is-on" : "py-sec"}
                  aria-pressed={on}
                  onClick={() =>
                    patch({
                      sections: on
                        ? draft.sections.filter((x) => x !== s.section)
                        : [...draft.sections, s.section],
                    })
                  }
                >
                  {s.section}
                </button>
              );
            })}
          </div>
          <label className="ps-field">
            <span className="pp-note">
              Keywords in titles and tags, comma-separated. Catches listings in a general section
              such as Artistic.
            </span>
            <input
              className="input"
              value={words}
              placeholder="e.g. valentine, galentine, love"
              onChange={(e) => {
                setWords(e.target.value);
                patch({
                  keywords: e.target.value
                    .split(",")
                    .map((k) => k.trim())
                    .filter(Boolean),
                });
              }}
            />
          </label>
          <button type="button" className="py-count py-count--big" onClick={() => setViewing(true)}>
            {listings(count)}
          </button>
          <span className="pp-note">
            {draft.always.length + draft.never.length > 0
              ? `${draft.always.length} always, ${draft.never.length} never by hand. `
              : ""}
            Tap the count to pin a listing in or keep one out by hand.
          </span>
        </div>
      </div>
      <div className="pn-sheet__foot">
        {start && (
          <button
            type="button"
            className="btn btn-secondary py-delete"
            onClick={() => {
              proto.deleteOccasion(start.id);
              onClose();
            }}
          >
            Delete
          </button>
        )}
        <button type="button" className="btn btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!draft.name.trim()}
          onClick={() => {
            proto.saveOccasion({ ...draft, name: draft.name.trim() });
            onClose();
          }}
        >
          {start ? "Save" : "Add"}
        </button>
      </div>
      {viewing && (
        <MatchedDialog occasion={draft} onChange={patch} onClose={() => setViewing(false)} />
      )}
    </Dialog>
  );
}

function OccasionRow({
  o,
  onEdit,
  onView,
}: {
  o: Occasion;
  onEdit: () => void;
  onView: () => void;
}) {
  const w = windowOf(o);
  const active = isActive(w);
  const { count } = matchCount(o);
  const how = [
    o.sections.length ? `Sections: ${o.sections.join(", ")}` : "",
    o.keywords.length ? `Keywords: ${o.keywords.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li className={active ? "py-occ is-active" : "py-occ"}>
      <div className="py-occ__head">
        <button type="button" className="py-occ__name" onClick={onEdit}>
          <b>{o.name}</b>
          {active && <span className="py-badge">Active</span>}
          <span className="pp-note">{dateLine(o)}</span>
        </button>
        <button type="button" className="py-count" onClick={onView}>
          {listings(count)}
        </button>
      </div>
      <div className="py-track" aria-hidden="true">
        <span
          className="py-track__bar"
          style={{ left: `${at(w.start)}%`, width: `${Math.max(0.6, at(w.end) - at(w.start))}%` }}
        />
        <span className="py-track__day" style={{ left: `${at(w.date)}%` }} />
        <span className="py-track__today" style={{ left: `${at(TODAY)}%` }} />
      </div>
      <p className="pp-note py-occ__meta">
        {whenText(o)} · {o.lead} days' lead{how ? ` · ${how}` : ""}
      </p>
    </li>
  );
}

export function YearPage() {
  const { occasions } = useProto();
  const [editing, setEditing] = useState<Occasion | "new" | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const rows = [...occasions].sort(
    (a, b) => windowOf(a).date.getTime() - windowOf(b).date.getTime(),
  );
  const active = rows.filter((o) => isActive(windowOf(o)));
  const seen = occasions.find((o) => o.id === viewing);
  return (
    <div className="py-page">
      <div className="py-top">
        <p className="pp-note">
          The next 12 months, in date order. Each occasion is active from its lead time to its day;
          active ones lead next week's batch on their own.{" "}
          <b>Active now: {active.length ? active.map((o) => o.name).join(", ") : "none"}.</b>
        </p>
        <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
          <PlusIcon aria-hidden="true" />
          Add occasion
        </button>
      </div>
      <div className="pp-card py-year">
        <div className="py-scale" aria-hidden="true">
          {TICKS.map((d) => (
            <span key={d.getTime()} style={{ left: `${at(d)}%` }}>
              {MONTHS[d.getMonth()]}
            </span>
          ))}
          <span className="py-scale__today" style={{ left: `${at(TODAY)}%` }}>
            Today
          </span>
        </div>
        <ol className="py-list" aria-label="This year's occasions">
          {rows.map((o) => (
            <OccasionRow
              key={o.id}
              o={o}
              onEdit={() => setEditing(o)}
              onView={() => setViewing(o.id)}
            />
          ))}
        </ol>
      </div>
      {editing && (
        <OccasionForm start={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      )}
      {seen && (
        <MatchedDialog
          occasion={seen}
          onChange={(p) => proto.saveOccasion({ ...seen, ...p })}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  );
}

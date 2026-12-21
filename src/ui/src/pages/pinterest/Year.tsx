// The This Year tab (interactions, *This Year*; spec, *This Year: occasions*), lifted from the
// prototype's Year.tsx: the next 12 months' occasions with today marked, the occasion form and
// the matched-listings dialog, rewired to `/api/pinterest/occasions`.
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import { XIcon } from "@phosphor-icons/react/dist/csr/X";
import { useState } from "react";
import { client, dataOf } from "../../api/client";
import { Alert } from "../../components/ui/Alert";
import { Dialog } from "../../components/ui/Dialog";
import { LoadingLine } from "../../components/ui/EmptyState";
import { ErrorText } from "../../components/ui/ErrorText";
import { Spinner } from "../../components/ui/Spinner";
import { useIsPhone } from "../../phone/usePhone";
import { loadFailure, useData } from "../../shell/query";
import {
  bodyOf,
  byDay,
  dateLine,
  localDay,
  matchCount,
  MONTHS,
  newId,
  NTH,
  type Occasion,
  type OccasionActions,
  occasionListingsQuery,
  type OccasionRow,
  occasionsQuery,
  refusedText,
  type Rule,
  shortDate,
  useOccasionActions,
  WEEKDAYS,
} from "./occasions";

/* ——— The timeline ——— */

/** Where `day` falls on the 12 months from this month's 1st, as a percentage. */
function placer(today: Date) {
  const start = new Date(today.getFullYear(), today.getMonth(), 1).getTime();
  const end = new Date(today.getFullYear() + 1, today.getMonth(), 1).getTime();
  return (day: Date) => Math.max(0, Math.min(100, ((day.getTime() - start) / (end - start)) * 100));
}

const SHORT_MONTHS = MONTHS.map((m) => m.slice(0, 3));

function Scale({ today, at }: { today: Date; at: (d: Date) => number }) {
  const ticks = Array.from(
    { length: 12 },
    (_, i) => new Date(today.getFullYear(), today.getMonth() + i, 1),
  );
  return (
    <div className="py-scale" aria-hidden="true">
      {ticks.map((d) => (
        <span key={d.getTime()} style={{ left: `${at(d)}%` }}>
          {SHORT_MONTHS[d.getMonth()]}
        </span>
      ))}
      <span className="py-scale__today" style={{ left: `${at(today)}%` }}>
        Today
      </span>
    </div>
  );
}

function Row({
  row,
  today,
  at,
  onEdit,
  onView,
}: {
  row: OccasionRow;
  today: Date;
  at: (d: Date) => number;
  onEdit: () => void;
  onView: () => void;
}) {
  const start = at(localDay(row.start));
  const end = at(localDay(row.day));
  const { name, lead_days } = row.occasion;
  return (
    <li className={row.active ? "py-occ is-active" : "py-occ"}>
      <div className="py-occ__head">
        <button type="button" className="py-occ__name" onClick={onEdit}>
          <b>{name}</b>
          {row.active && <span className="py-badge">Active</span>}
          <span className="pp-note">{`${dateLine(row)} · ${lead_days} days' lead`}</span>
        </button>
        <button type="button" className="py-count" onClick={onView}>
          {matchCount(row.matches)}
        </button>
      </div>
      <div className="py-track" aria-hidden="true">
        <span
          className="py-track__bar"
          style={{ left: `${start}%`, width: `${Math.max(0.6, end - start)}%` }}
        />
        <span className="py-track__day" style={{ left: `${at(localDay(row.first))}%` }} />
        <span className="py-track__today" style={{ left: `${at(today)}%` }} />
      </div>
    </li>
  );
}

/** The phone's list: active occasions, then the rest, one tappable line each (name, date,
 * listing count). The timeline, lead times and the explainer stay on the desktop. */
function PhoneList({
  rows,
  onAdd,
  onEdit,
}: {
  rows: readonly OccasionRow[];
  onAdd: () => void;
  onEdit: (row: OccasionRow) => void;
}) {
  const groups = [
    { title: "Active now", rows: rows.filter((r) => r.active) },
    { title: "Coming up", rows: rows.filter((r) => !r.active) },
  ].filter((g) => g.rows.length > 0);
  return (
    <div className="py-phone">
      <div className="py-phone__top">
        <span className="pp-note">Active occasions lead next week's pins.</span>
        <button type="button" className="btn btn-secondary btn-sm" onClick={onAdd}>
          <PlusIcon aria-hidden="true" />
          Add
        </button>
      </div>
      {groups.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h3 className="pp-label">{g.title}</h3>
          <ol className="py-phone__list" aria-label={`${g.title}: occasions`}>
            {g.rows.map((r) => (
              <li key={r.occasion.id}>
                <button type="button" className="py-phone__row" onClick={() => onEdit(r)}>
                  <b>{r.occasion.name}</b>
                  <span className="pp-note">{`${shortDate(r)} · ${r.matches} listing${r.matches === 1 ? "" : "s"}`}</span>
                  <CaretRightIcon aria-hidden="true" />
                </button>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

/* ——— The matched listings ——— */

/** The occasion's matching listings with Always and Never by hand, Never-ed ones last and
 * struck through. Each toggle saves the occasion at once. */
function MatchedDialog({
  occasion,
  actions,
  onClose,
}: {
  occasion: Occasion;
  actions: OccasionActions;
  onClose: () => void;
}) {
  const read = useData(occasionListingsQuery(occasion.id));
  const toggle = (key: "always" | "never", name: string) => {
    const has = occasion[key].includes(name);
    const other = key === "always" ? "never" : "always";
    void actions.save(occasion.id, {
      ...bodyOf(occasion),
      [key]: has ? occasion[key].filter((n) => n !== name) : [...occasion[key], name],
      [other]: occasion[other].filter((n) => n !== name),
    });
  };
  const failed = loadFailure(read);
  const found = read.data;
  return (
    <Dialog
      title={`${occasion.name}: ${matchCount(found?.matches.length ?? 0)}`}
      onClose={onClose}
      closeButton
      className="pn-sheet"
    >
      <div className="pn-sheet__body">
        {actions.failure && <Alert tone="danger">{actions.failure}</Alert>}
        {read.isPending && <LoadingLine>Finding the listings…</LoadingLine>}
        {failed && <ErrorText>{failed}</ErrorText>}
        {found && found.matches.length === 0 && <p className="pp-note">No listings match yet.</p>}
        {found && (
          <ul className="py-matched" aria-label="Matching listings">
            {found.matches.map((l) => {
              const always = occasion.always.includes(l.name);
              return (
                <li key={l.name}>
                  <img src={l.thumbnail_url} alt="" />
                  <span>
                    <b className="line-clamp-2" title={l.title || l.name}>
                      {l.title || l.name}
                    </b>
                    <span className="pp-note">{l.reason}</span>
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-pressed={always}
                    onClick={() => toggle("always", l.name)}
                  >
                    Always
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    aria-pressed={false}
                    onClick={() => toggle("never", l.name)}
                  >
                    Never
                  </button>
                </li>
              );
            })}
            {found.never.map((l) => (
              <li key={l.name} className="is-never">
                <img src={l.thumbnail_url} alt="" />
                <span>
                  <s className="line-clamp-2" title={l.title || l.name}>
                    {l.title || l.name}
                  </s>
                  <span className="pp-note">Never, by hand</span>
                </span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  aria-pressed={true}
                  onClick={() => toggle("never", l.name)}
                >
                  Never
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Dialog>
  );
}

/* ——— The occasion form ——— */

const KINDS: { kind: Rule["kind"]; label: string; rule: Rule }[] = [
  { kind: "fixed", label: "Fixed date", rule: { kind: "fixed", month: 1, day: 1 } },
  {
    kind: "nth_weekday",
    label: "Yearly rule",
    rule: { kind: "nth_weekday", month: 5, weekday: "sun", n: 2, offset_days: 0 },
  },
  { kind: "easter", label: "Easter", rule: { kind: "easter" } },
  { kind: "month", label: "Whole month", rule: { kind: "month", month: 1 } },
];

const LEADS = [7, 14, 21, 30, 45, 60, 90];

function MonthSelect({ value, onChange }: { value: number; onChange: (m: number) => void }) {
  return (
    <select
      className="input"
      aria-label="Month"
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
    >
      {MONTHS.map((m, i) => (
        <option key={m} value={i + 1}>
          {m}
        </option>
      ))}
    </select>
  );
}

function RuleFields({ rule, onChange }: { rule: Rule; onChange: (r: Rule) => void }) {
  if (rule.kind === "easter") return <span className="pp-note">Easter Sunday, every year</span>;
  if (rule.kind === "month")
    return (
      <div className="py-rule">
        <MonthSelect value={rule.month} onChange={(month) => onChange({ ...rule, month })} />
      </div>
    );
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
  return (
    <div className="py-rule">
      <select
        className="input"
        aria-label="Which"
        value={rule.n}
        onChange={(e) => onChange({ ...rule, n: Number(e.target.value) as typeof rule.n })}
      >
        {[1, 2, 3, 4, 5, -1].map((n) => (
          <option key={n} value={n}>
            {NTH[n]}
          </option>
        ))}
      </select>
      <select
        className="input"
        aria-label="Weekday"
        value={rule.weekday}
        onChange={(e) =>
          onChange({ ...rule, weekday: e.target.value as (typeof WEEKDAYS)[number]["id"] })
        }
      >
        {WEEKDAYS.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
      <span className="pp-note">in</span>
      <MonthSelect value={rule.month} onChange={(month) => onChange({ ...rule, month })} />
    </div>
  );
}

/** Keywords as chips: type one and press Enter (or a comma) to add it, × to drop it. */
function KeywordChips({
  keywords,
  onChange,
}: {
  keywords: string[];
  onChange: (k: string[]) => void;
}) {
  const [typed, setTyped] = useState("");
  const add = () => {
    const word = typed.trim();
    if (word && !keywords.includes(word)) onChange([...keywords, word]);
    setTyped("");
  };
  return (
    <div className="ps-field">
      <span className="pp-note">
        Keywords, matched as whole words in titles and tags. Catches listings in a general section
        such as Artistic.
      </span>
      <div className="pn-chips" role="group" aria-label="Keywords">
        {keywords.map((k) => (
          <span key={k} className="pn-chip">
            {k}
            <button
              type="button"
              aria-label={`Remove ${k}`}
              onClick={() => onChange(keywords.filter((x) => x !== k))}
            >
              <XIcon aria-hidden="true" />
            </button>
          </span>
        ))}
      </div>
      <input
        className="input"
        aria-label="Add a keyword"
        value={typed}
        placeholder="e.g. valentine"
        onChange={(e) => setTyped(e.target.value.replace(",", ""))}
        onKeyDown={(e) => {
          if (e.key !== "Enter" && e.key !== ",") return;
          e.preventDefault();
          add();
        }}
        onBlur={add}
      />
    </div>
  );
}

const EMPTY: Occasion = {
  id: "",
  name: "",
  rule: { kind: "fixed", month: 1, day: 1 },
  lead_days: 30,
  sections: [],
  keywords: [],
  always: [],
  never: [],
};

/** Add or edit an occasion: name, date, lead time, and how it matches listings. Nothing is
 * saved until Save (or Add); Delete removes it at once. */
function OccasionForm({
  start,
  sections,
  taken,
  actions,
  onClose,
  matched,
}: {
  start: Occasion | null;
  sections: string[];
  taken: string[];
  actions: OccasionActions;
  onClose: () => void;
  /** On a phone, whose list has no count button: the count, opening the matched listings. */
  matched: { count: number; onView: () => void } | undefined;
}) {
  const [draft, setDraft] = useState<Occasion>(start ?? EMPTY);
  const [busy, setBusy] = useState(false);
  const [suggestFailure, setSuggestFailure] = useState("");
  const patch = (p: Partial<Occasion>) => setDraft((d) => ({ ...d, ...p }));
  const leads = LEADS.includes(draft.lead_days)
    ? LEADS
    : [...LEADS, draft.lead_days].sort((a, b) => a - b);
  const chips = [...sections, ...draft.sections.filter((s) => !sections.includes(s))];
  const suggest = async () => {
    setBusy(true);
    setSuggestFailure("");
    try {
      const found = await dataOf(
        client.POST("/api/pinterest/occasions/suggest", { body: { name: draft.name.trim() } }),
      );
      patch({ sections: found.sections, keywords: found.keywords });
    } catch (error) {
      setSuggestFailure(refusedText(error));
    } finally {
      setBusy(false);
    }
  };
  const save = async () => {
    const id = start?.id ?? newId(draft.name, taken);
    if (await actions.save(id, bodyOf({ ...draft, name: draft.name.trim() }))) onClose();
  };
  const remove = async () => {
    if (start && (await actions.remove(start.id))) onClose();
  };
  return (
    <Dialog
      title={start ? `Edit ${start.name}` : "Add occasion"}
      onClose={onClose}
      closeButton
      className="pn-sheet"
    >
      <div className="pn-sheet__body">
        {matched && (
          <button type="button" className="py-count py-count--big" onClick={matched.onView}>
            {matchCount(matched.count)}
          </button>
        )}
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
              patch({ rule: KINDS.find((k) => k.kind === e.target.value)?.rule ?? draft.rule })
            }
          >
            {KINDS.map((k) => (
              <option key={k.kind} value={k.kind}>
                {k.label}
              </option>
            ))}
          </select>
          <RuleFields rule={draft.rule} onChange={(rule) => patch({ rule })} />
        </div>
        <label className="ps-field">
          Start pinning
          <select
            className="input"
            value={draft.lead_days}
            onChange={(e) => patch({ lead_days: Number(e.target.value) })}
          >
            {leads.map((d) => (
              <option key={d} value={d}>
                {d} days before
              </option>
            ))}
          </select>
        </label>
        <div className="py-match">
          <div className="ps-sec__head">
            <span className="pp-label mb-0">How it matches listings</span>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={busy || !draft.name.trim()}
              onClick={() => void suggest()}
            >
              {busy ? <Spinner /> : <SparkleIcon weight="fill" aria-hidden="true" />}
              {busy ? "Suggesting…" : "Suggest sections and keywords"}
            </button>
          </div>
          {suggestFailure && <Alert tone="danger">{suggestFailure}</Alert>}
          <span className="pp-note">Shop sections linked to it</span>
          <div className="pn-chips" role="group" aria-label="Shop sections">
            {chips.map((s) => {
              const on = draft.sections.includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  className={on ? "py-sec is-on" : "py-sec"}
                  aria-pressed={on}
                  onClick={() =>
                    patch({
                      sections: on ? draft.sections.filter((x) => x !== s) : [...draft.sections, s],
                    })
                  }
                >
                  {s}
                </button>
              );
            })}
          </div>
          <KeywordChips keywords={draft.keywords} onChange={(keywords) => patch({ keywords })} />
        </div>
        {actions.failure && <Alert tone="danger">{actions.failure}</Alert>}
      </div>
      <div className="pn-sheet__foot">
        {start && (
          <button
            type="button"
            className="btn btn-secondary py-delete"
            onClick={() => void remove()}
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
          onClick={() => void save()}
        >
          {start ? "Save" : "Add"}
        </button>
      </div>
    </Dialog>
  );
}

/* ——— The tab ——— */

export function YearTab() {
  const read = useData(occasionsQuery);
  const actions = useOccasionActions();
  const [editing, setEditing] = useState<Occasion | "new" | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const isPhone = useIsPhone();
  if (read.isPending) return <LoadingLine>Loading the year's occasions…</LoadingLine>;
  const failed = loadFailure(read);
  if (failed || !read.data) return <ErrorText>{failed}</ErrorText>;
  const rows = byDay(read.data.occasions);
  const today = new Date();
  const at = placer(today);
  const active = rows.filter((r) => r.active).map((r) => r.occasion.name);
  const seen = rows.find((r) => r.occasion.id === viewing)?.occasion;
  const close = () => {
    actions.clear();
    setEditing(null);
    setViewing(null);
  };
  const editingRow =
    editing && editing !== "new" ? rows.find((r) => r.occasion.id === editing.id) : undefined;
  const sheets = (
    <>
      {editing && (
        <OccasionForm
          start={editing === "new" ? null : editing}
          sections={read.data.sections}
          taken={rows.map((r) => r.occasion.id)}
          actions={actions}
          onClose={close}
          matched={
            isPhone && editingRow
              ? {
                  count: editingRow.matches,
                  onView: () => {
                    setEditing(null);
                    setViewing(editingRow.occasion.id);
                  },
                }
              : undefined
          }
        />
      )}
      {seen && <MatchedDialog occasion={seen} actions={actions} onClose={close} />}
    </>
  );
  if (isPhone)
    return (
      <>
        <PhoneList
          rows={rows}
          onAdd={() => setEditing("new")}
          onEdit={(r) => setEditing(r.occasion)}
        />
        {sheets}
      </>
    );
  return (
    <div className="py-page">
      <div className="py-top">
        <p className="pp-note">
          The next 12 months, in date order. Each occasion is active from its lead time to its day;
          active ones lead next week's pins on their own.{" "}
          <b>{`Active now: ${active.length ? active.join(", ") : "none"}.`}</b>
        </p>
        <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
          <PlusIcon aria-hidden="true" />
          Add occasion
        </button>
      </div>
      <div className="pp-card py-year">
        <Scale today={today} at={at} />
        <ol className="py-list" aria-label="This year's occasions">
          {rows.map((r) => (
            <Row
              key={r.occasion.id}
              row={r}
              today={today}
              at={at}
              onEdit={() => setEditing(r.occasion)}
              onView={() => setViewing(r.occasion.id)}
            />
          ))}
        </ol>
      </div>
      {sheets}
    </div>
  );
}

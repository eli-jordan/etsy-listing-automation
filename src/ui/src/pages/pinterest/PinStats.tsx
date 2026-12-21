// Pin stats (interactions, *Pin stats*), lifted from the prototype's PinStats.tsx: a range of
// whole weeks ending last Sunday, the four tiles, outbound clicks by type a bar a week (a month
// for Last year) and the top pins as an inset. Weekly only: Monday's read-back is the source
// until Pinterest's API is connected (technical design, *Read-back and stats*).
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { queryOptions } from "@tanstack/react-query";
import { useState } from "react";
import { client, dataOf } from "../../api/client";
import type { components } from "../../api/schema";
import { EmptyState, LoadingLine } from "../../components/ui/EmptyState";
import { ErrorText } from "../../components/ui/ErrorText";
import { Menu, MenuItem } from "../../components/ui/Menu";
import { useMenu } from "../../hooks/useMenuDismiss";
import { loadFailure, useData } from "../../shell/query";
import { squarePin } from "./week";

type Stats = components["schemas"]["PinStatsView"];
type Week = components["schemas"]["WeekClicksView"];
type TopPin = components["schemas"]["TopPin"];

const TYPES = [
  { key: "app_made", label: "App-made", css: "app" },
  { key: "scenes", label: "AI scene", css: "scene" },
  { key: "videos", label: "Video", css: "video" },
] as const;

export type RangeId = "week" | "month" | "3m" | "year" | "custom";
const RANGE_LABEL: Record<RangeId, string> = {
  week: "Last week",
  month: "Last month",
  "3m": "Last 3 months",
  year: "Last year",
  custom: "Custom dates…",
};
const RANGE_IDS: RangeId[] = ["week", "month", "3m", "year", "custom"];
/** Whole weeks back from last Sunday: a month is 4, 3 months 13, a year 52. */
const RANGE_WEEKS: Record<Exclude<RangeId, "custom">, number> = {
  week: 1,
  month: 4,
  "3m": 13,
  year: 52,
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromIso = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
};

/** The Sunday that ended the last whole week: yesterday on a Monday, last week's on a Sunday,
 * whose own week isn't read back yet. */
function lastSunday(): Date {
  const today = new Date();
  return addDays(today, -(today.getDay() === 0 ? 7 : today.getDay()));
}

/** "21 Sep – 20 Dec 2026", or with both years when they differ. */
function spanLabel(start: Date, end: Date): string {
  const day = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  if (start.getFullYear() === end.getFullYear())
    return `${day(start)} – ${day(end)} ${end.getFullYear()}`;
  return `${day(start)} ${start.getFullYear()} – ${day(end)} ${end.getFullYear()}`;
}

function rangeDates(id: RangeId, custom: { start: string; end: string }) {
  if (id !== "custom") {
    const end = lastSunday();
    return { start: addDays(end, -7 * RANGE_WEEKS[id] + 1), end };
  }
  const start = fromIso(custom.start);
  const end = fromIso(custom.end);
  return start <= end ? { start, end } : { start: end, end: start };
}

const statsQuery = (from: string, to: string) =>
  queryOptions({
    queryKey: ["pinterest", "stats", from, to],
    queryFn: () => dataOf(client.GET("/api/pinterest/stats", { params: { query: { from, to } } })),
  });

function RangePicker({
  range,
  custom,
  label,
  onRange,
  onCustom,
}: {
  range: RangeId;
  custom: { start: string; end: string };
  label: string;
  onRange: (r: RangeId) => void;
  onCustom: (c: { start: string; end: string }) => void;
}) {
  const { open, setOpen, close, root } = useMenu();
  return (
    <div className="pt-range">
      <div ref={root} className="relative">
        <button
          type="button"
          className="btn btn-secondary"
          aria-label={`Time range: ${label}`}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((v) => !v)}
        >
          {range === "custom" ? label : `${RANGE_LABEL[range]} · ${label}`}
          <CaretDownIcon aria-hidden="true" />
        </button>
        {open && (
          <Menu className="pt-range__menu" label="Time range" origin="top left">
            {RANGE_IDS.map((r) => (
              <MenuItem
                key={r}
                onClick={() => {
                  onRange(r);
                  close();
                }}
              >
                {RANGE_LABEL[r]}
              </MenuItem>
            ))}
          </Menu>
        )}
      </div>
      {range === "custom" && (
        <div className="pt-range__dates">
          {(["start", "end"] as const).map((edge) => (
            <label key={edge} className="ps-field">
              {edge === "start" ? "From" : "To"}
              <input
                className="input"
                type="date"
                max={iso(lastSunday())}
                value={custom[edge]}
                onChange={(e) => e.target.value && onCustom({ ...custom, [edge]: e.target.value })}
              />
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

type Bar = { label: string; clicks: Week };

/** A bar a week, labelled by its Monday; by month, the weeks starting in each month. */
function barsOf(weeks: readonly Week[], monthly: boolean): Bar[] {
  if (!monthly)
    return weeks.map((w) => {
      const d = fromIso(w.start);
      return { label: `${MONTHS[d.getMonth()]} ${d.getDate()}`, clicks: w };
    });
  const months = new Map<string, Bar>();
  for (const w of weeks) {
    const d = fromIso(w.start);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    const year = d.getMonth() === 0 ? ` ’${String(d.getFullYear()).slice(2)}` : "";
    const bar = months.get(key) ?? {
      label: `${MONTHS[d.getMonth()]}${year}`,
      clicks: { start: w.start, app_made: 0, scenes: 0, videos: 0 },
    };
    for (const t of TYPES) bar.clicks[t.key] += w[t.key];
    months.set(key, bar);
  }
  return [...months.values()];
}

/** The card over the chart's empty upper left: the top pins and their clicks. */
function TopInset({ top, label }: { top: readonly TopPin[]; label: string }) {
  if (top.length === 0) return null;
  return (
    <aside className="pt-inset" aria-label="Clicks per pin">
      <p className="pt-inset__head">Clicks per pin · {label}</p>
      <ul>
        {top.map((pin) => (
          <li key={pin.id}>
            {pin.image_url && (
              <img
                className={squarePin(pin.pattern) ? "pt-inset__square" : undefined}
                src={pin.image_url}
                alt={pin.title}
              />
            )}
            <span className="pt-inset__title">{pin.title}</span>
            <b>{pin.clicks}</b>
          </li>
        ))}
      </ul>
    </aside>
  );
}

function ClicksChart({ stats, monthly, label }: { stats: Stats; monthly: boolean; label: string }) {
  const bars = barsOf(stats.weeks, monthly);
  const totals = bars.map((b) => TYPES.reduce((n, t) => n + b.clicks[t.key], 0));
  // Headroom over the tallest bar leaves the upper left empty for the inset card.
  const max = Math.max(...totals, 1) * 1.6;
  const dense = bars.length > 8;
  const unit = monthly ? "month" : "week";
  return (
    <figure
      className={dense ? "pp-chart pp-chart--dense pt-chart" : "pp-chart pt-chart"}
      aria-label={`Outbound clicks by type, one bar a ${unit}`}
    >
      <div className="pp-chart__legend">
        {TYPES.map((t) => (
          <span key={t.key}>
            <i className={`pp-chart__key pp-chart__key--${t.css}`} />
            {t.label}
          </span>
        ))}
      </div>
      <div className="pt-chart__area">
        <TopInset top={stats.top} label={label} />
        <div className="pp-chart__bars">
          {bars.map((bar, i) => (
            <div
              key={bar.clicks.start}
              className="pp-chart__col"
              title={`${bar.label}: ${totals[i]} clicks`}
            >
              <div
                className="pp-chart__stack"
                style={{ height: `${((totals[i] ?? 0) / max) * 100}%` }}
              >
                {[...TYPES].reverse().map((t) => (
                  <span
                    key={t.key}
                    className={`pp-chart__seg pp-chart__seg--${t.css}`}
                    style={{ flexGrow: bar.clicks[t.key] }}
                  />
                ))}
              </div>
              <span className="pp-chart__x">{bar.label}</span>
            </div>
          ))}
        </div>
      </div>
    </figure>
  );
}

function Tiles({ stats }: { stats: Stats }) {
  const tiles = [
    [stats.pins, "pins posted"],
    [stats.impressions, "impressions"],
    [stats.outbound_clicks, "outbound clicks"],
    [stats.saves, "saves"],
  ] as const;
  return (
    <ul className="ps-tiles pp-results__tiles" aria-label="Totals">
      {tiles.map(([n, what]) => (
        <li key={what} className="ps-tile">
          <b>{n.toLocaleString("en-US")}</b>
          {what}
        </li>
      ))}
    </ul>
  );
}

export function PinStatsTab() {
  const [range, setRange] = useState<RangeId>("3m");
  const [custom, setCustom] = useState(() => {
    const { start, end } = rangeDates("3m", { start: "", end: "" });
    return { start: iso(start), end: iso(end) };
  });
  const { start, end } = rangeDates(range, custom);
  const label = spanLabel(start, end);
  const read = useData(statsQuery(iso(start), iso(end)));
  const failed = loadFailure(read);
  if (failed) return <ErrorText>{failed}</ErrorText>;
  if (read.data && !read.data.read)
    return <EmptyState>Stats arrive after Monday's first read-back.</EmptyState>;
  return (
    <>
      <RangePicker
        range={range}
        custom={custom}
        label={label}
        onRange={setRange}
        onCustom={setCustom}
      />
      {read.data ? (
        <>
          <Tiles stats={read.data} />
          <section className="pp-section">
            <h2 className="pp-section__title">Outbound clicks by type</h2>
            <p className="pp-note mb-2">Weekly until Pinterest's API is connected.</p>
            <ClicksChart stats={read.data} monthly={range === "year"} label={label} />
          </section>
        </>
      ) : (
        <LoadingLine>Loading the pin stats…</LoadingLine>
      )}
    </>
  );
}

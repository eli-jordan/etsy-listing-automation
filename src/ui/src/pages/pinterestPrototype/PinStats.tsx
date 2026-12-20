// PROTOTYPE (throwaway): Pin stats (was Results). A range dropdown (Last week to Last year, or
// Custom dates), the totals, clicks to Etsy by type as bars (daily for a week, weekly up to three
// months, monthly beyond), and a small inset card in the chart's empty upper left saying which
// type wins per pin. Every number is made up from a seeded curve.
import { CaretDownIcon } from "@phosphor-icons/react/dist/csr/CaretDown";
import { useCallback, useRef, useState } from "react";
import { Menu, MenuItem } from "../../components/ui/Menu";
import { useMenuDismiss } from "../../hooks/useMenuDismiss";
import { DECISION_BARS, mixFor, type PinType, SAMPLE_GOAL, TOP_PINS, TYPE_LABEL } from "./data";
import { TypeTag } from "./pieces";
import { useProto } from "./store";

const TYPES: PinType[] = ["app", "scene", "video"];
const DAY_MS = 86_400_000;
const TODAY = new Date(2026, 11, 20);
/** Pinning started on September 1, 2025; the NYE listings joined November 25, 2026. */
const START = new Date(2025, 8, 1);
const NYE_FROM = new Date(2026, 10, 25);

export type RangeId = "week" | "month" | "3m" | "year" | "custom";
const RANGE_LABEL: Record<RangeId, string> = {
  week: "Last week",
  month: "Last month",
  "3m": "Last 3 months",
  year: "Last year",
  custom: "Custom",
};
const RANGE_IDS: RangeId[] = ["week", "month", "3m", "year", "custom"];

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const fromIso = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y ?? 2026, (m ?? 1) - 1, d ?? 1);
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "1 Oct – 20 Dec 2026", or with both years when they differ. */
function spanLabel(start: Date, end: Date): string {
  const day = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  if (start.getFullYear() === end.getFullYear())
    return `${day(start)} – ${day(end)} ${end.getFullYear()}`;
  return `${day(start)} ${start.getFullYear()} – ${day(end)} ${end.getFullYear()}`;
}

function rangeDates(id: RangeId, custom: { start: string; end: string }) {
  switch (id) {
    case "week":
      return { start: addDays(TODAY, -6), end: TODAY };
    case "month":
      return { start: addDays(TODAY, -29), end: TODAY };
    case "3m":
      return { start: addDays(TODAY, -90), end: TODAY };
    case "year":
      return { start: addDays(TODAY, -364), end: TODAY };
    default: {
      const start = fromIso(custom.start);
      const end = fromIso(custom.end);
      return start <= end ? { start, end } : { start: end, end: start };
    }
  }
}

type Counts = Record<PinType, number>;
type Bar = { label: string; clicks: Counts; pins: Counts };

const noise = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return 0.55 + 0.9 * (x - Math.floor(x));
};

/** A day's made-up clicks and pins per type: growing since September 2025, busier once the NYE
 * listings joined. */
function day(d: Date): Bar {
  const zero = { app: 0, scene: 0, video: 0 };
  if (d < START || d > TODAY) return { label: "", clicks: zero, pins: zero };
  const n = Math.round((d.getTime() - START.getTime()) / DAY_MS);
  const months = n / 30;
  const boost = d >= NYE_FROM ? 2.4 : 1;
  return {
    label: "",
    clicks: {
      app: (0.12 + 0.05 * months) * boost * noise(n),
      scene: (0.06 + 0.03 * months) * boost * noise(n + 0.3),
      video: (0.04 + 0.024 * months) * boost * noise(n + 0.7),
    },
    pins: { app: 0.6, scene: 0.28, video: 0.12 },
  };
}

function sum(days: Bar[], label: string): Bar {
  const add = (k: "clicks" | "pins") =>
    Object.fromEntries(
      TYPES.map((t) => [t, Math.round(days.reduce((a, b) => a + b[k][t], 0))]),
    ) as Counts;
  return { label, clicks: add("clicks"), pins: add("pins") };
}

type Unit = "day" | "week" | "month";

/** Daily bars for up to two weeks, weekly up to about three months, monthly beyond. */
function barsFor(start: Date, end: Date): { bars: Bar[]; unit: Unit } {
  const span = Math.round((end.getTime() - start.getTime()) / DAY_MS) + 1;
  const days = Array.from({ length: span }, (_, i) => addDays(start, i));
  if (span <= 14)
    return {
      unit: "day",
      bars: days.map((d) => sum([day(d)], `${DOW[d.getDay()]} ${d.getDate()}`)),
    };
  if (span <= 100) {
    const bars: Bar[] = [];
    for (let i = 0; i < days.length; i += 7) {
      const week = days.slice(i, i + 7);
      const first = week[0] as Date;
      bars.push(sum(week.map(day), `${MONTHS[first.getMonth()]} ${first.getDate()}`));
    }
    return { unit: "week", bars };
  }
  const months = new Map<string, Date[]>();
  for (const d of days) {
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    months.set(key, [...(months.get(key) ?? []), d]);
  }
  const bars = [...months.values()].map((list) => {
    const first = list[0] as Date;
    const year = first.getMonth() === 0 ? ` ’${String(first.getFullYear()).slice(2)}` : "";
    return sum(list.map(day), `${MONTHS[first.getMonth()]}${year}`);
  });
  return { unit: "month", bars };
}

const total = (bars: Bar[], k: "clicks" | "pins", t: PinType) =>
  bars.reduce((n, b) => n + b[k][t], 0);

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
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useMenuDismiss(open, root, close);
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
          <label className="ps-field">
            From
            <input
              className="input"
              type="date"
              min={iso(START)}
              max={iso(TODAY)}
              value={custom.start}
              onChange={(e) => e.target.value && onCustom({ ...custom, start: e.target.value })}
            />
          </label>
          <label className="ps-field">
            To
            <input
              className="input"
              type="date"
              min={iso(START)}
              max={iso(TODAY)}
              value={custom.end}
              onChange={(e) => e.target.value && onCustom({ ...custom, end: e.target.value })}
            />
          </label>
        </div>
      )}
    </div>
  );
}

/** The small card over the chart's empty upper left: clicks per pin by type, and the mix note. */
function WinsInset({ bars, label }: { bars: Bar[]; label: string }) {
  const { settings } = useProto();
  const perPin = (t: PinType) => total(bars, "clicks", t) / Math.max(1, total(bars, "pins", t));
  const best = TYPES.reduce((a, b) => (perPin(b) > perPin(a) ? b : a), "app" as PinType);
  const video8 = DECISION_BARS.reduce((n, b) => n + b.clicks.video, 0);
  const mix = mixFor(settings.perWeek);
  return (
    <aside className="pt-inset" aria-label="Clicks per pin by type">
      <p className="pt-inset__head">Clicks per pin · {label}</p>
      <ul>
        {TYPES.map((t) => (
          <li key={t} className={t === best ? "is-best" : undefined}>
            <TypeTag type={t} />
            <b>{perPin(t).toFixed(1)}</b>
          </li>
        ))}
      </ul>
      <p className="pt-inset__note">
        Mix stays {mix.app}/{mix.scene}/{mix.video}: video has {video8} of {SAMPLE_GOAL} clicks over
        the last 8 weeks.
      </p>
    </aside>
  );
}

function ClicksChart({ bars, unit, label }: { bars: Bar[]; unit: Unit; label: string }) {
  const totals = bars.map((b) => TYPES.reduce((n, t) => n + b.clicks[t], 0));
  // Headroom over the tallest bar leaves the upper left empty for the inset card.
  const max = Math.max(...totals, 1) * 1.6;
  const dense = bars.length > 8;
  return (
    <figure
      className={dense ? "pp-chart pp-chart--dense pt-chart" : "pp-chart pt-chart"}
      aria-label={`Clicks to Etsy by type, one bar a ${unit}`}
    >
      <div className="pp-chart__legend">
        {TYPES.map((t) => (
          <span key={t}>
            <i className={`pp-chart__key pp-chart__key--${t}`} />
            {TYPE_LABEL[t]}
          </span>
        ))}
      </div>
      <div className="pt-chart__area">
        <WinsInset bars={bars} label={label} />
        <div className="pp-chart__bars">
          {bars.map((bar, i) => (
            <div
              key={`${bar.label}-${i}`}
              className="pp-chart__col"
              title={`${bar.label}: ${totals[i]} clicks`}
            >
              <div
                className="pp-chart__stack"
                style={{ height: `${((totals[i] ?? 0) / max) * 100}%` }}
              >
                {[...TYPES].reverse().map((t) => (
                  <span
                    key={t}
                    className={`pp-chart__seg pp-chart__seg--${t}`}
                    style={{ flexGrow: bar.clicks[t] }}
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

export function PinStats() {
  const [range, setRange] = useState<RangeId>("3m");
  const [custom, setCustom] = useState({ start: "2026-10-01", end: iso(TODAY) });
  const { start, end } = rangeDates(range, custom);
  const label = spanLabel(start, end);
  const { bars, unit } = barsFor(start, end);
  const clicks = TYPES.reduce((n, t) => n + total(bars, "clicks", t), 0);
  const posted = TYPES.reduce((n, t) => n + total(bars, "pins", t), 0);
  return (
    <>
      <RangePicker
        range={range}
        custom={custom}
        label={label}
        onRange={setRange}
        onCustom={setCustom}
      />
      <div className="ps-tiles pp-results__tiles">
        <div className="ps-tile">
          <b>{posted.toLocaleString("en-US")}</b>pins posted
        </div>
        <div className="ps-tile">
          <b>{(clicks * 157).toLocaleString("en-US")}</b>impressions
        </div>
        <div className="ps-tile">
          <b>{clicks.toLocaleString("en-US")}</b>clicks to Etsy
        </div>
        <div className="ps-tile">
          <b>{Math.round(clicks * 2.7).toLocaleString("en-US")}</b>saves
        </div>
      </div>
      <section className="pp-section">
        <h2 className="pp-section__title">Clicks to Etsy by type</h2>
        <p className="pp-note mb-2">One bar a {unit}.</p>
        <ClicksChart bars={bars} unit={unit} label={label} />
      </section>
      <h2 className="pp-section__title">Top pins</h2>
      <div className="pp-top-pins">
        {TOP_PINS.map((p) => (
          <div key={p.title} className="ps-top pp-card">
            <img src={p.image} alt="" />
            <span>
              <span className="ps-top__title">{p.title}</span>
              <span className="pp-note">
                {TYPE_LABEL[p.type]} · {p.saves} saves · posted {p.posted}
              </span>
            </span>
            <span className="ps-top__num">
              <b>{p.clicks}</b>clicks
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

// PROTOTYPE (throwaway): the Pinterest pin review's routes. `/pinterest` is direction A (week
// list) on a desktop; on a phone the week is a list whose rows open each pin's full-screen page
// (/pinterest/pin/:id). The week, Plan, Pin stats and Settings are tabs on both. All data is fake and
// in memory (store.ts); nothing calls the server or Pinterest. See ./README.md.
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import { type ReactNode, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { PageHead } from "../../components/ui/PageHead";
import { Segmented } from "../../components/ui/Segmented";
import { Switch } from "../../components/ui/Switch";
import { useIsPhone } from "../../phone/usePhone";
import {
  type Bar,
  DAYS,
  DECISION_BARS,
  defaultDays,
  describeDays,
  describeMix,
  mixFor,
  type PinType,
  type Range,
  RANGE_LABEL,
  RANGE_SHORT,
  RANGES,
  REPLACEMENTS,
  RESULTS,
  SAMPLE_GOAL,
  TOP_PINS,
  TYPE_LABEL,
} from "./data";
import { DesktopWeek } from "./DesktopWeek";
import { PhonePinPage, PhoneWeekList } from "./PhoneWeek";
import { PinterestTabs, PrototypeBar, Stepper, TypeTag } from "./pieces";
import { firstToReview, longDay, proto, readyCopy, useProto } from "./store";
import "./pinterestPrototype.css";

const appIcon = "/apple-touch-icon.png";

function WithBar({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <PrototypeBar />
    </>
  );
}

/** The Pinterest page head: one title, the three tabs under it. */
function PinterestHead({ tab, meta }: { tab: "week" | "results" | "settings"; meta?: ReactNode }) {
  return (
    <>
      <PageHead title="Pinterest" meta={meta} className="pp-tabbed-head" />
      <PinterestTabs value={tab} />
    </>
  );
}

/* ——— /pinterest and /pinterest/pin/:id ——— */

/** The phone's week: the list, and over it the open pin's page. */
function PhoneWeek() {
  const { id } = useParams();
  return (
    <div>
      <PinterestHead tab="week" />
      <PhoneWeekList />
      {id && <PhonePinPage id={id} />}
    </div>
  );
}

export function PinterestPage() {
  const isPhone = useIsPhone();
  return <WithBar>{isPhone ? <PhoneWeek /> : <DesktopWeek />}</WithBar>;
}

/** The old review address: the first pin to review on a phone, the week on a desktop. */
export function PinterestReviewPage() {
  const isPhone = useIsPhone();
  const { pins } = useProto();
  return <Navigate to={isPhone ? firstToReview(pins) : "/pinterest"} replace />;
}

/* ——— /pinterest/fill/:slot ——— */

export function PinterestFillPage() {
  const { slot = "0" } = useParams();
  const at = Number(slot);
  const { pins } = useProto();
  const pin = pins[at];
  const navigate = useNavigate();
  if (!pin) return null;
  return (
    <WithBar>
      <PageHead
        crumbs={[{ label: "Pinterest", to: "/pinterest" }]}
        title={`Fill ${longDay(pin.day)}, ${pin.date}`}
      />
      <p className="pp-head__meta mb-4">
        {pin.status === "skipped"
          ? `You skipped ${pin.listing}. The agent makes an app-made pin for the listing you pick, ready to approve.`
          : `${longDay(pin.day)} already has a pin.`}
      </p>
      <div className="grid max-w-[560px] gap-2">
        {REPLACEMENTS.map((r) => (
          <div key={r.listing} className="pa-pick" aria-disabled={r.blocked || undefined}>
            <img src={r.image} alt="" />
            <span>
              <b className="block text-md">{r.listing}</b>
              <span className="pp-note">{r.why}</span>
            </span>
            {!r.blocked && pin.status === "skipped" && (
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => {
                  proto.pullIn(at, r.listing);
                  navigate(-1);
                }}
              >
                Pin this
              </button>
            )}
          </div>
        ))}
      </div>
      <p className="pp-note mt-4">
        Valentine's Day starts Jan 1, but none of its 9 listings are on Etsy yet.
      </p>
    </WithBar>
  );
}

/* ——— /pinterest/push (outside the shell: the iPhone lock screen) ——— */

export function PinterestPushPage() {
  const navigate = useNavigate();
  const { pins, settings } = useProto();
  const ready = readyCopy(pins, settings.days);
  return (
    <div className="ios ios--wallpaper pp-lock">
      <div className="ios-lock__date">Saturday, December 26</div>
      <div className="ios-lock__clock">9:14</div>
      <div className="ios-lock__stack">
        <button
          type="button"
          className="ios-note"
          onClick={() => navigate(firstToReview(pins), { state: { from: "push" } })}
        >
          <img className="ios-note__icon" src={appIcon} alt="" />
          <span className="ios-note__text">
            <span className="ios-note__top">
              <span className="ios-note__title">{ready.title}</span>
              <span className="ios-note__when">now</span>
            </span>
            <span className="ios-note__body">{ready.body}</span>
          </span>
        </button>
        <div className="ios-lock__group">Yesterday</div>
        <div className="ios-note ios-note--inert">
          <img className="ios-note__icon" src={appIcon} alt="" />
          <span className="ios-note__text">
            <span className="ios-note__top">
              <span className="ios-note__title">2 orders need you</span>
              <span className="ios-note__when">18:02</span>
            </span>
            <span className="ios-note__body">Priya's proof and Tom's shipped note</span>
          </span>
        </div>
      </div>
      <p className="pp-lock__hint">Prototype: a fake lock screen. Tap the notification.</p>
    </div>
  );
}

/* ——— /pinterest/settings and /pinterest/settings/boards ——— */

const TYPES: PinType[] = ["app", "scene", "video"];

/** The posting days as chips: tapping one adds or drops that day, and the count follows. A day
 * with two pins shows ×2. */
const DAY_MARK = ["–", "✓", "×2"];

function PostingDays({ days, perWeek }: { days: number[]; perWeek: number }) {
  return (
    <div className="ps-days" role="group" aria-label="Posting days">
      {DAYS.map((d, i) => {
        const n = days[i] ?? 0;
        return (
          <button
            key={d.day}
            type="button"
            className={n > 0 ? "pp-daychip is-on" : "pp-daychip"}
            aria-pressed={n > 0}
            onClick={() => {
              const toggled = n > 0 ? 0 : 1;
              const next = days.map((v, j) => (j === i ? toggled : v));
              const total = next.reduce((a, b) => a + b, 0);
              if (total > 0) proto.schedule(total, next);
            }}
          >
            {d.day}
            <b>{DAY_MARK[Math.min(2, n)]}</b>
          </button>
        );
      })}
      <span className="sr-only">{perWeek} a week</span>
    </div>
  );
}

export function PinterestSettingsPage() {
  const { settings: s } = useProto();
  const left = Math.max(0, s.sceneBudget - s.scenesUsed);
  const mix = mixFor(s.perWeek);
  return (
    <WithBar>
      <PinterestHead tab="settings" />
      <div className="pp-settings">
        <section className="pp-section">
          <h2 className="pp-section__title">Schedule</h2>
          <div className="pp-card py-0">
            <div className="ps-row">
              <span className="ps-row__text">
                <span className="ps-row__label">Pins per week</span>
                <span className="ps-row__hint">{describeDays(s.days)}</span>
              </span>
              <Stepper
                value={s.perWeek}
                min={1}
                max={14}
                label="pins per week"
                onChange={(v) => proto.schedule(v, defaultDays(v))}
              />
            </div>
            <div className="ps-row ps-row--stack">
              <span className="ps-row__text">
                <span className="ps-row__label">Posting days</span>
                <span className="ps-row__hint">
                  Tap a day to add or drop it. Above 7 a week, some days get a second pin at noon.
                </span>
              </span>
              <PostingDays days={s.days} perWeek={s.perWeek} />
            </div>
            <label className="ps-row">
              <span className="ps-row__text">
                <span className="ps-row__label">Prepare next week</span>
                <span className="ps-row__hint">A push tells you when it's ready</span>
              </span>
              <select
                className="input ps-select"
                value={s.batch}
                onChange={(e) => proto.settings({ batch: e.target.value })}
              >
                <option value="sat">Sat, 9:00 am</option>
                <option value="sun">Sun, 9:00 am</option>
                <option value="fri">Fri, 6:00 pm</option>
              </select>
            </label>
            <label className="ps-row">
              <span className="ps-row__text">
                <span className="ps-row__label">Post at</span>
                <span className="ps-row__hint">US Eastern, when US pinners browse</span>
              </span>
              <select
                className="input ps-select"
                value={s.postAt}
                onChange={(e) => proto.settings({ postAt: e.target.value })}
              >
                <option value="20">8:00 pm ET</option>
                <option value="12">12:00 pm ET</option>
                <option value="9">9:00 am ET</option>
              </select>
            </label>
          </div>
        </section>
        <section className="pp-section">
          <h2 className="pp-section__title">Weekly mix</h2>
          <div className="pp-card py-0">
            <div className="ps-row ps-row--mix">
              {TYPES.map((t) => (
                <span key={t} className="ps-mix">
                  <b>{mix[t]}</b>
                  <TypeTag type={t} />
                </span>
              ))}
            </div>
            <div className="ps-row">
              <span className="ps-row__text">
                <span className="ps-row__label">{describeMix(s.perWeek)}</span>
                <span className="ps-row__hint">The mix follows pins per week.</span>
              </span>
            </div>
            <div className="ps-row">
              <span className="ps-row__text">
                <span className="ps-row__label">Shift toward what gets clicks</span>
                <span className="ps-row__hint">
                  Waits until every type has 20+ clicks over 8 weeks
                </span>
              </span>
              <Switch
                checked={s.shift}
                onChange={(v) => proto.settings({ shift: v })}
                label="Shift toward what gets clicks"
              />
            </div>
          </div>
        </section>
        <section className="pp-section">
          <h2 className="pp-section__title">AI scenes</h2>
          <div className="pp-card">
            <div className="ps-sec__head">
              <span className="ps-row__label">{s.sceneBudget} a month</span>
              <Stepper
                value={s.sceneBudget}
                label="AI scenes a month"
                onChange={(v) => proto.settings({ sceneBudget: v })}
              />
            </div>
            <div
              className="ps-meter"
              role="meter"
              aria-valuenow={s.scenesUsed}
              aria-valuemax={s.sceneBudget}
              aria-label="AI scenes used"
            >
              <span
                style={{
                  width: `${Math.min(100, (s.scenesUsed / Math.max(1, s.sceneBudget)) * 100)}%`,
                }}
              />
            </div>
            <p className="pp-note">
              {s.scenesUsed} used in December, {left} left. Model shots and flat lays, new or
              changed, each use one. Resets January 1.
            </p>
          </div>
        </section>
        <Link className="ps-link" to="/pinterest/settings/boards">
          Boards and holidays
          <CaretRightIcon aria-hidden="true" />
        </Link>
      </div>
    </WithBar>
  );
}

const HOLIDAYS = [
  "None, all year",
  "New Year's Eve",
  "Valentine's Day",
  "Black History Month",
  "St. Patrick's Day",
  "Halloween",
  "Christmas",
];

export function PinterestBoardsPage() {
  const { boards } = useProto();
  return (
    <WithBar>
      <PageHead
        crumbs={[
          { label: "Pinterest", to: "/pinterest" },
          { label: "Settings", to: "/pinterest/settings" },
        ]}
        title="Boards and holidays"
        meta="Seasonal sections get pinned first, inside their window."
      />
      <div className="pp-boards">
        {boards.map((s) => (
          <section key={s.section} className="ps-sec" aria-label={s.section}>
            <div className="ps-sec__head">
              <span className="ps-sec__name">{s.section}</span>
              <span className="pp-note">{s.listings} listings</span>
            </div>
            <label className="ps-field">
              Board name
              <input
                className="input"
                type="text"
                value={s.board}
                onChange={(e) => proto.board(s.section, { board: e.target.value })}
              />
            </label>
            <label className="ps-field">
              <span className="flex justify-between">
                Holiday
                <span className="ps-ai">
                  <SparkleIcon weight="fill" aria-hidden="true" />
                  Picked by AI
                </span>
              </span>
              <select
                className="input"
                value={s.holiday}
                onChange={(e) => proto.board(s.section, { holiday: e.target.value })}
              >
                {HOLIDAYS.map((h) => (
                  <option key={h}>{h}</option>
                ))}
              </select>
            </label>
            {s.window && <p className="pp-note">Pinned first from {s.window}</p>}
            {s.note && <p className="pp-note pp-note--warn">{s.note}, so nothing to pin yet.</p>}
          </section>
        ))}
      </div>
    </WithBar>
  );
}

/* ——— /pinterest/results ——— */

const sumClicks = (bars: Bar[], t: PinType) => bars.reduce((n, b) => n + b.clicks[t], 0);
const sumPins = (bars: Bar[], t: PinType) => bars.reduce((n, b) => n + b.pins[t], 0);

function ClicksChart({ bars, range }: { bars: Bar[]; range: Range }) {
  const totals = bars.map((b) => TYPES.reduce((n, t) => n + b.clicks[t], 0));
  const max = Math.max(...totals, 1);
  return (
    <figure
      className={bars.length > 8 ? "pp-chart pp-chart--dense" : "pp-chart"}
      aria-label={`Clicks to Etsy by type, ${RANGE_LABEL[range].toLowerCase()}`}
    >
      <div className="pp-chart__legend">
        {TYPES.map((t) => (
          <span key={t}>
            <i className={`pp-chart__key pp-chart__key--${t}`} />
            {TYPE_LABEL[t]}
          </span>
        ))}
      </div>
      <div className="pp-chart__bars">
        {bars.map((bar, i) => (
          <div
            key={bar.label}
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
    </figure>
  );
}

export function PinterestResultsPage() {
  const { settings } = useProto();
  const [range, setRange] = useState<Range>("3m");
  const { bars, span, unit } = RESULTS[range];
  const clicks = TYPES.reduce((n, t) => n + sumClicks(bars, t), 0);
  const posted = TYPES.reduce((n, t) => n + sumPins(bars, t), 0);
  const perPin = (t: PinType) => sumClicks(bars, t) / Math.max(1, sumPins(bars, t));
  const best = Math.max(...TYPES.map(perPin), 0.01);
  const video8 = sumClicks(DECISION_BARS, "video");
  const mix = mixFor(settings.perWeek);
  const mixWords = [
    `${mix.app} app-made`,
    `${mix.scene} AI scene${mix.scene === 1 ? "" : "s"}`,
    mix.video > 0 && `${mix.video} video`,
    mix.video === 0 && mix.videoEveryOther && "a video every other week",
  ].filter(Boolean);
  return (
    <WithBar>
      <PinterestHead tab="results" meta={`${RANGE_LABEL[range]}, ${span}`} />
      <Segmented
        label="Time range"
        soft
        className="pp-range"
        value={range}
        options={RANGES.map((r) => ({ value: r, label: RANGE_SHORT[r] }))}
        onChange={setRange}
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
      <div className="pp-results">
        <section className="pp-section">
          <h2 className="pp-section__title">Clicks to Etsy by type · {RANGE_LABEL[range]}</h2>
          <p className="pp-note mb-2">One bar a {unit}.</p>
          <ClicksChart bars={bars} range={range} />
        </section>
        <section className="pp-section">
          <h2 className="pp-section__title">Which type wins · {RANGE_SHORT[range]}</h2>
          <div className="pp-card ps-race">
            {TYPES.map((t) => (
              <div key={t} className="ps-race__row">
                <TypeTag type={t} />
                <div className="ps-meter is-done">
                  <span style={{ width: `${(perPin(t) / best) * 100}%` }} />
                </div>
                <span className="ps-race__num">{perPin(t).toFixed(1)}/pin</span>
              </div>
            ))}
            <p className="pp-note">
              The weekly mix only looks at the last 8 weeks, whatever range is shown. There, video
              has {video8} of the {SAMPLE_GOAL} clicks it needs, so the mix stays{" "}
              {mixWords.join(", ")}.
            </p>
          </div>
        </section>
      </div>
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
    </WithBar>
  );
}

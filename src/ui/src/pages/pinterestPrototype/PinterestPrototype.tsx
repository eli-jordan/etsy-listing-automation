// PROTOTYPE (throwaway): the Pinterest pin review's routes. `/pinterest` is direction A (week
// list) on a desktop and the week page on a phone, whose review is direction B (the swipe deck
// at /pinterest/review). Settings and Results serve both. All data is fake and in memory
// (store.ts); nothing calls the server or Pinterest. See ./README.md.
import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/csr/ArrowCounterClockwise";
import { CaretRightIcon } from "@phosphor-icons/react/dist/csr/CaretRight";
import { ChartBarIcon } from "@phosphor-icons/react/dist/csr/ChartBar";
import { GearIcon } from "@phosphor-icons/react/dist/csr/Gear";
import { SparkleIcon } from "@phosphor-icons/react/dist/csr/Sparkle";
import type { ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { PageHead } from "../../components/ui/PageHead";
import { Switch } from "../../components/ui/Switch";
import { useIsPhone } from "../../phone/usePhone";
import {
  CLICKS,
  FAILED_REASON,
  type PinType,
  REPLACEMENTS,
  SAMPLE_GOAL,
  TOP_PINS,
  TOTALS,
  TYPE_LABEL,
  WEEK,
  WEEKS,
} from "./data";
import { DesktopWeek } from "./DesktopWeek";
import { PhoneDeck, useBackCrumb } from "./PhoneDeck";
import { PinImage, PrototypeBar, StatusTag, Stepper, TypeTag } from "./pieces";
import { counts, longDay, proto, useProto } from "./store";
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

/* ——— /pinterest ——— */

function PhoneWeek() {
  const state = useProto();
  const { pins, phase } = state;
  const c = counts(pins);
  const failed = pins.filter((p) => p.status === "failed");
  const skipped = pins.filter((p) => p.status === "skipped");
  const more = (
    <>
      <Link className="btn-quiet action-link" to="/pinterest/results">
        <ChartBarIcon aria-hidden="true" />
        Results
      </Link>
      <Link className="btn-quiet action-link" to="/pinterest/settings">
        <GearIcon aria-hidden="true" />
        Settings
      </Link>
    </>
  );
  if (phase === "review") {
    return (
      <div>
        <PageHead title="Pinterest" moreTitle="Pinterest" more={more} />
        <Link className="pp-ready" to="/pinterest/review">
          <span className="pp-ready__fan" aria-hidden="true">
            {pins.slice(0, 4).map((p) => (
              <PinImage key={p.id} pin={p} badge={false} />
            ))}
          </span>
          <span>
            <b className="block text-base">
              {c.pending === 7
                ? "Next week's 7 pins are ready"
                : `${c.pending} of next week's pins to review`}
            </b>
            <span className="pp-note">
              Mon Dec 28 to Sun Jan 3, 8 pm ET. Nothing posts until you approve it.
            </span>
          </span>
          <CaretRightIcon aria-hidden="true" className="flex-none" />
        </Link>
        <section className="pp-section mt-6">
          <h2 className="pp-label">Next week</h2>
          <WeekStrip />
        </section>
      </div>
    );
  }
  return (
    <div>
      <PageHead title="This week's pins" moreTitle="Pinterest" more={more} />
      <p className="pp-head__meta -mt-2 mb-4">
        {WEEK} · {c.posted} posted · {c.scheduled} to come
      </p>
      <section className="pp-section">
        <h2 className="pp-label">Needs you</h2>
        {failed.length === 0 && skipped.length === 0 && (
          <p className="pp-note">Nothing. Every pin is scheduled; they post at 8 pm ET.</p>
        )}
        <div className="grid gap-2">
          {failed.map((p) => (
            <div key={p.id} className="pb-need">
              <PinImage pin={p} badge={false} />
              <div className="grid content-start gap-[6px]">
                <StatusTag status="failed" />
                <b className="text-md">
                  {p.day} {p.date} · {p.listing}
                </b>
                <span className="pp-note pp-note--danger">{FAILED_REASON}</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => proto.retry(p.id)}
                  >
                    <ArrowCounterClockwiseIcon weight="bold" aria-hidden="true" />
                    Retry tonight
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => proto.skip(p.id)}
                  >
                    Skip
                  </button>
                </div>
              </div>
            </div>
          ))}
          {skipped.map((p) => (
            <div key={p.id} className="pb-need pb-need--quiet">
              <div className="pb-tile__gap">{p.day}</div>
              <div className="grid content-start gap-[6px]">
                <b className="text-md">No pin on {longDay(p.day)}</b>
                <span className="pp-note">You skipped {p.listing}.</span>
                <Link
                  className="btn btn-secondary justify-self-start"
                  to={`/pinterest/fill/${pins.indexOf(p)}`}
                >
                  Pull in a listing
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="pp-section">
        <h2 className="pp-label">The week</h2>
        <WeekStrip />
      </section>
      <section className="pp-section">
        <h2 className="pp-label">So far this week</h2>
        <div className="pb-sofar">
          <div>
            <b>{state.thursday ? "1,240" : "0"}</b>impressions
          </div>
          <div>
            <b>{state.thursday ? "23" : "0"}</b>saves
          </div>
          <div>
            <b>{state.thursday ? "6" : "0"}</b>clicks to Etsy
          </div>
        </div>
      </section>
      <p className="pp-note mb-3">Next week's deck arrives Saturday at 9 am.</p>
      <div className="pp-links">
        <Link className="btn btn-secondary" to="/pinterest/results">
          See results
        </Link>
        <Link className="btn btn-secondary" to="/pinterest/settings">
          Settings
        </Link>
      </div>
    </div>
  );
}

function WeekStrip() {
  const { pins } = useProto();
  return (
    <div className="pb-strip">
      {pins.map((p, i) => (
        <div key={p.id} className={p.status === "posted" ? "pb-tile is-dim" : "pb-tile"}>
          {p.status === "skipped" ? (
            <Link className="pb-tile__gap" to={`/pinterest/fill/${i}`}>
              Skipped · tap to fill
            </Link>
          ) : (
            <PinImage pin={p} badge={false} />
          )}
          <span className="pb-tile__day">
            {p.day} {p.date}
          </span>
          <StatusTag status={p.status} />
        </div>
      ))}
    </div>
  );
}

export function PinterestPage() {
  const isPhone = useIsPhone();
  return <WithBar>{isPhone ? <PhoneWeek /> : <DesktopWeek />}</WithBar>;
}

export function PinterestReviewPage() {
  const isPhone = useIsPhone();
  return <WithBar>{isPhone ? <PhoneDeck /> : <DesktopWeek />}</WithBar>;
}

/* ——— /pinterest/done ——— */

export function PinterestDonePage() {
  const { pins } = useProto();
  const navigate = useNavigate();
  const back = useBackCrumb();
  const c = counts(pins);
  const skipped = pins.find((p) => p.status === "skipped");
  const approved = c.scheduled + c.posted + c.failed;
  return (
    <WithBar>
      <PageHead
        className="pp-headless"
        crumbs={[back]}
        title={<h1 className="sr-only">Week approved</h1>}
      />
      <div className="pb-done">
        <div className="pb-done__fan" aria-hidden="true">
          {pins.map((p) =>
            p.status === "skipped" ? (
              <span key={p.id} className="is-gap">
                {p.day}
              </span>
            ) : (
              <PinImage key={p.id} pin={p} badge={false} />
            ),
          )}
        </div>
        <h2 className="pp-head__title">
          {approved} pin{approved === 1 ? "" : "s"} approved
        </h2>
        <p className="pp-head__meta">
          The first posts Monday, Dec 28 at 8 pm ET.
          {skipped ? ` ${longDay(skipped.day)} stays empty.` : ""}
        </p>
        {skipped && (
          <Link className="btn btn-secondary mt-3" to={`/pinterest/fill/${pins.indexOf(skipped)}`}>
            Pull in a listing for {longDay(skipped.day)}
          </Link>
        )}
        <button type="button" className="btn btn-primary" onClick={() => navigate("/pinterest")}>
          See the week
        </button>
      </div>
    </WithBar>
  );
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
  return (
    <div className="ios ios--wallpaper pp-lock">
      <div className="ios-lock__date">Saturday, December 26</div>
      <div className="ios-lock__clock">9:14</div>
      <div className="ios-lock__stack">
        <button
          type="button"
          className="ios-note"
          onClick={() => navigate("/pinterest/review", { state: { from: "dashboard" } })}
        >
          <img className="ios-note__icon" src={appIcon} alt="" />
          <span className="ios-note__text">
            <span className="ios-note__top">
              <span className="ios-note__title">Next week's 7 pins are ready</span>
              <span className="ios-note__when">now</span>
            </span>
            <span className="ios-note__body">
              Mon Dec 28 to Sun Jan 3, 8 pm ET. Nothing posts until you approve it.
            </span>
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

export function PinterestSettingsPage() {
  const { settings: s } = useProto();
  const left = Math.max(0, s.sceneBudget - s.scenesUsed);
  const weekly = TYPES.reduce((n, t) => n + s.mix[t], 0);
  return (
    <WithBar>
      <PageHead crumbs={[{ label: "Pinterest", to: "/pinterest" }]} title="Pinterest settings" />
      <div className="pp-settings">
        <section className="pp-section">
          <h2 className="pp-section__title">Schedule</h2>
          <div className="pp-card py-0">
            <div className="ps-row">
              <span className="ps-row__text">
                <span className="ps-row__label">Pins per day</span>
                <span className="ps-row__hint">{s.perDay * 7} a week to review</span>
              </span>
              <Stepper
                value={s.perDay}
                min={1}
                max={3}
                label="pins per day"
                onChange={(v) => proto.settings({ perDay: v })}
              />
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
            {TYPES.map((t) => (
              <div key={t} className="ps-row">
                <TypeTag type={t} />
                <Stepper
                  value={s.mix[t]}
                  label={`${TYPE_LABEL[t]} pins`}
                  onChange={(v) => proto.settings({ mix: { ...s.mix, [t]: v } })}
                />
              </div>
            ))}
            <div className="ps-row">
              <span className="ps-row__text">
                <span className="ps-row__label">
                  {weekly === s.perDay * 7
                    ? "Adds up to the week"
                    : `${weekly} of ${s.perDay * 7} a week`}
                </span>
                <span className="ps-row__hint">The mix fills the week's slots</span>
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
              {s.scenesUsed} used in December, {left} left. New scenes and regenerations both count.
              Resets January 1.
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

const sum = (t: PinType) => CLICKS[t].reduce((a, b) => a + b, 0);
const PER_WEEK: Record<PinType, number> = { app: 4, scene: 2, video: 1 };

function ClicksChart() {
  const totals = WEEKS.map((_, i) => TYPES.reduce((n, t) => n + (CLICKS[t][i] ?? 0), 0));
  const max = Math.max(...totals, 1);
  return (
    <figure className="pp-chart" aria-label="Clicks to Etsy by type, last 8 weeks">
      <div className="pp-chart__legend">
        {TYPES.map((t) => (
          <span key={t}>
            <i className={`pp-chart__key pp-chart__key--${t}`} />
            {TYPE_LABEL[t]}
          </span>
        ))}
      </div>
      <div className="pp-chart__bars">
        {WEEKS.map((week, i) => (
          <div key={week} className="pp-chart__col" title={`${week}: ${totals[i]} clicks`}>
            <div
              className="pp-chart__stack"
              style={{ height: `${((totals[i] ?? 0) / max) * 100}%` }}
            >
              {[...TYPES].reverse().map((t) => (
                <span
                  key={t}
                  className={`pp-chart__seg pp-chart__seg--${t}`}
                  style={{ flexGrow: CLICKS[t][i] ?? 0 }}
                />
              ))}
            </div>
            <span className="pp-chart__x">{week}</span>
          </div>
        ))}
      </div>
    </figure>
  );
}

export function PinterestResultsPage() {
  return (
    <WithBar>
      <PageHead
        crumbs={[{ label: "Pinterest", to: "/pinterest" }]}
        title="Pin results"
        meta="Last 8 weeks, Nov 2 to Dec 27"
        actions={
          <Link className="btn btn-secondary phone:hidden" to="/pinterest/settings">
            Settings
          </Link>
        }
      />
      <div className="ps-tiles pp-results__tiles">
        <div className="ps-tile">
          <b>{TOTALS.clicks}</b>clicks to Etsy
        </div>
        <div className="ps-tile">
          <b>{TOTALS.impressions.toLocaleString("en-US")}</b>impressions
        </div>
        <div className="ps-tile">
          <b>{TOTALS.saves}</b>saves
        </div>
        <div className="ps-tile">
          <b>56</b>pins posted
        </div>
      </div>
      <div className="pp-results">
        <section className="pp-section">
          <h2 className="pp-section__title">Clicks to Etsy by type</h2>
          <ClicksChart />
        </section>
        <section className="pp-section">
          <h2 className="pp-section__title">Which type wins</h2>
          <div className="pp-card ps-race">
            {TYPES.map((t) => {
              const n = sum(t);
              return (
                <div key={t} className="ps-race__row">
                  <TypeTag type={t} />
                  <div className={n >= SAMPLE_GOAL ? "ps-meter is-done" : "ps-meter is-short"}>
                    <span style={{ width: `${Math.min(100, (n / SAMPLE_GOAL) * 100)}%` }} />
                  </div>
                  <span className="ps-race__num">{(n / (PER_WEEK[t] * 8)).toFixed(1)}/pin</span>
                </div>
              );
            })}
            <p className="pp-note">
              Video has {sum("video")} of the {SAMPLE_GOAL} clicks it needs. Until then the mix
              stays 4 app-made, 2 AI scenes, 1 video.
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

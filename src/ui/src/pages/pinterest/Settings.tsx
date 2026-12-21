// The Settings tab (interactions, *Settings*), lifted from the prototype's Settings page and
// Remake.tsx's `WhatToPin`, `PinTypes` and `AutoSwitch`: Schedule, Adjusted from clicks and AI
// scenes, each control saved as it changes.
import { MinusIcon } from "@phosphor-icons/react/dist/csr/Minus";
import { PlusIcon } from "@phosphor-icons/react/dist/csr/Plus";
import { Alert } from "../../components/ui/Alert";
import { LoadingLine } from "../../components/ui/EmptyState";
import { ErrorText } from "../../components/ui/ErrorText";
import { Switch } from "../../components/ui/Switch";
import { loadFailure, useData } from "../../shell/query";
import { TypeChip } from "./pieces";
import {
  daysLine,
  type PinterestSettings,
  pinsByDay,
  type Schedule,
  settingsQuery,
  useSettingsSave,
  WEEK,
} from "./pinSettings";
import { SplitBar } from "./SplitBar";
import { MONTHS } from "./occasions";

type Save = ReturnType<typeof useSettingsSave>["save"];

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function Stepper({
  value,
  label,
  onStep,
  min = 0,
  max = 99,
}: {
  value: number;
  label: string;
  /** -1 or +1, applied to the value as it shows when the save is made. */
  onStep: (by: number) => void;
  min?: number;
  max?: number;
}) {
  const button = "phone:h-[44px] phone:w-[44px]";
  return (
    <span className="ps-stepper" role="group" aria-label={label}>
      <button
        type="button"
        className={button}
        aria-label={`Fewer ${label}`}
        disabled={value <= min}
        onClick={() => onStep(-1)}
      >
        <MinusIcon weight="bold" aria-hidden="true" />
      </button>
      <output>{value}</output>
      <button
        type="button"
        className={button}
        aria-label={`More ${label}`}
        disabled={value >= max}
        onClick={() => onStep(1)}
      >
        <PlusIcon weight="bold" aria-hidden="true" />
      </button>
    </span>
  );
}

/* ——— Schedule ——— */

/** A day's mark: no pin, one, or two. */
const DAY_MARK = ["–", "✓", "×2"];

function PostingDays({ schedule, save }: { schedule: Schedule; save: Save }) {
  const count = pinsByDay(schedule);
  return (
    <div className="ps-days" role="group" aria-label="Posting days">
      {WEEK.map((d) => {
        const on = schedule.days.includes(d.id);
        // At least one posting day: the last can't be dropped.
        const last = on && schedule.days.length === 1;
        return (
          <button
            key={d.id}
            type="button"
            className={on ? "pp-daychip is-on" : "pp-daychip"}
            aria-pressed={on}
            disabled={last}
            onClick={() =>
              void save("schedule", (now) => {
                const was = now.days.includes(d.id);
                return {
                  days: WEEK.map((w) => w.id).filter((w) =>
                    w === d.id ? !was : now.days.includes(w),
                  ),
                };
              })
            }
          >
            {d.short}
            <b>{DAY_MARK[Math.min(2, count[d.id])]}</b>
          </button>
        );
      })}
    </div>
  );
}

const PREPARE: { value: Schedule["prepare"]; label: string }[] = [
  { value: "sat-09:00", label: "Sat, 9:00 am" },
  { value: "sun-09:00", label: "Sun, 9:00 am" },
  { value: "fri-18:00", label: "Fri, 6:00 pm" },
];

const POST_AT: { value: Schedule["post_at"]; label: string }[] = [
  { value: "20:00", label: "8:00 pm ET" },
  { value: "12:00", label: "12:00 pm ET" },
  { value: "09:00", label: "9:00 am ET" },
];

/** The new posting time with the second pin's, which can't be the same (a slot is one
 * time): on a clash the second pin takes the old posting time. Both go in one save, so a
 * change to noon, the second pin's default, is never refused. */
function postAt(schedule: Schedule, post_at: Schedule["post_at"]) {
  const second_pin_at =
    schedule.second_pin_at === post_at ? schedule.post_at : schedule.second_pin_at;
  return { post_at, second_pin_at };
}

function ScheduleSection({ schedule, save }: { schedule: Schedule; save: Save }) {
  const change = (changes: Partial<Schedule>) => void save("schedule", () => changes);
  return (
    <section className="pp-section">
      <h2 className="pp-section__title">Schedule</h2>
      <div className="pp-card py-0">
        <div className="ps-row">
          <span className="ps-row__text">
            <span className="ps-row__label">Pins per week</span>
            <span className="ps-row__hint">{daysLine(schedule)}</span>
          </span>
          <Stepper
            value={schedule.pins_per_week}
            min={1}
            max={14}
            label="pins per week"
            onStep={(by) =>
              void save("schedule", (now) => ({
                pins_per_week: clamp(now.pins_per_week + by, 1, 14),
              }))
            }
          />
        </div>
        <div className="ps-row ps-row--stack">
          <span className="ps-row__text">
            <span className="ps-row__label">Posting days</span>
            <span className="ps-row__hint">
              Tap a day to add or drop it. Above 7 a week, some days get a second pin at noon.
            </span>
          </span>
          <PostingDays schedule={schedule} save={save} />
        </div>
        <label className="ps-row">
          <span className="ps-row__text">
            <span className="ps-row__label">Prepare next week</span>
            <span className="ps-row__hint">A push tells you when it's ready</span>
          </span>
          <select
            className="input ps-select"
            value={schedule.prepare}
            onChange={(e) => change({ prepare: e.target.value as Schedule["prepare"] })}
          >
            {PREPARE.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="ps-row">
          <span className="ps-row__text">
            <span className="ps-row__label">Post at</span>
            <span className="ps-row__hint">US Eastern, when US pinners browse</span>
          </span>
          <select
            className="input ps-select"
            value={schedule.post_at}
            onChange={(e) =>
              void save("schedule", (now) => postAt(now, e.target.value as Schedule["post_at"]))
            }
          >
            {POST_AT.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>
    </section>
  );
}

/* ——— Adjusted from clicks ——— */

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

const REASONS = [
  { key: "seasonal", label: "Seasonal", color: "var(--color-accent-600)" },
  { key: "new", label: "New", color: "var(--color-accent-2-600)" },
  { key: "best", label: "Best sellers", color: "var(--color-neutral-600)" },
] as const;

/** The spec's default split; the server always sends one, but its schema leaves it optional. */
const DEFAULT_SHARES = { seasonal: 60, new: 20, best: 20 };

/** While auto-adjust is on the bar shows its split and why, once a Monday read-back has
 * given one; before that, and with auto-adjust off, the hand-set shares. */
function WhatToPin({ settings, save }: { settings: PinterestSettings; save: Save }) {
  const { auto, shares: hand = DEFAULT_SHARES } = settings.balance;
  const automatic = auto ? settings.automatic : null;
  const shares = automatic?.shares ?? hand;
  return (
    <div className="pp-card pn-balance" role="group" aria-label="What to pin">
      <div className="ps-sec__head">
        <span className="ps-row__label">What to pin</span>
        <AutoSwitch
          on={auto}
          what="what to pin"
          onChange={(v) => void save("balance", () => ({ auto: v }))}
        />
      </div>
      <SplitBar
        name="What to pin"
        labels={REASONS.map((r) => r.label)}
        colors={REASONS.map((r) => r.color)}
        shares={REASONS.map((r) => shares[r.key])}
        locked={auto}
        onChange={([seasonal = 0, fresh = 0, best = 0]) => {
          const next = { seasonal, new: fresh, best };
          void save("balance", () => ({ shares: next }));
        }}
      />
      <p className="pp-note">{balanceNote(auto, automatic)}</p>
    </div>
  );
}

function balanceNote(auto: boolean, automatic: PinterestSettings["automatic"]): string {
  if (!auto) return "Drag the dividers to share out 100%; arrow keys move a focused divider.";
  if (automatic)
    return `${automatic.balance_reason}. Re-checked each Monday. Turn auto-adjust off to set it yourself.`;
  return (
    "Each Monday the split leans toward the reasons whose pins earn more outbound clicks, once " +
    "there are 20 outbound clicks over the last 8 weeks; until then it stays as shown. Turn " +
    "auto-adjust off to set it yourself."
  );
}

function PinTypes({ settings, save }: { settings: PinterestSettings; save: Save }) {
  const { auto, scenes_per_week, videos_per_week } = settings.mix;
  const perWeek = settings.schedule.pins_per_week;
  const automatic = auto ? settings.automatic : null;
  const scenes = automatic?.scenes_per_week ?? Math.min(scenes_per_week, perWeek);
  const videos = automatic?.videos_per_week ?? Math.min(videos_per_week, perWeek - scenes);
  return (
    <div className="pp-card pn-balance" role="group" aria-label="Pin types">
      <div className="ps-sec__head">
        <span className="ps-row__label">Pin types</span>
        <AutoSwitch
          on={auto}
          what="pin types"
          onChange={(v) => void save("mix", () => ({ auto: v }))}
        />
      </div>
      <div className="ps-row--mix pn-mix">
        <span className="ps-mix">
          <b>{perWeek - scenes - videos}</b>
          <TypeChip pattern="mockup" />
        </span>
        <span className="ps-mix">
          <b>{scenes}</b>
          <TypeChip pattern="model" />
        </span>
        <span className="ps-mix">
          <b>{videos}</b>
          <TypeChip pattern="video" />
        </span>
      </div>
      {auto ? (
        <p className="pp-note">
          {automatic
            ? `${automatic.mix_reason}. Re-checked each Monday.`
            : "Each Monday the mix leans toward the type whose pins earn more outbound clicks, " +
              "once there are 20 over the last 8 weeks; until then it stays as shown."}
        </p>
      ) : (
        <>
          <div className="ps-sec__head">
            <span>AI scenes a week</span>
            <Stepper
              value={scenes}
              max={perWeek}
              label="AI scenes a week"
              onStep={(by) =>
                void save("mix", (now) => ({
                  scenes_per_week: clamp(Math.min(now.scenes_per_week, perWeek) + by, 0, perWeek),
                }))
              }
            />
          </div>
          <div className="ps-sec__head">
            <span>Videos a week</span>
            <Stepper
              value={videos}
              max={perWeek - scenes}
              label="videos a week"
              onStep={(by) =>
                void save("mix", (now) => ({
                  videos_per_week: clamp(
                    Math.min(now.videos_per_week, perWeek - scenes) + by,
                    0,
                    perWeek - scenes,
                  ),
                }))
              }
            />
          </div>
          <p className="pp-note">The rest are app-made pins.</p>
        </>
      )}
    </div>
  );
}

/* ——— AI scenes ——— */

/** The month's scenes used and left, from the server's count (technical design, *The scene
 * budget*): a remake on its way holds one, so it isn't left. */
function AiScenes({ settings, save }: { settings: PinterestSettings; save: Save }) {
  const budget = settings.scenes.monthly_budget;
  const { used, left, month } = settings.scene_use;
  const thisMonth = Number(month.slice(5, 7)) - 1;
  const next = MONTHS[(thisMonth + 1) % 12];
  return (
    <section className="pp-section">
      <h2 className="pp-section__title">AI scenes</h2>
      <div className="pp-card">
        <div className="ps-sec__head">
          <span className="ps-row__label">{budget} a month</span>
          <Stepper
            value={budget}
            max={500}
            label="AI scenes a month"
            onStep={(by) =>
              void save("scenes", (now) => ({
                monthly_budget: clamp(now.monthly_budget + by, 0, 500),
              }))
            }
          />
        </div>
        <div
          className="ps-meter"
          role="meter"
          aria-valuenow={used}
          aria-valuemin={0}
          aria-valuemax={budget}
          aria-label="AI scenes used"
        >
          <span style={{ width: `${Math.min(100, (used / Math.max(1, budget)) * 100)}%` }} />
        </div>
        <p className="pp-note">
          {`${used} used in ${MONTHS[thisMonth]}, ${left} left. Model shots and flat lays, new or changed, each use one. Resets ${next} 1.`}
        </p>
      </div>
    </section>
  );
}

export function SettingsTab() {
  const read = useData(settingsQuery);
  const { failure, save } = useSettingsSave();
  if (read.isPending) return <LoadingLine>Loading the Pinterest settings…</LoadingLine>;
  const failed = loadFailure(read);
  if (failed || !read.data) return <ErrorText>{failed}</ErrorText>;
  const settings = read.data;
  return (
    <div className="pp-settings">
      {failure && (
        <Alert tone="danger" className="mb-4">
          {failure}
        </Alert>
      )}
      <ScheduleSection schedule={settings.schedule} save={save} />
      <section className="pp-section">
        <h2 className="pp-section__title">Adjusted from clicks</h2>
        <div className="grid gap-3">
          <WhatToPin settings={settings} save={save} />
          <PinTypes settings={settings} save={save} />
        </div>
      </section>
      <AiScenes settings={settings} save={save} />
    </div>
  );
}

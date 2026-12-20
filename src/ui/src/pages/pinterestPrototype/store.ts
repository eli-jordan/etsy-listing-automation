// PROTOTYPE (throwaway): the Pinterest review's state, in memory only. Every action changes it
// and every page re-renders from it; a reload starts the week again.
import { useSyncExternalStore } from "react";
import {
  DAYS,
  defaultDays,
  describeDays,
  LIVE_PIN,
  MEDIA,
  type Media,
  type Reason,
  VALENTINE_KISS,
  mixFor,
  type Pattern,
  type Pin,
  PINS,
  type PinStatus,
  type PinType,
  POST_TIME,
  PRIORITY,
  SECOND_TIME,
  SECTIONS,
  type SectionRow,
  SETTINGS,
  WEEK,
} from "./data";
import {
  isActive,
  matchReason,
  type Occasion,
  SEED_OCCASIONS,
  SHOP_LISTINGS,
  windowOf,
} from "./occasions";

/** What "Change image" can do: two free and instant, two AI scenes made in Kittl. */
export type ImageChoice = "mockup" | "artwork" | "model" | "flatlay";

export type PinStats = { impressions: number; saves: number; clicks: number };

export type ProtoPin = Pin & {
  /** Where the slot sits in the week: 0 is Monday. */
  dayAt: number;
  /** Which mockup, AI scene and shirt colour is showing; -1 is none made yet. */
  mockupAt: number;
  modelAt: number;
  flatAt: number;
  colourAt: number;
  /** The colour field behind the art, for the artwork pattern. */
  bg: string | null;
  /** An AI scene being made. */
  busy: ImageChoice | null;
  /** Once posted: the pin's Pinterest page and its numbers so far. */
  url: string | null;
  stats: PinStats | null;
  /** The scene prompt an AI pin was last made with, when the seller edited it. */
  prompt?: ScenePrompt;
};

export type ScenePrompt = { setting: string; person: string; props: string; mood: string };

export interface SceneStyle {
  /** Added to every AI scene prompt. */
  shop: string;
  presets: { occasion: string; scene: string }[];
  never: string[];
}

export type Phase = "review" | "week";

export interface Plan {
  /** Listing names pinned into the next batch (the Remake sheet). */
  include: string[];
  /** Listing or section names kept out. */
  leaveOut: string[];
  /** Seasonal, new and best sellers, as shares of 100, when set by hand. */
  balance: Record<Reason, number>;
  /** Settings' "Adjust from clicks" for what to pin: on uses AUTO_BALANCE. */
  balanceAuto: boolean;
  note: string;
}

/** What clicks have moved the balance to (fake). */
export const AUTO_BALANCE: Record<Reason, number> = { seasonal: 55, new: 25, best: 20 };
export const balanceOf = (plan: Plan) => (plan.balanceAuto ? AUTO_BALANCE : plan.balance);

const STYLE: SceneStyle = {
  shop: "Natural light, 35mm film look, true-to-life colours, no text in the frame.",
  presets: [
    { occasion: "New Year's Eve", scene: "Rooftop at midnight, city lights and bokeh" },
    { occasion: "Valentine's Day", scene: "Café with red decor, late afternoon light" },
    { occasion: "Black History Month", scene: "Sunlit city mural wall, warm tones" },
    { occasion: "Any other listing", scene: "Bright apartment, plants, neutral wall" },
  ],
  never: ["Text or logos in the scene", "Children", "Alcohol brand labels"],
};

const SECTION_OCCASION: Record<string, string> = {
  "New Years Eve": "New Year's Eve",
  "Valentine's Day": "Valentine's Day",
  "Black History Month": "Black History Month",
};

/** An AI scene's prompt from the occasion preset for the pin's section. */
export function promptFor(
  pin: Pick<ProtoPin, "section">,
  choice: "model" | "flatlay",
  style: SceneStyle,
): ScenePrompt {
  const occasion = SECTION_OCCASION[pin.section] ?? "Any other listing";
  const preset = style.presets.find((p) => p.occasion === occasion) ?? style.presets.at(-1);
  const scene = preset?.scene ?? "Bright apartment, plants, neutral wall";
  if (choice === "flatlay")
    return {
      setting: `Flat lay on a wooden table, styled for: ${scene.toLowerCase()}`,
      person: "None (flat lay)",
      props: occasion === "New Year's Eve" ? "Party hat, gold confetti" : "One small prop",
      mood: "Clean, tight crop",
    };
  return {
    setting: scene,
    person: "Woman in her 30s wearing the shirt, candid laugh",
    props: occasion === "New Year's Eve" ? "Champagne coupe, sparkler" : "Coffee cup",
    mood: "Warm, candid, festive",
  };
}

const PLAN: Plan = {
  include: [],
  leaveOut: [],
  balance: { seasonal: 60, new: 20, best: 20 },
  balanceAuto: true,
  note: "",
};

export interface ProtoState {
  phase: Phase;
  /** Fake time: the approved week as it stands on Thursday morning. */
  thursday: boolean;
  pins: ProtoPin[];
  settings: {
    perWeek: number;
    /** Pins per day, Monday first: 0, 1 or 2. */
    days: number[];
    batch: string;
    postAt: string;
    shift: boolean;
    sceneBudget: number;
    scenesUsed: number;
    /** The pin-type mix set by hand, when "Adjust from clicks" is off. */
    mixHand: { scene: number; video: number };
  };
  /** The year's occasions (This Year tab). */
  occasions: Occasion[];
  boards: SectionRow[];
  /** How the seller steers the next batch (the Plan tab). */
  plan: Plan;
  style: SceneStyle;
  /** "Remake batch" is working, and what the last remake changed. */
  remaking: boolean;
  remade: string | null;
  round: number;
  /** One line saying what the last action did, for the prototype bar. */
  last: string;
}

const LONG_DAY: Record<string, string> = {
  Mon: "Monday",
  Tue: "Tuesday",
  Wed: "Wednesday",
  Thu: "Thursday",
  Fri: "Friday",
  Sat: "Saturday",
  Sun: "Sunday",
};
export const longDay = (day: string) => LONG_DAY[day] ?? day;

export type Slot = { day: string; date: string; time: string; dayAt: number };

/** The week's slots for the posting days: a day with two pins posts at noon and at 8 pm. */
export function slotsFor(days: number[]): Slot[] {
  return DAYS.flatMap((d, i) => {
    const n = days[i] ?? 0;
    const slot = { ...d, dayAt: i };
    if (n === 0) return [];
    if (n === 1) return [{ ...slot, time: POST_TIME }];
    return [
      { ...slot, time: SECOND_TIME },
      { ...slot, time: POST_TIME },
    ];
  });
}

export const mediaOf = (pin: Pin): Media => MEDIA[pin.media] ?? (MEDIA.midnight as Media);

/** A seasonal NYE pin says how far New Years Eve is from the day it posts. */
function whyFor(pin: Pin, dayAt: number): string {
  if (pin.section !== "New Years Eve" || pin.reason !== "seasonal") return pin.why;
  const d = 3 - dayAt;
  if (d > 1) return `New Years Eve in ${d} days`;
  if (d === 1) return "New Years Eve tomorrow";
  if (d === 0) return "New Years Eve today";
  return "Still searched the first week of January";
}

const pickAt = (list: string[], i: number) => list[Math.max(0, i) % Math.max(1, list.length)];

/** The pin's picture for a pattern and the indexes it holds. */
function picture(pin: ProtoPin, pattern: Pattern): Pick<ProtoPin, "image" | "bg"> {
  const m = mediaOf(pin);
  const photo = (list: string[], i: number) => ({ image: pickAt(list, i) ?? pin.image, bg: null });
  switch (pattern) {
    case "mockup":
      return photo(m.mockups, pin.mockupAt);
    case "model":
      return photo(m.model, pin.modelAt);
    case "flatlay":
      return photo(m.flatlay, pin.flatAt);
    case "artwork":
      return { image: m.art, bg: m.colours[pin.colourAt % m.colours.length]?.hex ?? null };
    default:
      return { image: pin.image, bg: null };
  }
}

function toProto(pin: Pin, slot: Slot): ProtoPin {
  const m = mediaOf(pin);
  const base: ProtoPin = {
    ...pin,
    ...slot,
    why: whyFor(pin, slot.dayAt),
    titles: [...pin.titles],
    descriptions: [...pin.descriptions],
    mockupAt: Math.max(0, m.mockups.indexOf(pin.image)),
    modelAt: pin.pattern === "model" ? Math.max(0, m.model.indexOf(pin.image)) : -1,
    flatAt: pin.pattern === "flatlay" ? 0 : -1,
    colourAt: 0,
    bg: null,
    busy: null,
    url: null,
    stats: null,
  };
  return { ...base, ...picture(base, pin.pattern) };
}

/** A pin moved onto another type to fill the mix: an AI scene becomes a model shot, anything
 * else the listing's own mockup. */
function convert(pin: Pin, type: PinType): Pin {
  if (pin.type === type) return pin;
  const pattern: Pattern = type === "scene" ? "model" : "mockup";
  const m = MEDIA[pin.media];
  const image = (type === "scene" ? m?.model[0] : m?.mockups[0]) ?? pin.image;
  return { ...pin, type, pattern, image, slides: [] };
}

type Need = Record<PinType, number>;

/** The type still most needed, counted off. */
function takeType(need: Need): PinType {
  const t = (["video", "scene", "app"] as const).find((k) => need[k] > 0) ?? "app";
  need[t] -= 1;
  return t;
}

/** A listing's second pin of the week, in a pattern its first doesn't use. */
function secondPin(src: Pin, type: PinType): Pin {
  const pin = convert(src, type);
  const id = `${src.id}-2`;
  if (type === "scene")
    return { ...pin, id, pattern: "flatlay", image: MEDIA[src.media]?.flatlay[0] ?? pin.image };
  if (type === "video") return { ...pin, id, slides: [...(src.slides ?? [])].reverse() };
  return { ...pin, id, pattern: "artwork" };
}

const ORDER = [...PINS, LIVE_PIN].map((p) => p.id);
const POOL = PRIORITY.map((id) => [...PINS, LIVE_PIN].find((p) => p.id === id)).filter(
  (p): p is Pin => p !== undefined,
);

/** The best listings whose own pattern fits the mix, then others moved onto a needed type. */
function pickListings(n: number, need: Need, pool: Pin[]): Pin[] {
  const picked: Pin[] = [];
  for (const p of pool) {
    if (picked.length < n && need[p.type] > 0) {
      picked.push(p);
      need[p.type] -= 1;
    }
  }
  const rest = pool.filter((p) => !picked.includes(p) && p.type !== "video");
  for (const p of rest.slice(0, Math.max(0, n - picked.length)))
    picked.push(convert(p, takeType(need)));
  return picked.sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
}

/** Next week's pins for the posting days: the mix for the count, the best listings first, in
 * day order. Past eight a week a listing gets a second pin in another pattern. */
export function buildWeek(days: number[], pool: Pin[] = POOL): ProtoPin[] {
  const slots = slotsFor(days);
  const mix = mixFor(slots.length);
  const need: Need = { app: mix.app, scene: mix.scene, video: mix.video };
  const picked = pickListings(slots.length, need, pool);
  const from = pool.length > 0 ? pool : POOL;
  const extra = Array.from({ length: Math.max(0, slots.length - picked.length) }, (_, k) => {
    const type = takeType(need);
    return secondPin((type === "video" ? PINS[3] : from[k % from.length]) as Pin, type);
  });
  return [...picked, ...extra].map((p, i) => toProto(p, slots[i] as Slot));
}

function fresh(perWeek = SETTINGS.perWeek, days = defaultDays(perWeek)): ProtoState {
  return {
    phase: "review",
    thursday: false,
    pins: buildWeek(days),
    settings: {
      perWeek,
      days,
      batch: "sat",
      postAt: "20",
      shift: true,
      sceneBudget: SETTINGS.sceneBudget,
      scenesUsed: SETTINGS.scenesUsed,
      mixHand: { scene: 2, video: 1 },
    },
    occasions: SEED_OCCASIONS,
    boards: SECTIONS.map((s) => ({ ...s })),
    plan: PLAN,
    style: STYLE,
    remaking: false,
    remade: null,
    round: 0,
    last: `Fresh week: ${perWeek} pins to review`,
  };
}

let state = fresh();
const listeners = new Set<() => void>();

function set(next: ProtoState) {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useProto(): ProtoState {
  return useSyncExternalStore(subscribe, () => state);
}

export const counts = (pins: ProtoPin[]) => {
  const n = (s: PinStatus) => pins.filter((p) => p.status === s).length;
  return {
    total: pins.length,
    pending: n("pending"),
    approved: n("approved"),
    skipped: n("skipped"),
    scheduled: n("scheduled"),
    posted: n("posted"),
    failed: n("failed"),
  };
};

/** Approved pins are handed to Pinterest: they become scheduled. */
function schedule(next: ProtoState): ProtoState {
  return {
    ...next,
    phase: "week",
    pins: next.pins.map((p) => (p.status === "approved" ? { ...p, status: "scheduled" } : p)),
  };
}

/** On a desktop the week is handed over once nothing is left to review. The phone deck holds
 * it until the seller taps Schedule, so the last decision can still be swiped back to. */
function settle(next: ProtoState, hold = false): ProtoState {
  if (hold || next.phase !== "review" || next.pins.some((p) => p.status === "pending")) return next;
  return schedule(next);
}

function patchPin(id: string, patch: Partial<ProtoPin>, last: string, hold = false) {
  set(
    settle(
      {
        ...state,
        pins: state.pins.map((p) => (p.id === id ? { ...p, ...patch } : p)),
        last,
      },
      hold,
    ),
  );
}

const pinById = (id: string) => state.pins.find((p) => p.id === id);
const label = (id: string) => {
  const pin = pinById(id);
  return pin ? `${pin.day} ${pin.listing}` : id;
};

/** "Next week's 3 pins are ready" and the days they post, for the push, the dashboard card
 * and the phone's week page. */
export function readyCopy(pins: ProtoPin[], days: number[]) {
  const c = counts(pins);
  const ready =
    c.total === 1 ? "Next week's pin is ready" : `Next week's ${c.total} pins are ready`;
  let title = `${c.pending} of next week's pins left to review`;
  if (c.pending === c.total) title = ready;
  else if (c.pending === 0) title = "Next week's pins are decided";
  return {
    title,
    body: `${describeDays(days)}, ${WEEK}, 8 pm ET. Nothing posts until you approve it.`,
  };
}

/** How many AI scenes are left this month. */
export const scenesLeft = (s: ProtoState["settings"]) => Math.max(0, s.sceneBudget - s.scenesUsed);

/** Another mockup photo, or the art on the next shirt colour: free and instant. */
function swapFree(pin: ProtoPin, choice: "mockup" | "artwork") {
  const m = mediaOf(pin);
  const again = pin.pattern === choice;
  const changed: ProtoPin = {
    ...pin,
    mockupAt: choice === "mockup" && again ? (pin.mockupAt + 1) % m.mockups.length : pin.mockupAt,
    colourAt: choice === "artwork" && again ? (pin.colourAt + 1) % m.colours.length : pin.colourAt,
    pattern: choice,
    type: "app",
    slides: [],
  };
  const colour = m.colours[changed.colourAt % m.colours.length]?.name ?? "";
  const last =
    choice === "mockup"
      ? `${label(pin.id)}: mockup photo ${changed.mockupAt + 1} of ${m.mockups.length}`
      : `${label(pin.id)}: artwork on ${colour}`;
  patchPin(pin.id, { ...changed, ...picture(changed, choice) }, last, true);
}

const SCENE_NAME = { model: "model shot", flatlay: "flat lay" } as const;

/** A new AI model shot or flat lay: a moment's wait, then the next one; uses an AI scene. */
function makeScene(pin: ProtoPin, choice: "model" | "flatlay", prompt?: ScenePrompt) {
  const id = pin.id;
  patchPin(id, { busy: choice }, `Making a new AI ${SCENE_NAME[choice]} for ${label(id)}…`, true);
  window.setTimeout(() => {
    const now = pinById(id);
    if (!now) return;
    const m = mediaOf(now);
    const count = Math.max(1, (choice === "model" ? m.model : m.flatlay).length);
    const changed: ProtoPin = {
      ...now,
      modelAt: choice === "model" ? (now.modelAt + 1) % count : now.modelAt,
      flatAt: choice === "flatlay" ? (now.flatAt + 1) % count : now.flatAt,
      pattern: choice,
      type: "scene",
      slides: [],
      busy: null,
      ...(prompt ? { prompt } : {}),
    };
    set({
      ...state,
      settings: { ...state.settings, scenesUsed: state.settings.scenesUsed + 1 },
      pins: state.pins.map((p) => (p.id === id ? { ...changed, ...picture(changed, choice) } : p)),
      last: `New AI ${SCENE_NAME[choice]} for ${label(id)} (1 AI scene used)`,
    });
  }, 1100);
}

const FAKE_STATS: PinStats[] = [
  { impressions: 412, saves: 9, clicks: 3 },
  { impressions: 288, saves: 6, clicks: 2 },
  { impressions: 171, saves: 4, clicks: 1 },
];

export const proto = {
  reset() {
    set({ ...fresh(state.settings.perWeek, state.settings.days), occasions: state.occasions });
  },
  approve(id: string, hold = false) {
    patchPin(
      id,
      { status: state.phase === "week" ? "scheduled" : "approved" },
      `Approved ${label(id)}`,
      hold,
    );
  },
  skip(id: string, hold = false) {
    patchPin(id, { status: "skipped" }, `Skipped ${label(id)}`, hold);
  },
  undo(id: string, hold = false) {
    patchPin(
      id,
      { status: state.phase === "week" ? "scheduled" : "pending" },
      `Undid ${label(id)}`,
      hold,
    );
  },
  approveRest(hold = false) {
    const left = state.pins.filter((p) => p.status === "pending").length;
    set(
      settle(
        {
          ...state,
          pins: state.pins.map((p) => (p.status === "pending" ? { ...p, status: "approved" } : p)),
          last: `Approved the other ${left}`,
        },
        hold,
      ),
    );
  },
  /** The phone deck's Schedule: every pin is decided, hand the approved ones over. */
  finish() {
    set({ ...schedule(state), last: "Scheduled the week" });
  },
  /** Put the pin on another board: an existing one, or a new one made when it posts. */
  setBoard(id: string, board: string, isNew: boolean) {
    patchPin(id, { board, newBoard: isNew }, `${label(id)}: board ${board}`, true);
  },
  pick(id: string, at: number) {
    patchPin(id, { pick: at }, `${label(id)}: wording ${at + 1}`, true);
  },
  editText(id: string, title: string, description: string) {
    const pin = pinById(id);
    if (!pin) return;
    const titles = pin.titles.map((t, i) => (i === pin.pick ? title : t));
    const descriptions = pin.descriptions.map((d, i) => (i === pin.pick ? description : d));
    patchPin(id, { titles, descriptions }, `Edited ${label(id)}'s text`, true);
  },
  /** Change image: a mockup or the art on a colour swaps at once; an AI scene takes a moment
   * (about a minute for real) and uses one of the month's AI scenes. */
  changeImage(id: string, choice: ImageChoice, prompt?: ScenePrompt) {
    const pin = pinById(id);
    if (!pin || pin.busy) return;
    if (choice === "mockup" || choice === "artwork") swapFree(pin, choice);
    else if (scenesLeft(state.settings) > 0) makeScene(pin, choice, prompt);
  },
  /** A video's other slides first: free, from the listing's photos. */
  newVideo(id: string) {
    const pin = pinById(id);
    if (!pin || pin.type !== "video") return;
    const all = [pin.image, ...(pin.slides ?? [])];
    const [first, ...rest] = [...all.slice(1), all[0] as string];
    patchPin(
      id,
      { image: first ?? pin.image, slides: rest },
      `New slide order for ${label(id)}`,
      true,
    );
  },
  /** Moves a pin to another slot; the pin there takes this one's day. */
  move(id: string, toSlot: number) {
    const from = state.pins.findIndex((p) => p.id === id);
    if (from < 0 || from === toSlot) return;
    const pins = [...state.pins];
    const a = pins[from];
    const b = pins[toSlot];
    if (!a || !b) return;
    const slotOf = (p: ProtoPin): Slot => ({
      day: p.day,
      date: p.date,
      time: p.time,
      dayAt: p.dayAt,
    });
    pins[from] = { ...b, ...slotOf(a), why: whyFor(b, a.dayAt) };
    pins[toSlot] = { ...a, ...slotOf(b), why: whyFor(a, b.dayAt) };
    set({
      ...state,
      pins,
      last: `Moved ${a.listing} to ${b.day}, ${b.listing} to ${a.day}`,
    });
  },
  /** The phone list's drag: the pin moves to another row and every pin takes its row's slot,
   * so the days follow the order. */
  reorder(from: number, to: number) {
    const slots = state.pins.map((p): Slot => ({
      day: p.day,
      date: p.date,
      time: p.time,
      dayAt: p.dayAt,
    }));
    const order = [...state.pins];
    const [moved] = order.splice(from, 1);
    if (!moved) return;
    order.splice(to, 0, moved);
    const pins = order.map((p, i) => {
      const slot = slots[i] as Slot;
      return { ...p, ...slot, why: whyFor(p, slot.dayAt) };
    });
    const at = pins[to];
    set({ ...state, pins, last: `Moved ${moved.listing} to ${at?.day ?? ""}` });
  },
  /** Fills a skipped slot with an app-made pin for the listing picked. */
  pullIn(slot: number, listing: string) {
    const old = state.pins[slot];
    if (!old) return;
    const pin: ProtoPin = {
      ...toProto(LIVE_PIN, { day: old.day, date: old.date, time: old.time, dayAt: old.dayAt }),
      id: `live-${slot}`,
      listing,
      status: state.phase === "week" ? "scheduled" : "pending",
    };
    const pins = state.pins.map((p, i) => (i === slot ? pin : p));
    set(settle({ ...state, pins, last: `Pulled ${listing} into ${old.day}` }, true));
  },
  retry(id: string) {
    patchPin(id, { status: "scheduled" }, `Retrying ${label(id)} tonight`);
  },
  /** Thursday morning: Mon–Wed have gone out, the last of them failed. */
  jumpToThursday() {
    const gone = state.pins.filter((p) => p.status === "scheduled" && p.dayAt < 3);
    const lastGone = gone.at(-1);
    let n = 0;
    const pins = state.pins.map((p): ProtoPin => {
      if (!gone.includes(p)) return p;
      if (p === lastGone && gone.length > 1) return { ...p, status: "failed" };
      const stats = FAKE_STATS[n % FAKE_STATS.length] ?? null;
      const url = `https://www.pinterest.com/pin/10952895719157507${39 + n}/`;
      n += 1;
      return { ...p, status: "posted", url, stats };
    });
    set({ ...state, phase: "week", thursday: true, pins, last: "Jumped to Thursday morning" });
  },
  settings(patch: Partial<ProtoState["settings"]>) {
    set({ ...state, settings: { ...state.settings, ...patch }, last: "Changed a setting" });
  },
  /** A new count or new days rebuild next week's review from scratch. */
  schedule(perWeek: number, days: number[]) {
    const next = fresh(perWeek, days);
    set({
      ...next,
      settings: { ...state.settings, perWeek, days },
      boards: state.boards,
      plan: state.plan,
      occasions: state.occasions,
      last: `Rebuilt next week: ${perWeek} pin${perWeek === 1 ? "" : "s"} to review`,
    });
  },
  style(patch: Partial<SceneStyle>) {
    set({ ...state, style: { ...state.style, ...patch }, last: "Changed the AI scene style" });
  },
  plan(patch: Partial<Plan>) {
    set({ ...state, plan: { ...state.plan, ...patch }, last: "Changed what to pin" });
  },
  saveOccasion(o: Occasion) {
    const known = state.occasions.some((x) => x.id === o.id);
    set({
      ...state,
      occasions: known
        ? state.occasions.map((x) => (x.id === o.id ? o : x))
        : [...state.occasions, o],
      last: `${known ? "Saved" : "Added"} ${o.name}`,
    });
  },
  deleteOccasion(id: string) {
    const o = state.occasions.find((x) => x.id === id);
    set({
      ...state,
      occasions: state.occasions.filter((x) => x.id !== id),
      last: `Deleted ${o?.name ?? id}`,
    });
  },
  /** "Remake batch with these settings": a second's work, then a new week from the plan. */
  remake() {
    if (state.remaking) return;
    set({ ...state, remaking: true, last: "Remaking the batch…" });
    window.setTimeout(() => {
      const before = new Set(state.pins.map((p) => `${p.listing}|${p.pattern}`));
      const round = state.round + 1;
      const pins = remadeWeek(state.settings.days, state.plan, state.occasions, round);
      const changed = pins.filter((p) => !before.has(`${p.listing}|${p.pattern}`)).length;
      const read = state.plan.note.trim() ? ` The agent read your note.` : "";
      set({
        ...state,
        phase: "review",
        thursday: false,
        pins,
        round,
        remaking: false,
        remade: `Batch remade: ${changed} of ${pins.length} pins changed.${read}`,
        last: "Remade the batch from the plan",
      });
    }, 1100);
  },
  board(section: string, patch: Partial<SectionRow>) {
    set({
      ...state,
      boards: state.boards.map((b) => (b.section === section ? { ...b, ...patch } : b)),
      last: `Changed ${section}'s board`,
    });
  },
};

/** The push opens the first pin still to review, or the list once none is left. */
export function firstToReview(pins: ProtoPin[]): string {
  const first = pins.find((p) => p.status === "pending");
  return first ? `/pinterest/pin/${first.id}` : "/pinterest";
}

/** Every listing the plan can pick from, with the section it sits in. */
export const LISTINGS = [...PINS, LIVE_PIN].map((p) => ({
  listing: p.listing,
  section: p.section,
  image: MEDIA[p.media]?.mockups[0] ?? p.image,
}));

/** The batch as the agent would read it: what is kept out, which active occasions lead, what
 * the seller asked for in the Remake sheet. */
function planPool(plan: Plan, occasions: Occasion[]): Pin[] {
  const note = plan.note.toLowerCase();
  const noGeek = /no (programmer|geek|devops|coding|tech)/.test(note);
  const active = occasions.filter((o) => isActive(windowOf(o)));
  const valentine = active.some((o) => o.id === "valentines") || note.includes("valentine");
  const nye = active.some((o) => o.id === "nye");
  const balance = balanceOf(plan);
  const out = new Set(plan.leaveOut);
  const leads = (p: Pin) => {
    const l = SHOP_LISTINGS.find((x) => x.listing === p.listing);
    return l ? active.filter((o) => matchReason(o, l) !== null).length : 0;
  };
  const kept = [...PINS, LIVE_PIN]
    .map((p) => (valentine && p.media === "midnight" ? { ...p, ...VALENTINE_KISS } : p))
    .filter((p) => !out.has(p.listing) && !out.has(p.section))
    .filter((p) => !(noGeek && p.section === "Geek Humor"));
  const score = (p: Pin) =>
    (plan.include.includes(p.listing) ? 1000 : 0) +
    balance[p.reason] +
    leads(p) * 30 +
    (valentine && p.section === "Valentine's Day" ? 80 : 0) -
    (!nye && p.section === "New Years Eve" && p.reason === "seasonal" ? 50 : 0);
  return kept
    .map((p, i) => ({ p, i }))
    .sort(
      (a, b) =>
        score(b.p) - score(a.p) || PRIORITY.indexOf(a.p.id) - PRIORITY.indexOf(b.p.id) || a.i - b.i,
    )
    .map(({ p }) => p);
}

function remadeWeek(days: number[], plan: Plan, occasions: Occasion[], round: number): ProtoPin[] {
  const pool = planPool(plan, occasions);
  return buildWeek(days, pool).map((p) => {
    const asked = plan.include.includes(p.listing);
    // Another photo than last time, so a remake visibly changes the week.
    const moved: ProtoPin =
      p.pattern === "mockup"
        ? { ...p, mockupAt: (p.mockupAt + round) % Math.max(1, mediaOf(p).mockups.length) }
        : p;
    return {
      ...moved,
      ...picture(moved, moved.pattern),
      why: asked ? `You asked for it · ${p.why}` : p.why,
    };
  });
}

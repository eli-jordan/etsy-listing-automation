// PROTOTYPE (throwaway): the Pinterest review's state, in memory only. Every action changes it
// and every page re-renders from it; a reload starts the week again.
import { useSyncExternalStore } from "react";
import {
  ALTERNATES,
  liveHat,
  PINS,
  type Pin,
  type PinStatus,
  type PinType,
  SECTIONS,
  type SectionRow,
  SETTINGS,
} from "./data";

export type ProtoPin = Pin & {
  images: string[];
  imageAt: number;
  withStrip: boolean;
  busy: boolean;
};

export type Phase = "review" | "week";

export interface ProtoState {
  phase: Phase;
  /** Fake time: the approved week as it stands on Thursday morning. */
  thursday: boolean;
  pins: ProtoPin[];
  settings: {
    perDay: number;
    batch: string;
    postAt: string;
    mix: Record<PinType, number>;
    shift: boolean;
    sceneBudget: number;
    scenesUsed: number;
  };
  boards: SectionRow[];
  /** One line saying what the last action did, for the prototype bar. */
  last: string;
}

/** The seven slots: a pin moved to another day takes that day's date. */
export const SLOTS = PINS.map((p) => ({ day: p.day, date: p.date }));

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

function fresh(): ProtoState {
  return {
    phase: "review",
    thursday: false,
    pins: PINS.map((p) => ({
      ...p,
      titles: [...p.titles],
      descriptions: [...p.descriptions],
      images: ALTERNATES[p.id] ?? [p.image],
      imageAt: 0,
      withStrip: false,
      busy: false,
    })),
    settings: {
      perDay: SETTINGS.perDay,
      batch: "sat",
      postAt: "20",
      mix: { app: 4, scene: 2, video: 1 },
      shift: true,
      sceneBudget: SETTINGS.sceneBudget,
      scenesUsed: SETTINGS.scenesUsed,
    },
    boards: SECTIONS.map((s) => ({ ...s })),
    last: "Fresh week: 7 pins to review",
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
    pending: n("pending"),
    approved: n("approved"),
    skipped: n("skipped"),
    scheduled: n("scheduled"),
    posted: n("posted"),
    failed: n("failed"),
  };
};

/** Once nothing is left to review the week is handed to Pinterest: approved pins are scheduled. */
function settle(next: ProtoState): ProtoState {
  if (next.phase !== "review" || next.pins.some((p) => p.status === "pending")) return next;
  return {
    ...next,
    phase: "week",
    pins: next.pins.map((p) => (p.status === "approved" ? { ...p, status: "scheduled" } : p)),
  };
}

function patchPin(id: string, patch: Partial<ProtoPin>, last: string) {
  set(
    settle({
      ...state,
      pins: state.pins.map((p) => (p.id === id ? { ...p, ...patch } : p)),
      last,
    }),
  );
}

const pinById = (id: string) => state.pins.find((p) => p.id === id);
const label = (id: string) => {
  const pin = pinById(id);
  return pin ? `${pin.day} ${pin.listing}` : id;
};

export const proto = {
  reset() {
    set(fresh());
  },
  approve(id: string) {
    patchPin(
      id,
      { status: state.phase === "week" ? "scheduled" : "approved" },
      `Approved ${label(id)}`,
    );
  },
  skip(id: string) {
    patchPin(id, { status: "skipped" }, `Skipped ${label(id)}`);
  },
  undo(id: string) {
    patchPin(id, { status: "pending" }, `Undid ${label(id)}`);
  },
  approveRest() {
    const left = state.pins.filter((p) => p.status === "pending").length;
    set(
      settle({
        ...state,
        pins: state.pins.map((p) => (p.status === "pending" ? { ...p, status: "approved" } : p)),
        last: `Approved the other ${left}`,
      }),
    );
  },
  pick(id: string, at: number) {
    patchPin(id, { pick: at }, `${label(id)}: wording ${at + 1}`);
  },
  editText(id: string, title: string, description: string) {
    const pin = pinById(id);
    if (!pin) return;
    const titles = pin.titles.map((t, i) => (i === pin.pick ? title : t));
    const descriptions = pin.descriptions.map((d, i) => (i === pin.pick ? description : d));
    patchPin(id, { titles, descriptions }, `Edited ${label(id)}'s text`);
  },
  setStrip(id: string, withStrip: boolean) {
    patchPin(id, { withStrip }, `${label(id)}: ${withStrip ? "with bottom line" : "photo only"}`);
  },
  /** A fake regeneration: a moment's wait, then the next image. A new AI scene uses the budget. */
  newImage(id: string) {
    const pin = pinById(id);
    if (!pin || pin.busy) return;
    patchPin(id, { busy: true }, `Making a new image for ${label(id)}…`);
    window.setTimeout(() => {
      const now = pinById(id);
      if (!now) return;
      const imageAt = (now.imageAt + 1) % now.images.length;
      const scenes = now.type === "scene" ? 1 : 0;
      set({
        ...state,
        settings: { ...state.settings, scenesUsed: state.settings.scenesUsed + scenes },
        pins: state.pins.map((p) =>
          p.id === id ? { ...p, busy: false, imageAt, image: p.images[imageAt] ?? p.image } : p,
        ),
        last: `New image for ${label(id)} (${imageAt + 1} of ${now.images.length})`,
      });
    }, 900);
  },
  /** Moves a pin to another slot; the pin there takes this one's day. */
  move(id: string, toSlot: number) {
    const from = state.pins.findIndex((p) => p.id === id);
    if (from < 0 || from === toSlot) return;
    const pins = [...state.pins];
    const a = pins[from];
    const b = pins[toSlot];
    const slotA = SLOTS[from];
    const slotB = SLOTS[toSlot];
    if (!a || !b || !slotA || !slotB) return;
    pins[from] = { ...b, ...slotA };
    pins[toSlot] = { ...a, ...slotB };
    set({
      ...state,
      pins,
      last: `Moved ${a.listing} to ${slotB.day}, ${b.listing} to ${slotA.day}`,
    });
  },
  /** Fills a skipped slot with an app-made pin for the listing picked. */
  pullIn(slot: number, listing: string) {
    const old = state.pins[slot];
    if (!old) return;
    const pin: ProtoPin = {
      ...old,
      id: `live-${slot}`,
      type: "app",
      image: liveHat,
      images: ALTERNATES.live ?? [liveHat],
      imageAt: 0,
      listing,
      listingTitle: `New Years Eve Shirt, ${listing} Tee`,
      section: "New Years Eve",
      reason: "seasonal",
      why: "New Years Eve · never pinned",
      board: "New Years Eve Shirts",
      strip: listing,
      titles: [
        `${listing}: New Years Eve Party Shirt`,
        `${listing} Tee for NYE 2027`,
        "Countdown Party Outfit Idea",
      ],
      descriptions: [
        `${listing} in bold neon, for the countdown and the party after it.`,
        "A New Years Eve tee that reads from across the room.",
        "Pair it with sequins or denim: the neon print pops on black.",
      ],
      pick: 0,
      status: state.phase === "week" ? "scheduled" : "pending",
      withStrip: false,
      busy: false,
    };
    const pins = state.pins.map((p, i) => (i === slot ? pin : p));
    set(settle({ ...state, pins, last: `Pulled ${listing} into ${old.day}` }));
  },
  retry(id: string) {
    patchPin(id, { status: "scheduled" }, `Retrying ${label(id)} tonight`);
  },
  jumpToThursday() {
    const pins = state.pins.map((p, i): ProtoPin => {
      if (p.status !== "scheduled") return p;
      if (i < 2) return { ...p, status: "posted" };
      if (i === 2) return { ...p, status: "failed" };
      return p;
    });
    set({ ...state, phase: "week", thursday: true, pins, last: "Jumped to Thursday morning" });
  },
  settings(patch: Partial<ProtoState["settings"]>) {
    set({ ...state, settings: { ...state.settings, ...patch }, last: "Changed a setting" });
  },
  board(section: string, patch: Partial<SectionRow>) {
    set({
      ...state,
      boards: state.boards.map((b) => (b.section === section ? { ...b, ...patch } : b)),
      last: `Changed ${section}'s board`,
    });
  },
};

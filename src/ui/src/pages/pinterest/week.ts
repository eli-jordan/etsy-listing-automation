// The pin week the Pinterest page reviews (technical design, *Review*): one query for the
// current week, the writes that answer with the changed pin or the whole week, and the words
// the page builds from them. Code says "pin week", never "batch" (plan, P8).
import { queryOptions } from "@tanstack/react-query";
import { createContext, useContext, useState } from "react";
import { client, dataOf, dataOrNull } from "../../api/client";
import type { components } from "../../api/schema";
import { queryClient, showAnswer } from "../../shell/query";

export type PinWeek = components["schemas"]["PinWeekView"];
export type WeekSlot = components["schemas"]["WeekSlot"];
export type Pin = components["schemas"]["ReviewPin"];
export type PinStatus = Pin["status"];
export type Pattern = Pin["pattern"];
export type PinChanges = components["schemas"]["PinChanges"];
export type ImageChange = components["schemas"]["ImageChange"];
export type RemakeRequest = components["schemas"]["RemakeRequest"];
export type ScenePrompt = components["schemas"]["ScenePrompt"];

/** How often a week with a render or a build still running is read again. */
const BUSY_POLL_MS = 1500;
/** A remake's scene takes Kittl a few minutes, so a week waiting only for one is read less
 * often. */
const REMAKE_POLL_MS = 5000;

const busy = (week: PinWeek | null | undefined) =>
  week != null &&
  (week.status === "building" || week.slots.some((s) => s.pin?.media.render === "pending"));

const remaking = (week: PinWeek | null | undefined) =>
  week != null && week.slots.some((s) => s.pin?.remaking != null);

/** The current week, or `null` before the first one is built. */
export const weekQuery = queryOptions({
  queryKey: ["pinterest", "week"],
  queryFn: () => dataOrNull(client.GET("/api/pinterest/weeks/current")),
  refetchInterval: (query) => {
    if (busy(query.state.data)) return BUSY_POLL_MS;
    return remaking(query.state.data) ? REMAKE_POLL_MS : false;
  },
  meta: { refresh: "page" },
});

export const optionsQuery = (pin: string) =>
  queryOptions({
    queryKey: ["pinterest", "options", pin],
    queryFn: () =>
      dataOf(client.GET("/api/pinterest/options/{pin}", { params: { path: { pin } } })),
  });

export const fillListingsQuery = (q: string) =>
  queryOptions({
    queryKey: ["pinterest", "listings", q],
    queryFn: () => dataOf(client.GET("/api/pinterest/listings", { params: { query: { q } } })),
  });

/** `week` with `pin` where its `slot_at` puts it now (nowhere once removed). */
export function withPin(week: PinWeek, pin: Pin): PinWeek {
  const at = pin.slot_at === null ? NaN : Date.parse(pin.slot_at);
  const slots = week.slots.map((slot) => {
    const here = Date.parse(slot.at) === at;
    if (here) return { ...slot, pin };
    return slot.pin?.id === pin.id ? { ...slot, pin: null } : slot;
  });
  return { ...week, slots, empty: slots.filter((s) => s.pin === null).length };
}

/** `week` with the row at `from` moved to `to` and every pin taking the slot its row lands
 * on, as the phone list's reorder shows it (interactions, *The week on a phone*). */
export function reordered(week: PinWeek, from: number, to: number): PinWeek {
  const pins = week.slots.map((s) => s.pin);
  const [picked] = pins.splice(from, 1);
  pins.splice(to, 0, picked ?? null);
  const slots = week.slots.map((slot, i) => {
    const pin = pins[i] ?? null;
    return { ...slot, pin: pin && { ...pin, slot_at: slot.at } };
  });
  return { ...week, slots };
}

const showWeek = (week: PinWeek) => showAnswer(weekQuery.queryKey, week);
const showPin = (pin: Pin) =>
  showAnswer<PinWeek | null>(weekQuery.queryKey, (week) => (week ? withPin(week, pin) : null));

/** The review's writes. Each shows the server's answer at once; a refusal shows as `failure`
 * and the week is read again. */
export function useWeekActions(week: PinWeek) {
  const [failure, setFailure] = useState("");
  const run = async <T>(call: () => Promise<T>, show: (answer: T) => void) => {
    setFailure("");
    try {
      show(await call());
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
      void queryClient.invalidateQueries({ queryKey: weekQuery.queryKey });
    }
  };
  const path = (pin: string) => ({ params: { path: { pin } } });
  const weekPath = { params: { path: { week: week.id } } };
  return {
    failure,
    edit: (pin: string, body: PinChanges) =>
      run(() => dataOf(client.PATCH("/api/pinterest/pins/{pin}", { ...path(pin), body })), showPin),
    move: (pin: string, slot: number) =>
      run(
        () =>
          dataOf(client.POST("/api/pinterest/pins/{pin}/move", { ...path(pin), body: { slot } })),
        showWeek,
      ),
    /** The phone's reorder: the pin steps one slot at a time to `to`, each step swapping it
     * with its neighbour, so the rows between shift by one. The server only swaps two slots
     * (`/move`), so the new order shows at once and the steps follow. */
    reorder: (from: number, to: number) => {
      const pin = week.slots[from]?.pin;
      if (!pin || from === to) return Promise.resolve();
      showWeek(reordered(week, from, to));
      const step = from < to ? 1 : -1;
      const steps = Array.from({ length: Math.abs(to - from) }, (_, i) => from + step * (i + 1));
      return run(async () => {
        let answer = week;
        for (const at of steps) {
          const slot = week.slots[at]?.slot ?? at + 1;
          answer = await dataOf(
            client.POST("/api/pinterest/pins/{pin}/move", { ...path(pin.id), body: { slot } }),
          );
        }
        return answer;
      }, showWeek);
    },
    changeImage: (pin: string, body: ImageChange) =>
      run(
        () => dataOf(client.POST("/api/pinterest/pins/{pin}/image", { ...path(pin), body })),
        showPin,
      ),
    /** A new AI scene: the agent remakes the pin; it shows Remaking… until the scene arrives. */
    remake: (pin: string, body: RemakeRequest) =>
      run(
        () => dataOf(client.POST("/api/pinterest/pins/{pin}/remake", { ...path(pin), body })),
        showPin,
      ),
    approveAll: () =>
      run(() => dataOf(client.POST("/api/pinterest/weeks/{week}/approve-all", weekPath)), showWeek),
    /** Try again on a pin that didn't post: approved again for the next upload. */
    retryPin: (pin: string) =>
      run(() => dataOf(client.POST("/api/pinterest/pins/{pin}/retry", path(pin))), showPin),
    /** The posting-needs-you banner's Try again: the app sends the turn on its next run. */
    retryWeek: () =>
      run(() => dataOf(client.POST("/api/pinterest/weeks/{week}/retry", weekPath)), showWeek),
    fill: (slot: number, listing: string) =>
      run(
        () =>
          dataOf(
            client.POST("/api/pinterest/weeks/{week}/fill", {
              ...weekPath,
              body: { slot, listing },
            }),
          ),
        showPin,
      ),
  };
}

export type WeekActions = ReturnType<typeof useWeekActions>;

/** The week on show and its writes, for every piece under the page. */
export const WeekContext = createContext<{ week: PinWeek; actions: WeekActions } | null>(null);

export function useWeek() {
  const found = useContext(WeekContext);
  if (found === null) throw new Error("a pin piece outside the week");
  return found;
}

/* ——— Words ——— */

const ZONE = "America/New_York";
const part = (at: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-US", { timeZone: ZONE, ...options }).format(new Date(at));

/** "Mon". */
export const weekday = (at: string) => part(at, { weekday: "short" });
/** "Monday". */
export const longWeekday = (at: string) => part(at, { weekday: "long" });
/** "Dec 28". */
export const monthDay = (at: string) => part(at, { month: "short", day: "numeric" });
/** "28". */
export const dayOfMonth = (at: string) => part(at, { day: "numeric" });
const clock = (at: string) =>
  part(at, { hour: "numeric", minute: "2-digit", hour12: true }).toLowerCase().replace(/\s/g, " ");
/** "8 pm", "8:30 pm". */
export const clockTime = (at: string) => clock(at).replace(":00", "");
/** "Mon Dec 28, 8:00 pm ET". */
export const postsAt = (at: string) => `${weekday(at)} ${monthDay(at)}, ${clock(at)} ET`;

/** The days part of the meta line: "Every day", or "Mon, Wed, Fri". */
function postingDays(slots: readonly WeekSlot[]): string {
  const days = [...new Set(slots.map((s) => weekday(s.at)))];
  return days.length === 7 ? "Every day" : days.join(", ");
}

/** The week's usual posting time: the one most slots share (a 10-a-week schedule's noon
 * second pins are the fewer). */
function usualTime(slots: readonly WeekSlot[]): string {
  const counts = new Map<string, number>();
  for (const s of slots) counts.set(clockTime(s.at), (counts.get(clockTime(s.at)) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
}

const DECIDED: readonly PinStatus[] = ["approved", "uploading", "scheduled", "posted"];

/** "Dec 28 – Jan 3 · Every day, 8 pm ET · 0 of 7 approved" (interactions, *Page head*). */
export function weekMeta(week: PinWeek): string {
  const monday = `${week.id}T12:00:00-05:00`;
  const sunday = new Date(Date.parse(monday) + 6 * 86_400_000).toISOString();
  const approved = week.slots.filter((s) => s.pin && DECIDED.includes(s.pin.status)).length;
  const when = `${postingDays(week.slots)}, ${usualTime(week.slots)} ET`;
  return `${monthDay(monday)} – ${monthDay(sunday)} · ${when} · ${approved} of ${week.slots.length} approved`;
}

/** An approved pin the check after its upload didn't find on Pinterest: "Didn't post". */
export const didntPost = (pin: Pin) => pin.status === "approved" && pin.error != null;

/** A plain mockup or slideshow is square, since the shop's mockups are already cropped for
 * Etsy; an AI scene or artwork alone is 2:3. */
export const squarePin = (pattern: Pattern) => pattern === "mockup" || pattern === "video";

/** What the pin's image is waiting for, in words: "Remaking…", "Rendering…", or nothing. */
export function imageBusy(pin: Pin): string | null {
  if (pin.remaking != null) return "Remaking…";
  return pin.media.render === "pending" ? "Rendering…" : null;
}

/** The pin's image is the one to approve: rendered, and no new scene on its way. */
export const canApprove = (pin: Pin) => pin.media.render === "done" && pin.remaking == null;

/** Pins Approve all would approve: waiting for review with their image done. */
export const approvable = (week: PinWeek) =>
  week.slots.filter((s) => s.pin?.status === "pending" && canApprove(s.pin)).length;

const PROMPT_LABELS: Record<string, keyof ScenePrompt> = {
  setting: "setting",
  person: "person",
  props: "props",
  mood: "mood",
};

/** A scene's prompt read back into Edit prompt's fields: the labelled lines the skill and the
 * app write ("Setting: …"); other text is taken as the setting. */
export function parsePrompt(text: string): Required<ScenePrompt> {
  const fields = { setting: "", person: "", props: "", mood: "" };
  const loose: string[] = [];
  for (const line of text.split("\n")) {
    const colon = line.indexOf(":");
    const key = colon > 0 ? PROMPT_LABELS[line.slice(0, colon).trim().toLowerCase()] : undefined;
    if (key) fields[key] = line.slice(colon + 1).trim();
    else if (line.trim()) loose.push(line.trim());
  }
  if (!fields.setting && loose.length > 0) fields.setting = loose.join(" ");
  return fields;
}

/** Pins waiting for review, whatever their image. */
export const toReview = (week: PinWeek) =>
  week.slots.filter((s) => s.pin?.status === "pending").length;

/** The first tab's name: the week waiting for review is next week's; a running one is this
 * week's (interactions, *Next week or This week*). */
export const weekTabLabel = (week: PinWeek | null | undefined) =>
  week && (week.status === "running" || week.status === "done") ? "This week" : "Next week";

export type Reason = "seasonal" | "best" | "new";

/** The reason the shortlist took the pin under: the first it has in the shortlist's order
 * (technical design, *The shortlist*); none for a listing the seller filled in by hand. */
export function reasonOf(pin: Pin): Reason | null {
  const { seasonal, units_sold, created_at } = pin.reasons;
  if (seasonal.length > 0) return "seasonal";
  if (units_sold > 0) return "best";
  return created_at ? "new" : null;
}

/** "in 3 days", "tomorrow", "today": from the pin's own day to the occasion's. */
function until(day: string, at: string | null): string {
  const pinDay =
    at === null
      ? day
      : new Intl.DateTimeFormat("en-CA", {
          timeZone: "America/New_York",
        }).format(new Date(at));
  const days = Math.round((Date.parse(day) - Date.parse(pinDay)) / 86_400_000);
  if (days > 1) return `in ${days} days`;
  if (days === 1) return "tomorrow";
  // Past its day (a whole month, or a pin late in the lead), it has been on since its start.
  return days === 0 ? "today" : "since " + monthDay(day + "T12:00:00-05:00");
}

/** Why the pin was picked: "Seasonal · New Years Eve in 3 days", each reason it has. */
export function whyLine(pin: Pin): string {
  const { seasonal, units_sold, created_at } = pin.reasons;
  const parts = seasonal.map((o) => `Seasonal · ${o.name} ${until(o.day, pin.slot_at)}`);
  if (units_sold > 0) parts.push(`Best seller · ${units_sold} sold in 90 days`);
  if (created_at) parts.push("New listing");
  return parts.length > 0 ? parts.join(", ") : "You picked it to fill the day";
}

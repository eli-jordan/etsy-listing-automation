// A pin week's writes, which answer with the changed pin or the whole week, and the weeks on show.
import { createContext, useContext, useState } from "react";
import { client, dataOf } from "../../api/client";
import { useNow } from "../../hooks/useNow";
import { queryClient, showAnswer } from "../../shell/query";
import {
  type ImageChange,
  type Pin,
  type PinChanges,
  type PinWeek,
  type RemakeRequest,
  weeksQuery,
} from "./week";
import { type WeekView, weekView } from "./weekPage";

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

const changeWeek = (id: string, change: (week: PinWeek) => PinWeek) =>
  showAnswer<PinWeek[]>(weeksQuery.queryKey, (weeks) =>
    (weeks ?? []).map((week) => (week.id === id ? change(week) : week)),
  );
const showWeek = (week: PinWeek) => changeWeek(week.id, () => week);
const showPin = (pin: Pin) => changeWeek(pin.week_id, (week) => withPin(week, pin));

/** One week's writes. Each shows the server's answer at once; a refusal shows as `failure` and
 * the weeks are read again. */
function weekActions(week: PinWeek, failure: string, setFailure: (failure: string) => void) {
  const run = async <T>(call: () => Promise<T>, show: (answer: T) => void) => {
    setFailure("");
    try {
      show(await call());
    } catch (error) {
      setFailure(error instanceof Error ? error.message : String(error));
      void queryClient.invalidateQueries({ queryKey: weeksQuery.queryKey });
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

export type WeekActions = ReturnType<typeof weekActions>;

/** A week on the page: how it is headed and folded, and its writes. */
export interface ShownWeek {
  week: PinWeek;
  view: WeekView;
  actions: WeekActions;
}

/** The page's weeks, the earliest first; a refusal shows on the week it was for. */
export function useShownWeeks(weeks: readonly PinWeek[]): ShownWeek[] {
  const now = useNow();
  const [failed, setFailed] = useState({ week: "", failure: "" });
  return weeks.map((week, i) => ({
    week,
    view: weekView(week, weeks[i + 1], now),
    actions: weekActions(week, failed.week === week.id ? failed.failure : "", (failure) =>
      setFailed({ week: week.id, failure }),
    ),
  }));
}

/** The week a piece belongs to and its writes, for every piece under the page. */
export const WeekContext = createContext<ShownWeek | null>(null);

export function useWeek() {
  const found = useContext(WeekContext);
  if (found === null) throw new Error("a pin piece outside the week");
  return found;
}

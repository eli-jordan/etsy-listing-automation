// The Pinterest settings in pinterest.yaml (interactions, *Settings*; spec, *Pins per week and
// posting time*): the one query, saves made as each control changes, and the days line.
import { queryOptions } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { client, dataOf } from "../../api/client";
import type { components } from "../../api/schema";
import { queryClient, showAnswer } from "../../shell/query";
import { refusedText } from "./occasions";

export type PinterestSettings = components["schemas"]["PinterestSettingsResponse"];
export type Schedule = components["schemas"]["ScheduleSettings"];
export type Weekday = Schedule["days"][number];
type Changes = components["schemas"]["PinterestSettingsChanges"];

export const settingsQuery = queryOptions({
  queryKey: ["pinterest", "settings"],
  queryFn: () => dataOf(client.GET("/api/pinterest/settings")),
  meta: { refresh: "page" },
});

type Section = "schedule" | "balance" | "mix" | "scenes";

/** Saves as each control changes: `change` reads the section as it shows now (so two quick
 * taps both count) and gives the keys to change; they show at once, and the saves go one
 * after another, each with the revision the last answered. A refusal shows as `failure` and
 * the settings are read again. */
export function useSettingsSave() {
  const [failure, setFailure] = useState("");
  const queue = useRef(Promise.resolve());
  const waiting = useRef(0);
  const key = settingsQuery.queryKey;
  const save = <K extends Section>(
    section: K,
    change: (current: PinterestSettings[K]) => Partial<PinterestSettings[K]>,
  ) => {
    const shown = queryClient.getQueryData<PinterestSettings>(key);
    if (!shown) return Promise.resolve();
    const keys = change(shown[section]);
    const changes: Changes = { [section]: keys };
    setFailure("");
    showAnswer<PinterestSettings>(key, { ...shown, [section]: { ...shown[section], ...keys } });
    waiting.current += 1;
    queue.current = queue.current.then(async () => {
      try {
        const revision = queryClient.getQueryData<PinterestSettings>(key)?.revision ?? "";
        const answer = await dataOf(
          client.PATCH("/api/pinterest/settings", {
            params: { header: { "if-match": revision } },
            body: changes,
          }),
        );
        // A later change already shows; take only the revision until its own answer.
        if (waiting.current > 1)
          showAnswer<PinterestSettings | undefined>(
            key,
            (s) => s && { ...s, revision: answer.revision },
          );
        else showAnswer(key, answer);
      } catch (error) {
        setFailure(refusedText(error));
        void queryClient.invalidateQueries({ queryKey: key });
      } finally {
        waiting.current -= 1;
      }
    });
    return queue.current;
  };
  return { failure, save };
}

export const WEEK: { id: Weekday; short: string }[] = [
  { id: "mon", short: "Mon" },
  { id: "tue", short: "Tue" },
  { id: "wed", short: "Wed" },
  { id: "thu", short: "Thu" },
  { id: "fri", short: "Fri" },
  { id: "sat", short: "Sat" },
  { id: "sun", short: "Sun" },
];

/** `count` of `days`, evenly apart from the first, as `core/pinterest/slots.py`'s `_spread`
 * picks them: 3 of 7 is Monday, Wednesday, Friday. */
const spread = (days: readonly Weekday[], count: number) =>
  Array.from({ length: count }, (_, i) => days[Math.floor((i * days.length) / count)]);

/** Pins each weekday gets: one on spread days, a second on some once there are more pins
 * than days (as `week_slots` lays them out). */
export function pinsByDay(schedule: Schedule): Record<Weekday, number> {
  const { days, pins_per_week: pins } = schedule;
  const first = Math.min(pins, days.length);
  const second = Math.min(pins - first, days.length);
  const count = Object.fromEntries(WEEK.map((d) => [d.id, 0])) as Record<Weekday, number>;
  for (const day of [...spread(days, first), ...spread(days, second)]) if (day) count[day] += 1;
  return count;
}

const list = (items: string[]) =>
  items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** "Every day", "Mon, Wed and Fri", "Every day, two on Mon and Thu". */
export function daysLine(schedule: Schedule): string {
  const count = pinsByDay(schedule);
  const on = WEEK.filter((d) => count[d.id] > 0).map((d) => d.short);
  const twice = WEEK.filter((d) => count[d.id] > 1).map((d) => d.short);
  const base = on.length === 7 ? "Every day" : list(on);
  return twice.length ? `${base}, two on ${list(twice)}` : base;
}

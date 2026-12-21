// This Year's occasions (interactions, *This Year*; spec, *This Year: occasions*): the one
// query, the writes that answer with the whole list, and the words a row shows. The server
// works out each occasion's next window; nothing here does date maths beyond placing it.
import { queryOptions } from "@tanstack/react-query";
import { useState } from "react";
import { ApiError, client, dataOf } from "../../api/client";
import type { components } from "../../api/schema";
import { queryClient, showAnswer } from "../../shell/query";

export type Occasions = components["schemas"]["OccasionsResponse"];
export type OccasionRow = components["schemas"]["OccasionRow"];
export type Occasion = components["schemas"]["Occasion"];
export type OccasionBody = components["schemas"]["OccasionBody"];
export type Rule = Occasion["rule"];
export type Weekday = components["schemas"]["NthWeekdayRule"]["weekday"];
export type OccasionListings = components["schemas"]["OccasionListings"];

export const occasionsQuery = queryOptions({
  queryKey: ["pinterest", "occasions"],
  queryFn: () => dataOf(client.GET("/api/pinterest/occasions")),
  meta: { refresh: "page" },
});

export const occasionListingsQuery = (id: string) =>
  queryOptions({
    queryKey: ["pinterest", "occasions", id, "listings"],
    queryFn: () =>
      dataOf(
        client.GET("/api/pinterest/occasions/{occasion_id}/listings", {
          params: { path: { occasion_id: id } },
        }),
      ),
  });

/** What a refused write says: the server's message, then each field it names. */
export function refusedText(error: unknown): string {
  if (!(error instanceof ApiError)) return error instanceof Error ? error.message : String(error);
  const fields = Object.entries(error.fieldErrors).map(([field, why]) => `${field}: ${why}`);
  return [error.message, ...fields].join(" ");
}

/** The writes. Each sends the revision the list was read at and shows the list the server
 * answers with; a refusal shows as `failure` and the list is read again. */
export function useOccasionActions() {
  const [failure, setFailure] = useState("");
  const revision = () => queryClient.getQueryData<Occasions>(occasionsQuery.queryKey)?.revision;
  const run = async (write: (ifMatch: string) => Promise<Occasions>): Promise<boolean> => {
    setFailure("");
    try {
      showAnswer(occasionsQuery.queryKey, await write(revision() ?? ""));
      void queryClient.invalidateQueries({ queryKey: ["pinterest", "occasions"], exact: false });
      return true;
    } catch (error) {
      setFailure(refusedText(error));
      void queryClient.invalidateQueries({ queryKey: occasionsQuery.queryKey });
      return false;
    }
  };
  const at = (id: string, ifMatch: string) => ({
    params: { path: { occasion_id: id }, header: { "if-match": ifMatch } },
  });
  return {
    failure,
    clear: () => setFailure(""),
    save: (id: string, body: OccasionBody) =>
      run((ifMatch) =>
        dataOf(client.PUT("/api/pinterest/occasions/{occasion_id}", { ...at(id, ifMatch), body })),
      ),
    remove: (id: string) =>
      run((ifMatch) =>
        dataOf(client.DELETE("/api/pinterest/occasions/{occasion_id}", at(id, ifMatch))),
      ),
  };
}

export type OccasionActions = ReturnType<typeof useOccasionActions>;

/** The body that saves `occasion` as it is. */
export const bodyOf = (occasion: Occasion): OccasionBody => {
  const { name, rule, lead_days, sections, keywords, always, never } = occasion;
  return { name, rule, lead_days, sections, keywords, always, never };
};

/** An id for a new occasion from its name, unlike any in `taken`: "Graduation" is
 * `graduation`, a second one `graduation-2` (the server takes lower-case slugs). */
export function newId(name: string, taken: readonly string[]): string {
  const words = name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const base = words.join("-") || "occasion";
  let id = base;
  let n = 1;
  while (taken.includes(id)) {
    n += 1;
    id = `${base}-${n}`;
  }
  return id;
}

/* ——— Words ——— */

export const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
export const WEEKDAYS: { id: Weekday; name: string }[] = [
  { id: "mon", name: "Monday" },
  { id: "tue", name: "Tuesday" },
  { id: "wed", name: "Wednesday" },
  { id: "thu", name: "Thursday" },
  { id: "fri", name: "Friday" },
  { id: "sat", name: "Saturday" },
  { id: "sun", name: "Sunday" },
];
export const NTH: Record<number, string> = {
  1: "1st",
  2: "2nd",
  3: "3rd",
  4: "4th",
  5: "5th",
  [-1]: "Last",
};

/** A `YYYY-MM-DD` day as a local date. */
export const localDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1);
};

const short = (day: string, year = false) =>
  localDay(day).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(year && { year: "numeric" }),
  });

/** "2nd Sunday in May", "Day after the 4th Thursday in November". */
function nthText(rule: Extract<Rule, { kind: "nth_weekday" }>): string {
  const weekday = WEEKDAYS.find((w) => w.id === rule.weekday)?.name ?? rule.weekday;
  const nth = `${NTH[rule.n] ?? rule.n} ${weekday} in ${MONTHS[rule.month - 1]}`;
  const off = rule.offset_days;
  if (off === 0) return nth;
  if (off === 1) return `Day after the ${nth.replace(/^Last/, "last")}`;
  if (off === -1) return `Day before the ${nth.replace(/^Last/, "last")}`;
  return `${Math.abs(off)} days ${off > 0 ? "after" : "before"} the ${nth}`;
}

/** The row's date: "Dec 25", "All of February · Feb 1 – Feb 28", "2nd Sunday in May · May 9,
 * 2027", "Easter Sunday · Mar 28, 2027". */
export function dateLine(row: OccasionRow): string {
  const { rule } = row.occasion;
  if (rule.kind === "fixed") return short(row.day);
  if (rule.kind === "month")
    return `All of ${MONTHS[rule.month - 1]} · ${short(row.first)} – ${short(row.day)}`;
  const named = rule.kind === "easter" ? "Easter Sunday" : nthText(rule);
  return `${named} · ${short(row.day, true)}`;
}

/** The phone row's date, short: "Dec 25", or "December" for a whole month. */
export const shortDate = (row: OccasionRow): string =>
  row.occasion.rule.kind === "month"
    ? (MONTHS[row.occasion.rule.month - 1] ?? short(row.day))
    : short(row.day);

export const matchCount = (n: number) => `${n} listing${n === 1 ? "" : "s"} match`;

/** Soonest first. The server sends them so; a list shown after a write keeps the order too. */
export const byDay = (rows: readonly OccasionRow[]) =>
  [...rows].sort((a, b) => a.day.localeCompare(b.day));

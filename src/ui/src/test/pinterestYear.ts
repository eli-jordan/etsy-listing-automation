import type { components } from "../api/schema";
import { refusal } from "./api";
import { fakeApi } from "./api";

type Row = components["schemas"]["OccasionRow"];
type Occasion = components["schemas"]["Occasion"];
type Settings = components["schemas"]["PinterestSettingsResponse"];

export function occasion(over: Partial<Occasion> & { id: string; name: string }): Occasion {
  return {
    rule: { kind: "fixed", month: 12, day: 25 },
    lead_days: 30,
    sections: [],
    keywords: [],
    always: [],
    never: [],
    ...over,
  };
}

export function row(
  o: Occasion,
  dates: { start: string; day: string; first?: string },
  over: Partial<Row> = {},
): Row {
  return {
    occasion: o,
    start: dates.start,
    first: dates.first ?? dates.day,
    day: dates.day,
    active: false,
    matches: 3,
    ...over,
  };
}

/** Christmas and New Year's Eve active on Dec 21 2026, then Valentine's and Mother's Day
 * in 2027: sent out of order, as a list after a write might be. */
export function yearRows(): Row[] {
  return [
    row(
      occasion({
        id: "valentines",
        name: "Valentine's Day",
        rule: { kind: "fixed", month: 2, day: 14 },
        lead_days: 45,
      }),
      { start: "2026-12-31", day: "2027-02-14" },
      { matches: 17 },
    ),
    row(
      occasion({
        id: "christmas",
        name: "Christmas",
        lead_days: 60,
        sections: ["Christmas"],
        keywords: ["xmas"],
      }),
      { start: "2026-10-26", day: "2026-12-25" },
      { active: true, matches: 35 },
    ),
    row(
      occasion({
        id: "mothers-day",
        name: "Mother's Day",
        rule: { kind: "nth_weekday", month: 5, weekday: "sun", n: 2, offset_days: 0 },
        lead_days: 45,
      }),
      { start: "2027-03-25", day: "2027-05-09" },
      { matches: 1 },
    ),
    row(
      occasion({
        id: "new-years-eve",
        name: "New Year's Eve",
        rule: { kind: "fixed", month: 12, day: 31 },
      }),
      { start: "2026-12-01", day: "2026-12-31" },
      { active: true, matches: 23 },
    ),
  ];
}

export const SECTIONS = ["Artistic", "Christmas", "New Years Eve"];

export function settings(over: Partial<Settings> = {}): Settings {
  return {
    revision: "s1",
    schedule: {
      pins_per_week: 7,
      days: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"],
      post_at: "20:00",
      second_pin_at: "12:00",
      prepare: "sat-09:00",
    },
    balance: { auto: true, shares: { seasonal: 60, new: 20, best: 20 } },
    mix: { auto: true, scenes_per_week: 2, videos_per_week: 1 },
    scenes: { monthly_budget: 15 },
    scene_use: { month: "2026-12", used: 0, left: 15, renews: "2027-01-01" },
    automatic: null,
    agent: { t3_project: null, provider: null, model: null, options: {}, timeout_minutes: 60 },
    posting: {
      pages_repo: "r",
      pages_url: "u",
      pages_clone: null,
      link_base: "l",
      account_time_zone: "America/New_York",
    },
    logo: "common-media/pinterest-logo.png",
    ...over,
  };
}

/** The fake server with no pin week yet, This Year's `rows` and the Pinterest settings. */
export function serveYear(rows: Row[] = yearRows()) {
  return fakeApi()
    .on("GET", "/api/pinterest/weeks/current", () => refusal(404, "No pin week yet"))
    .on("GET", "/api/pinterest/occasions", () => ({
      revision: "r1",
      occasions: rows,
      sections: SECTIONS,
    }))
    .on("GET", "/api/pinterest/settings", () => settings());
}

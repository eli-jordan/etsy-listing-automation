// PROTOTYPE (throwaway): the year's occasions (This Year tab). Each has a date (fixed, or a
// yearly rule such as "2nd Sunday in May"), a lead time, and how it matches listings: linked shop
// sections, keywords against titles and tags, and listings pinned in or kept out by hand. The
// counts are faked from the data's 8 listings plus believable shop totals.
import { LIVE_PIN, MEDIA, PINS, SECTIONS } from "./data";

export type Rule =
  | { kind: "fixed"; month: number; day: number }
  | { kind: "nth"; n: number; weekday: number; month: number; plus?: number }
  | { kind: "easter" }
  | { kind: "month"; month: number };

export interface Occasion {
  id: string;
  name: string;
  rule: Rule;
  /** Start pinning this many days before. */
  lead: number;
  sections: string[];
  keywords: string[];
  /** Listing names pinned in or kept out by hand. */
  always: string[];
  never: string[];
}

/** The prototype's today. */
export const TODAY = new Date(2026, 11, 20);
const DAY = 86_400_000;

export const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
export const LONG_MONTHS = [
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
export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
export const NTH: Record<number, string> = { 1: "1st", 2: "2nd", 3: "3rd", 4: "4th", [-1]: "Last" };

const occ = (
  id: string,
  name: string,
  rule: Rule,
  lead: number,
  sections: string[],
  keywords: string[],
): Occasion => ({ id, name, rule, lead, sections, keywords, always: [], never: [] });

export const SEED_OCCASIONS: Occasion[] = [
  occ(
    "christmas",
    "Christmas",
    { kind: "fixed", month: 11, day: 25 },
    60,
    ["Christmas"],
    ["christmas", "xmas", "santa"],
  ),
  occ(
    "nye",
    "New Year's Eve",
    { kind: "fixed", month: 11, day: 31 },
    30,
    ["New Years Eve"],
    ["new year", "nye"],
  ),
  occ(
    "bhm",
    "Black History Month",
    { kind: "month", month: 1 },
    30,
    ["Black History Month"],
    ["black history", "melanin"],
  ),
  occ(
    "valentines",
    "Valentine's Day",
    { kind: "fixed", month: 1, day: 14 },
    45,
    ["Valentine's Day"],
    ["valentine", "galentine", "love"],
  ),
  occ(
    "stpatricks",
    "St Patrick's Day",
    { kind: "fixed", month: 2, day: 17 },
    45,
    [],
    ["st patrick", "shamrock", "irish"],
  ),
  occ("easter", "Easter", { kind: "easter" }, 30, [], ["easter", "bunny"]),
  occ(
    "mothers",
    "Mother's Day",
    { kind: "nth", n: 2, weekday: 0, month: 4 },
    45,
    [],
    ["mom", "mother", "mama"],
  ),
  occ(
    "fathers",
    "Father's Day",
    { kind: "nth", n: 3, weekday: 0, month: 5 },
    45,
    [],
    ["dad", "father"],
  ),
  occ("pride", "Pride", { kind: "month", month: 5 }, 21, [], ["pride", "rainbow", "lgbtq"]),
  occ(
    "halloween",
    "Halloween",
    { kind: "fixed", month: 9, day: 31 },
    60,
    [],
    ["halloween", "spooky", "skeleton"],
  ),
  occ(
    "thanksgiving",
    "Thanksgiving",
    { kind: "nth", n: 4, weekday: 4, month: 10 },
    30,
    [],
    ["thanksgiving", "thankful"],
  ),
  occ(
    "blackfriday",
    "Black Friday",
    { kind: "nth", n: 4, weekday: 4, month: 10, plus: 1 },
    14,
    ["Artistic", "Geek Humor"],
    ["gift"],
  ),
];

/** Easter Sunday (the anonymous Gregorian algorithm). */
function easter(y: number): Date {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(y, month - 1, day);
}

function nthWeekday(y: number, rule: Extract<Rule, { kind: "nth" }>): Date {
  let day: number;
  if (rule.n > 0) {
    const first = new Date(y, rule.month, 1).getDay();
    day = 1 + ((rule.weekday - first + 7) % 7) + (rule.n - 1) * 7;
  } else {
    const last = new Date(y, rule.month + 1, 0);
    day = last.getDate() - ((last.getDay() - rule.weekday + 7) % 7);
  }
  return new Date(y, rule.month, day + (rule.plus ?? 0));
}

function dateIn(rule: Rule, y: number): Date {
  switch (rule.kind) {
    case "fixed":
      return new Date(y, rule.month, rule.day);
    case "month":
      return new Date(y, rule.month, 1);
    case "easter":
      return easter(y);
    default:
      return nthWeekday(y, rule);
  }
}

const endOf = (rule: Rule, date: Date) =>
  rule.kind === "month" ? new Date(date.getFullYear(), rule.month + 1, 0) : date;

export type Window = { start: Date; date: Date; end: Date };

/** The occasion's next window from today: lead-time start, its day, and its last day. */
export function windowOf(o: Pick<Occasion, "rule" | "lead">, today = TODAY): Window {
  let date = dateIn(o.rule, today.getFullYear());
  if (endOf(o.rule, date) < today) date = dateIn(o.rule, today.getFullYear() + 1);
  return { start: new Date(date.getTime() - o.lead * DAY), date, end: endOf(o.rule, date) };
}

export const isActive = (w: Window, today = TODAY) => w.start <= today && today <= w.end;

export const fmt = (d: Date) => `${MONTHS[d.getMonth()]} ${d.getDate()}`;

/** The rule in words: "Feb 14", "2nd Sunday in May", "All of June". */
export function ruleText(rule: Rule): string {
  switch (rule.kind) {
    case "fixed":
      return `${MONTHS[rule.month]} ${rule.day}`;
    case "month":
      return `All of ${LONG_MONTHS[rule.month]}`;
    case "easter":
      return "Easter Sunday";
    default: {
      const base = `${NTH[rule.n]} ${WEEKDAYS[rule.weekday]} in ${LONG_MONTHS[rule.month]}`;
      return rule.plus ? `Day after the ${base}` : base;
    }
  }
}

/** The date line: the rule, with this year's date when the rule isn't one. */
export function dateLine(o: Pick<Occasion, "rule" | "lead">): string {
  const w = windowOf(o);
  if (o.rule.kind === "fixed") return ruleText(o.rule);
  if (o.rule.kind === "month") return `${ruleText(o.rule)} · ${fmt(w.date)} – ${fmt(w.end)}`;
  return `${ruleText(o.rule)} · ${fmt(w.date)}, ${w.date.getFullYear()}`;
}

const weeksTo = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / DAY / 7);

/** "Pinning now · 11 days to go" or "From Jan 2, in 2 weeks". */
export function whenText(o: Pick<Occasion, "rule" | "lead">): string {
  const w = windowOf(o);
  if (isActive(w)) {
    const left = Math.round((w.end.getTime() - TODAY.getTime()) / DAY);
    const togo = left === 0 ? "last day" : `${left} days to go`;
    return `Pinning now, since ${fmt(w.start)} · ${togo}`;
  }
  const weeks = weeksTo(TODAY, w.start);
  const soon = weeks < 2 ? "next week" : `in ${weeks} weeks`;
  return `Pinning from ${fmt(w.start)}, ${soon}`;
}

/* — Matching listings — */

/** The data's 8 listings, with the text keywords match against (title and tags). */
export const SHOP_LISTINGS = [...PINS, LIVE_PIN].map((p) => ({
  listing: p.listing,
  section: p.section,
  image: MEDIA[p.media]?.mockups[0] ?? p.image,
  text: `${p.listingTitle} ${p.titles.join(" ")}`.toLowerCase(),
}));

export type ShopListing = (typeof SHOP_LISTINGS)[number];

const hasWord = (text: string, keyword: string) => {
  const k = keyword
    .trim()
    .toLowerCase()
    .replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return k.length > 0 && new RegExp(`\\b${k}\\b`).test(text);
};

type Match = Pick<Occasion, "sections" | "keywords" | "always" | "never">;

/** Why a listing matches the occasion, or null. */
export function matchReason(o: Match, l: ShopListing): string | null {
  if (o.never.includes(l.listing)) return null;
  if (o.always.includes(l.listing)) return "Always, by hand";
  if (o.sections.includes(l.section)) return `Section ${l.section}`;
  const k = o.keywords.find((kw) => hasWord(l.text, kw));
  return k ? `Keyword “${k.trim()}”` : null;
}

/** Fake shop-wide hits per keyword, beyond the data's listings. */
const KEYWORD_HITS: Record<string, number> = {
  love: 4,
  valentine: 3,
  galentine: 1,
  christmas: 6,
  santa: 2,
  gift: 11,
  "new year": 5,
  halloween: 0,
};
const hitsFor = (k: string) => KEYWORD_HITS[k] ?? (k.length * 7) % 5;

/** "14 listings match": the linked sections' listings, keyword hits, and the overrides. */
export function matchCount(o: Match): { count: number; shown: ShopListing[] } {
  const shown = SHOP_LISTINGS.filter((l) => matchReason(o, l) !== null);
  const sections = SECTIONS.filter((s) => o.sections.includes(s.section)).reduce(
    (n, s) => n + s.listings,
    0,
  );
  const keywords = o.keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  const fake = sections + keywords.reduce((n, k) => n + hitsFor(k), 0) + o.always.length;
  const outside = shown.filter((l) => !o.sections.includes(l.section)).length;
  return { count: Math.max(shown.length, fake + outside - o.never.length), shown };
}

/** The fake AI suggestion for a new occasion's sections and keywords. */
const SUGGEST: { match: RegExp; sections: string[]; keywords: string[] }[] = [
  {
    match: /valentin/,
    sections: ["Valentine's Day"],
    keywords: ["valentine", "galentine", "love"],
  },
  { match: /new year|nye/, sections: ["New Years Eve"], keywords: ["new year", "nye", "2027"] },
  { match: /christmas|xmas|holiday/, sections: ["Christmas"], keywords: ["christmas", "santa"] },
  {
    match: /black history|juneteenth/,
    sections: ["Black History Month"],
    keywords: ["black history", "juneteenth"],
  },
  { match: /grad/, sections: [], keywords: ["graduation", "class of 2027", "senior"] },
  {
    match: /july|independence|4th/,
    sections: [],
    keywords: ["fourth of july", "usa", "patriotic"],
  },
  { match: /earth/, sections: ["Artistic"], keywords: ["earth", "nature", "planet"] },
  { match: /teacher/, sections: [], keywords: ["teacher", "school"] },
  { match: /nurse/, sections: [], keywords: ["nurse", "healthcare"] },
  {
    match: /pi day|engineer|sysadmin|devops/,
    sections: ["Geek Humor"],
    keywords: ["engineer", "nerd"],
  },
];

export function suggestFor(name: string): { sections: string[]; keywords: string[] } {
  const n = name.toLowerCase();
  const hit = SUGGEST.find((s) => s.match.test(n));
  if (hit) return { sections: hit.sections, keywords: hit.keywords };
  const words = n
    .replace(/['’]s\b/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !["day", "the", "and", "month"].includes(w));
  const sections = SECTIONS.filter((s) =>
    words.some((w) => s.section.toLowerCase().includes(w)),
  ).map((s) => s.section);
  return { sections, keywords: words.length ? words : [n.trim()] };
}

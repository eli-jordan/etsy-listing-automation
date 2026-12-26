// The pin weeks the Pinterest page shows (technical design, *Review*): one query for the weeks
// under way, and what the dashboard's card says of the one to review. Every page loads this file for that
// card, so what only the Pinterest page needs is in `weekPage.ts` and `weekActions.ts`. Code says
// "pin week", never "batch" (plan, P8).
import { queryOptions } from "@tanstack/react-query";
import { client, dataOf } from "../../api/client";
import type { components } from "../../api/schema";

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

const busy = (week: PinWeek) =>
  week.status === "building" || week.slots.some((s) => s.pin?.media.render === "pending");

const remaking = (week: PinWeek) => week.slots.some((s) => s.pin?.remaking != null);

/** The weeks building, ready for review or posting, the earliest first; two from next week's
 * build until this week's last pin posts, none before the first build. */
export const weeksQuery = queryOptions({
  queryKey: ["pinterest", "weeks"],
  queryFn: () => dataOf(client.GET("/api/pinterest/weeks")),
  refetchInterval: (query) => {
    const weeks = query.state.data ?? [];
    if (weeks.some(busy)) return BUSY_POLL_MS;
    return weeks.some(remaking) ? REMAKE_POLL_MS : false;
  },
  meta: { refresh: "page" },
});

/** A plain mockup or slideshow is square, since the shop's mockups are already cropped for
 * Etsy; an AI scene or artwork alone is 2:3. */
export const squarePin = (pattern: Pattern) => pattern === "mockup" || pattern === "video";

/** What the pin's image is waiting for, in words: "Remaking…", "Rendering…", or nothing. */
export function imageBusy(pin: Pin): string | null {
  if (pin.remaking != null) return "Remaking…";
  return pin.media.render === "pending" ? "Rendering…" : null;
}

/** Pins waiting for review, whatever their image. */
export const toReview = (week: PinWeek) =>
  week.slots.filter((s) => s.pin?.status === "pending").length;

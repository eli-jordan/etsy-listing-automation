// The pin week the Pinterest page reviews (technical design, *Review*): one query for the
// current week, and what the dashboard's card says of it. Every page loads this file for that
// card, so what only the Pinterest page needs is in `weekPage.ts` and `weekActions.ts`. Code says
// "pin week", never "batch" (plan, P8).
import { queryOptions } from "@tanstack/react-query";
import { client, dataOrNull } from "../../api/client";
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

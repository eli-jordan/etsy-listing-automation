import type { Case } from "../reviewRules";

/** What the button at a phone's foot brings up before there is anything to decide. */
export type Step = { is: "read" } | { is: "all" } | { is: "more"; left: number };

/** An image that hasn't been seen, with where it is on the page. */
export interface Unseen {
  /** It is on the screen, and still on its way there. */
  isHere: boolean;
  /** Its top, from the page's own. */
  top: number;
}

/** Listings that can't be approved for another reason than their images are left by *Next*, and a
 * title that is missing is written first: their images can wait. */
const WALKS: Case["is"][] = ["ready", "loading", "unloaded", "flagged", "asks"];

/** `null` once there is nothing left to bring up. */
export function stepOf(
  applies: Case,
  unseen: readonly Pick<Unseen, "isHere">[],
  { isRead, hasLooked }: { isRead: boolean; hasLooked: boolean },
): Step | null {
  if (!WALKS.includes(applies.is)) return null;
  if (!isRead) return { is: "read" };
  if (unseen.every(({ isHere }) => isHere)) return null;
  return hasLooked ? { is: "more", left: unseen.length } : { is: "all" };
}

export function stepSays(step: Step): string {
  if (step.is === "read") return "Read the rest";
  if (step.is === "all") return "See all images";
  return step.left === 1 ? "1 more image" : `${step.left} more images`;
}

/** What of a screen shows again after a step down, so the eye finds its place. */
const AGAIN = 60;
/** Over an image that is brought to the top. */
const ROOM = 4;

/** Where the page is scrolled to for the images: to the first of them, and from there on by a
 * screen, though never past one that hasn't been seen. With none left below it goes back up. */
export function nextStop(
  unseen: readonly Unseen[],
  { at, height, wall }: { at: number; height: number; wall: number },
): number {
  if (at < wall - 20) return wall;
  const tops = unseen.filter(({ isHere }) => !isHere).map(({ top }) => top - ROOM);
  const below = tops.filter((top) => top > at);
  if (below.length === 0) return Math.max(0, Math.min(...tops));
  return Math.min(at + height - AGAIN, ...below);
}

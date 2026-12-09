import type { RunPhase } from "../../types";

/** Mirrors `core/application/deploy/events.py`'s `TERMINAL_PHASES` -- a run in one of these
 * will never emit another event: a run found in one is shown as it stands, with no
 * stream to open. */
export const TERMINAL_PHASES: ReadonlySet<RunPhase> = new Set([
  "ready",
  "applied",
  "failed",
  "stale",
  "cancelled",
]);

/** How long a just-finished apply's result waits before it is marked seen, so
 * an immediate Back lands first and the page it returns to can still offer
 * View result. */
export const MARK_SEEN_GRACE_MS = 750;

/** A plan run still checking or previewing: the one kind of run Back cancels. */
export function isPlanInProgress(phase: RunPhase): boolean {
  return (
    phase === "queued" || phase === "planning" || phase === "planned" || phase === "previewing"
  );
}

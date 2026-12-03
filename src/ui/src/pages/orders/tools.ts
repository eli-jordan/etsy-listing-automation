import type { OpenTool } from "./useOrderPage";
import type { OrderPage, OrderRun } from "../../api/orders";

/** The two order-page tools, as PR 12's `onTool` opens them. */
export type Tool = Parameters<OpenTool>[0];

/** The last item `matches`; the build's library predates `Array.prototype.findLast`. */
function lastOf<T>(items: readonly T[], matches: (item: T) => boolean): T | undefined {
  return [...items].reverse().find(matches);
}

const WORKING: ReadonlySet<OrderRun["state"]> = new Set(["queued", "running"]);

/** The design run working on the order now, by its latest step; `null` when none is. */
export function workingStep(page: OrderPage): string | null {
  const active = lastOf(page.runs, (r) => r.job !== "photo-check" && WORKING.has(r.state));
  if (active === undefined) return page.order.status === "generating" ? "Waiting to start" : null;
  if (active.state === "queued") return "Waiting to start";
  return active.log.at(-1)?.text ?? "Starting";
}

/** The session *Work on this with an agent* opened last, while the dialog is open. */
export function latestSession(page: OrderPage): OrderRun | undefined {
  return lastOf(page.runs, (r) => r.state === "interactive");
}

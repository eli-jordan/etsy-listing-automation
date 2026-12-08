import type { Stage } from "../../api/orders";

/** The first stage not behind the order: the one it is at. */
export function currentStage(stages: Stage[]): number {
  const at = stages.findIndex((s) => s.state === "now" || s.state === "warn");
  if (at >= 0) return at;
  const next = stages.findIndex((s) => s.state === "todo");
  return next >= 0 ? next : stages.length - 1;
}

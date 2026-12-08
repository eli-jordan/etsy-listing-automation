import type { Stage } from "../../api/orders";

/** The first stage not behind the order: the one it is at. */
export function currentStage(stages: Stage[]): number {
  const at = stages.findIndex((s) => s.state === "now" || s.state === "warn");
  if (at >= 0) return at;
  const next = stages.findIndex((s) => s.state === "todo");
  return next >= 0 ? next : stages.length - 1;
}

/** The current stage's name, or "Complete" once every stage is behind the order. */
export function stageName(stages: Stage[]): string {
  if (stages.every((s) => s.state === "done" || s.state === "skipped")) return "Complete";
  return stages[currentStage(stages)]?.name ?? "";
}

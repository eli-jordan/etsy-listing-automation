import { catalogue, type envFor } from "../../core/refs";
import type { Kind } from "../../core/types";

/** The choice an arrow key moves to from `active`, stopping at either end. */
export const stepChoice = (key: string, active: number, count: number) =>
  Math.max(0, Math.min(count - 1, active + (key === "ArrowDown" ? 1 : -1)));

export function referenceChoices(env: ReturnType<typeof envFor>, slot: Kind, query: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return catalogue({ ...env, slot })
    .filter(
      (item) =>
        (!item.raw || query.length >= 2) &&
        words.every((word) => `${item.label} ${item.path}`.toLowerCase().includes(word)),
    )
    .slice(0, 80);
}

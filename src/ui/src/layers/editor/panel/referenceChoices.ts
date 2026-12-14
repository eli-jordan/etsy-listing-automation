import { catalogue, type envFor } from "../../core/refs";
import type { Kind } from "../../core/types";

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

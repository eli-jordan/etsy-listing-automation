export type Changes = Record<string, unknown>;

const isRecord = (value: unknown): value is Changes =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** `next` over `base`, field by field, as the server applies a settings change. */
export function mergeChanges(base: Changes, next: Changes): Changes {
  const merged: Changes = { ...base };
  for (const [key, value] of Object.entries(next)) {
    const held = merged[key];
    merged[key] = isRecord(held) && isRecord(value) ? mergeChanges(held, value) : value;
  }
  return merged;
}

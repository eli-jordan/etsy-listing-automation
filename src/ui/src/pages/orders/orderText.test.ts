import { describe, expect, it } from "vitest";
import { shortAge } from "./orderText";

const NOW = new Date(2026, 11, 2, 15, 0).getTime();
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).toISOString();

describe("shortAge", () => {
  it.each([
    [at(2, 15), "Just now"],
    [at(2, 14, 59), "1m ago"],
    [at(2, 14, 46), "14m ago"],
    [at(2, 14), "1h ago"],
    [at(2, 9), "6h ago"],
    [at(1, 9), "Yesterday"],
  ])("says %s as %s", (iso, words) => {
    expect(shortAge(iso, NOW)).toBe(words);
  });
});

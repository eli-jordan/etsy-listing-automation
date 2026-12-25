import { describe, expect, it } from "vitest";
import { reviewListing, setupWith } from "../../test/review";
import { firstWaiting } from "./reviewRules";

const flag = (changed: boolean) => ({ image: "folded-ivory", changed });

describe("the first listing that waits", () => {
  const waits = reviewListing("waits");

  it.each([
    ["is approved", { reviewed: true }],
    ["has a flagged image", { flags: [flag(false)] }],
    ["can't go to Etsy", { blocked: [{ part: "other" as const, where: "x", message: "y" }] }],
  ])("isn't one that %s", (_, over) => {
    expect(firstWaiting([reviewListing("other", over), waits])).toBe(waits);
  });

  it("can be one whose flagged image has changed since", () => {
    const changed = reviewListing("changed", { flags: [flag(true)] });
    expect(firstWaiting([changed, waits])).toBe(changed);
  });

  it("can be one with a setup question, which the review asks", () => {
    const asks = reviewListing("asks", { setup: setupWith({ pricing: { state: "open" } }) });
    expect(firstWaiting([asks, waits])).toBe(asks);
  });

  it("is none once every listing is approved or set aside", () => {
    expect(firstWaiting([reviewListing("done", { reviewed: true })])).toBeUndefined();
  });
});

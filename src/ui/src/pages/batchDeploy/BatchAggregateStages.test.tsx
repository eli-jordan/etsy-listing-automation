import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { StageOverview } from "../../types";
import { BatchAggregateStages } from "./BatchAggregateStages";

function stage(overrides: Partial<StageOverview> & Pick<StageOverview, "stage">): StageOverview {
  return {
    total: 1,
    completed: 0,
    state: "queued",
    running_listing: null,
    attention_listing: null,
    ...overrides,
  };
}

function show(stages: StageOverview[]) {
  const onOpenListing = vi.fn();
  render(<BatchAggregateStages stages={stages} onOpenListing={onOpenListing} />);
  return onOpenListing;
}

describe("BatchAggregateStages", () => {
  it("shows each stage's label and progress in the server's order", () => {
    show([
      stage({ stage: "render", total: 2, completed: 1 }),
      stage({ stage: "publish", total: 1, state: "running", running_listing: "bravo" }),
    ]);

    expect(screen.getByText("Render mockups")).toBeInTheDocument();
    expect(screen.getByText("1/2")).toBeInTheDocument();
    expect(screen.getByText("2 listings will run")).toBeInTheDocument();
    expect(screen.getByText("Publish to Etsy")).toBeInTheDocument();
  });

  it.each([
    ["running", { state: "running", running_listing: "bravo" }, /running · bravo/i, "bravo"],
    ["failed", { state: "failed", attention_listing: "alpha" }, /attention · alpha/i, "alpha"],
  ] as const)("lets a %s stage open its listing's drawer", (_label, facts, name, listing) => {
    const onOpenListing = show([stage({ stage: "render", ...facts })]);

    fireEvent.click(screen.getByRole("button", { name }));

    expect(onOpenListing).toHaveBeenCalledWith(listing);
  });

  it.each([
    [{ total: 0 }, "0/0", "No listings will run"],
    [{ total: 2, completed: 2, state: "done" }, "2/2", "All listings done"],
  ] as const)("says why a stage has nothing left to run", (facts, count, why) => {
    show([stage({ stage: "render", ...facts })]);

    expect(screen.getByText(count)).toBeInTheDocument();
    expect(screen.getByText(why)).toBeInTheDocument();
  });

  it("says so when the plan returned no stages", () => {
    show([]);

    expect(screen.getByText("No stages were returned by the plan.")).toBeInTheDocument();
  });
});

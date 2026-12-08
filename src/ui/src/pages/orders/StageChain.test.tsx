import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Stage } from "../../api/orders";
import { CompactStageChain, StageChain } from "./StageChain";
import { currentStage, stageName } from "./stages";

const SHIPPED: Stage[] = [
  { name: "Ordered", state: "done", note: "Paid", at: "2026-11-18T10:00:00Z" },
  { name: "Shipped", state: "now", note: "UPS", at: null },
  { name: "Delivered", state: "todo" },
  { name: "Check-in", state: "todo", note: "After delivery" },
  { name: "Review", state: "todo" },
];

describe("StageChain", () => {
  it("gives every stage a card saying what it is, where the order stands and what happened", () => {
    render(<StageChain stages={SHIPPED} />);

    const ordered = screen.getByLabelText("Ordered: Done");
    const card = within(ordered).getByRole("tooltip", { hidden: true });
    expect(ordered).toHaveAttribute("aria-describedby", card.id);
    expect(card).toHaveTextContent("The buyer paid on Etsy.");
    expect(card).toHaveTextContent("Paid · 18 Nov");
    expect(screen.getByLabelText("Shipped: Your move")).toHaveTextContent("UPS");
  });

  it("draws the current stage as someone else's move while the order waits", () => {
    render(<StageChain stages={SHIPPED} waiting />);

    const step = screen.getByLabelText("Shipped: Waiting").closest("li");
    expect(step).toHaveClass("stage-chain__step--wait");
    expect(step).toHaveAttribute("aria-current", "step");
  });

  it("marks a stage that needs a look and one that was skipped", () => {
    const stages: Stage[] = [
      { name: "Check-in", state: "warn" },
      { name: "Review", state: "skipped" },
    ];
    render(<StageChain stages={stages} size="page" />);

    expect(screen.getByLabelText("Check-in: Needs a look")).toHaveTextContent("!");
    expect(screen.getByLabelText("Review: Skipped").closest("li")).toHaveClass(
      "stage-chain__step--skipped",
    );
    expect(screen.getByText("Review", { selector: ".stage-chain__name" })).toBeInTheDocument();
  });

  it("keeps the phone list's chain a picture, with no cards or focus stops", () => {
    const { container } = render(<CompactStageChain stages={SHIPPED} waiting={false} />);

    expect(container.firstChild).toHaveAttribute("aria-hidden", "true");
    expect(container.querySelector("[tabindex]")).toBeNull();
    expect(container.querySelector('[role="tooltip"]')).toBeNull();
  });
});

describe("the current stage", () => {
  it("is the first not behind the order, or the last once all are", () => {
    expect(currentStage(SHIPPED)).toBe(1);
    expect(stageName(SHIPPED)).toBe("Shipped");
    const later = SHIPPED.map((s, i) => (i < 3 ? { ...s, state: "done" as const } : s));
    expect(currentStage(later)).toBe(3);
    const finished = SHIPPED.map((s) => ({ ...s, state: "done" as const }));
    expect(currentStage(finished)).toBe(4);
    expect(stageName(finished)).toBe("Complete");
  });
});

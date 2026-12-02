import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { orderPage } from "../../test/orders";
import { DesignStage } from "./DesignStage";
import { NextCard } from "./NextCard";

/* The order page leaves the tools to a caller that has them: given `onTool`, the Next card's
   tool buttons and the Edit pills open them; without it they stay inert. */

describe("the tools", () => {
  it("opens a tool from the Next card when given one", async () => {
    const onTool = vi.fn();
    render(<NextCard page={orderPage()} act={vi.fn()} refusal="" onTool={onTool} />);

    await userEvent.click(screen.getByRole("button", { name: "Adjust mockup" }));

    expect(onTool).toHaveBeenCalledWith("mockup");
  });

  it("puts Edit pills on the design and the mockup when given a tool", async () => {
    const onTool = vi.fn();
    render(<DesignStage page={orderPage()} act={vi.fn()} onTool={onTool} />);

    await userEvent.click(screen.getByRole("button", { name: "Edit design" }));
    await userEvent.click(screen.getByRole("button", { name: "Edit mockup" }));

    expect(onTool.mock.calls).toEqual([["design"], ["mockup"]]);
  });

  /* While blocked the pills stay: the dialogs open locked, with the reason (interactions,
   *Design editor*), which src/pages/OrderTools.test.tsx covers. */
  it("hides the Edit pills once the buyer approved", () => {
    render(
      <DesignStage
        page={orderPage({ status: "on_hold_in_printify" })}
        act={vi.fn()}
        onTool={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Edit design" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Edit mockup" })).not.toBeInTheDocument();
  });

  it("shows no Edit pills and inert tool buttons without a tool", () => {
    render(
      <>
        <DesignStage page={orderPage()} act={vi.fn()} />
        <NextCard page={orderPage()} act={vi.fn()} refusal="" />
      </>,
    );

    expect(screen.queryByRole("button", { name: "Edit design" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Refine design" })).toBeDisabled();
  });
});

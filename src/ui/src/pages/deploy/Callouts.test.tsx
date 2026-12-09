import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Callouts } from "./Callouts";
import { buildComparison } from "./comparison";
import type { ComponentProps } from "react";
import type { StagePlanDTO } from "../../types";
import { plan, stage } from "../../test/plans";

/** The callouts for a plan of `stages`, before apply unless `props` say. */
function show(stages: StagePlanDTO[], props: Partial<ComponentProps<typeof Callouts>> = {}) {
  const p = plan(stages);
  render(<Callouts plan={p} comparison={buildComparison(p)} applied={false} {...props} />);
}

describe("Callouts", () => {
  it("shows a green callout when nothing will run and nothing is blocked", () => {
    show([stage({ stage: "render" }), stage({ stage: "publish" })]);

    expect(screen.getByText("Nothing to deploy.")).toBeInTheDocument();
  });

  it("shows the positive headline when at least one stage will run, even if another is blocked", () => {
    show([
      stage({ stage: "render", will_run: true, reason: "referenced scenes changed" }),
      stage({ stage: "publish", blocked: "XXXL at 159 NOK is below cost.\nRaise the price." }),
    ]);

    expect(screen.getByText("Apply will change what buyers see")).toBeInTheDocument();
    expect(screen.getByText("XXXL at 159 NOK is below cost.")).toBeInTheDocument();
    expect(screen.getByText("Raise the price.")).toBeInTheDocument();
  });

  it("shows the negative headline only when nothing at all can run", () => {
    show([stage({ stage: "publish", blocked: "no shop configured" })]);

    expect(screen.getByText("This deploy can’t go ahead yet")).toBeInTheDocument();
    expect(screen.queryByText("Apply will change what buyers see")).not.toBeInTheDocument();
  });

  it("warns once for all drift, linking each field and leaving its value to the row", () => {
    const onRevealDrift = vi.fn();
    show(
      [
        stage({
          stage: "etsy_listing",
          will_run: true,
          reason: "the listing's copy or settings changed",
          drift: [
            { path: "description", last_applied: "A long description.", live: "An edited one." },
            {
              path: "shipping_profile_id",
              last_applied: 19283,
              live: 20011,
              last_applied_label: "Norway standard",
              live_label: "Printify default",
            },
          ],
        }),
      ],
      { onRevealDrift },
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "This listing has drifted from what’s on Etsy. 2 fields changed there since your last apply. Apply will set them back.",
    );
    expect(screen.queryByText(/A long description/)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Shipping profile" }));
    expect(onRevealDrift).toHaveBeenCalledWith(
      expect.objectContaining({ key: "etsy:shipping_profile_id", expandable: false }),
    );
  });

  it("offers no field links while the comparison is off the page", () => {
    show([
      stage({
        stage: "etsy_listing",
        will_run: true,
        drift: [{ path: "title", last_applied: "Old", live: "New" }],
      }),
    ]);

    expect(screen.getByRole("status")).toHaveTextContent("1 field changed");
    expect(screen.queryByRole("button", { name: "Title" })).not.toBeInTheDocument();
  });

  it("shows identical Printify and Etsy drift once, attributed to Etsy", () => {
    const sameTitleDrift = {
      path: "title",
      last_applied: "Old title",
      live: "Changed title",
      last_applied_label: null,
      live_label: null,
    };
    show([
      stage({ stage: "printify_product", will_run: true, drift: [sameTitleDrift] }),
      stage({ stage: "etsy_listing", will_run: true, drift: [sameTitleDrift] }),
    ]);

    expect(screen.getByRole("status")).toHaveTextContent("what’s on Etsy. 1 field changed");
  });

  it("attributes Printify-only drift to Printify rather than Etsy", () => {
    show([
      stage({
        stage: "printify_product",
        will_run: true,
        drift: [{ path: "visible", last_applied: false, live: true }],
      }),
    ]);

    expect(screen.getByRole("status")).toHaveTextContent("what’s in Printify.");
  });

  it("collapses to a single Deployed callout once applied", () => {
    show([stage({ stage: "render", will_run: true, reason: "x" })], { applied: true });

    expect(screen.getByText("Deployed.")).toBeInTheDocument();
    expect(screen.queryByText("Apply will change what buyers see")).not.toBeInTheDocument();
  });

  it("offers to pin Printify's placement for a pinned design moved there", () => {
    const live = { x: 0.5, y: 0.42, scale: 0.9, angle: 0 };
    const onUsePrintifyPlacement = vi.fn();
    show(
      [
        stage({
          stage: "printify_product",
          will_run: true,
          reason: "the product differs from the listing",
          changes: [
            {
              kind: "field",
              path: "placement.default",
              before: "x 0.500, y 0.420, scale 0.900",
              after: "x 0.500, y 0.350, scale 0.800",
            },
          ],
          drift: [
            {
              path: "placement.default",
              last_applied: { x: 0.5, y: 0.35, scale: 0.8, angle: 0 },
              live,
              live_label: "x 0.500, y 0.420, scale 0.900",
            },
          ],
        }),
      ],
      { onUsePrintifyPlacement },
    );

    expect(screen.getByText("The design was moved in Printify.")).toBeInTheDocument();
    expect(screen.queryByText(/has drifted from/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Use Printify’s placement" }));

    expect(onUsePrintifyPlacement).toHaveBeenCalledWith(
      expect.objectContaining({ placement: { designKey: "default", values: live } }),
    );
  });
});

describe("a custom listing deleted on Etsy", () => {
  const message =
    "This listing was deleted on Etsy.\nCreate it again (the next deploy makes a new draft) or unlink it (it stays here, undeployed, with its Etsy ids cleared). Nothing happens until you choose.";

  it("says so once and offers Create it again and Unlink", () => {
    const onRelink = vi.fn();
    show(
      [stage({ stage: "render", blocked: message }), stage({ stage: "publish", blocked: message })],
      { onRelink },
    );

    expect(screen.getAllByText("This listing was deleted on Etsy.")).toHaveLength(1);
    expect(onRelink).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Create it again" }));
    fireEvent.click(screen.getByRole("button", { name: "Unlink" }));

    expect(onRelink.mock.calls).toEqual([["recreate"], ["unlink"]]);
  });

  it("offers no choice for any other block", () => {
    show([stage({ stage: "publish", blocked: "no shop configured" })], { onRelink: vi.fn() });

    expect(screen.queryByRole("button", { name: "Unlink" })).not.toBeInTheDocument();
  });
});

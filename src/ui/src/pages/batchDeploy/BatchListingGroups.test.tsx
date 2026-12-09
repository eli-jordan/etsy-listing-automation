import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PlanDTO } from "../../types";
import { stagePlan as stage } from "../../test/helpers";
import { BatchListingGroups } from "./BatchListingGroups";
import { batchListing } from "../../test/runViews";

describe("BatchListingGroups", () => {
  it("lists each listing under the server's group with its status", () => {
    const add: PlanDTO = {
      listing: "new-shirt",
      is_live: false,
      etsy_listing_id: null,
      publishable: false,
      stage_plans: [stage("publish", { will_run: true })],
    };
    const change: PlanDTO = {
      listing: "changed-shirt",
      is_live: true,
      etsy_listing_id: 42,
      publishable: false,
      stage_plans: [stage("publish", { will_run: true })],
    };
    const remove: PlanDTO = {
      listing: "removed-shirt",
      is_live: true,
      etsy_listing_id: 43,
      publishable: false,
      stage_plans: [stage("retract", { will_run: true })],
    };
    const onOpenListing = vi.fn();
    render(
      <BatchListingGroups
        listings={[
          batchListing("new-shirt", add, { group: "add" }),
          batchListing("changed-shirt", change, { status: "Running" }),
          batchListing("removed-shirt", remove, { group: "remove", status: "Stale" }),
          batchListing("invalid-shirt", null, {
            planFailure: "missing title",
            group: "attention",
            status: "missing title",
          }),
        ]}
        onOpenListing={onOpenListing}
      />,
    );

    expect(screen.getByRole("heading", { name: /add to etsy/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /change on etsy/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /remove from etsy/i })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /needs attention/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /new-shirt: 1 stage/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "changed-shirt: Running" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "removed-shirt: Stale" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "invalid-shirt: missing title" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /changed-shirt/i }));

    expect(onOpenListing).toHaveBeenCalledWith("changed-shirt");
  });
});

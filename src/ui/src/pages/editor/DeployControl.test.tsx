import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { type FakeRuns, fakeRuns } from "../../test/runs";
import type { RunSummary } from "../../types";
import { runSummary, type RunSummaryOverrides } from "../../test/helpers";
import { DeployControl } from "./DeployControl";
import { renderAt } from "../../test/router";

/**
 * The page-head control's four states (docs/features/deploy-20260917/spec.md decision 8).
 */

function summary(over: RunSummaryOverrides = {}): RunSummary {
  return runSummary({
    id: "run-1",
    kind: "apply",
    phase: "applied",
    created_at: "2026-09-17T10:00:00Z",
    ...over,
  });
}

function renderControl(flush = vi.fn().mockResolvedValue({ written: true })) {
  return {
    flush,
    ...renderAt("/listings/take-a-hike", {
      "/listings/:name": <DeployControl name="take-a-hike" flush={flush} />,
      "/listings/:name/deploy": <p>deploy view</p>,
    }),
  };
}

afterEach(() => vi.restoreAllMocks());

let runs: FakeRuns;

beforeEach(() => {
  runs = fakeRuns();
});

describe("DeployControl", () => {
  it("offers to deploy when this listing has no run", async () => {
    renderControl();

    expect(await screen.findByRole("button", { name: /Deploy changes/ })).toBeInTheDocument();
  });

  it("offers to deploy again once a finished run has been seen", async () => {
    runs.latest.mockResolvedValue(summary({ phase: "applied", seen: true }));
    renderControl();

    expect(await screen.findByRole("button", { name: /Deploy changes/ })).toBeInTheDocument();
  });

  it("treats a cancelled run as nothing to reattach to", async () => {
    runs.latest.mockResolvedValue(summary({ kind: "plan", phase: "cancelled" }));
    renderControl();

    expect(await screen.findByRole("button", { name: /Deploy changes/ })).toBeInTheDocument();
  });

  it.each(["queued", "planning", "previewing", "applying", "ready"] as const)(
    "offers to view progress while a run is under way (%s)",
    async (phase) => {
      runs.latest.mockResolvedValue(
        summary({ kind: phase === "applying" ? "apply" : "plan", phase }),
      );
      renderControl();

      expect(
        await screen.findByRole("button", { name: /Deploying… View progress →/ }),
      ).toBeInTheDocument();
    },
  );

  it("reads Deployed for an unseen successful apply", async () => {
    runs.latest.mockResolvedValue(summary({ phase: "applied", seen: false }));
    renderControl();

    expect(
      await screen.findByRole("button", { name: /Deployed .* View result/ }),
    ).toBeInTheDocument();
  });

  it.each(["failed", "stale"] as const)(
    "reads Deploy failed for an unseen %s apply",
    async (phase) => {
      runs.latest.mockResolvedValue(summary({ phase, seen: false }));
      renderControl();

      expect(await screen.findByRole("button", { name: /Deploy failed/ })).toBeInTheDocument();
    },
  );

  it("saves the pending edit before navigating to the deploy route", async () => {
    const { flush } = renderControl();

    await userEvent.click(await screen.findByRole("button", { name: /Deploy changes/ }));

    expect(flush).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.getByText("deploy view")).toBeInTheDocument());
  });

  it("stays on the listing when the edit could not be written", async () => {
    const flush = vi.fn().mockResolvedValue({ written: false, message: "no" });
    renderControl(flush);

    await userEvent.click(await screen.findByRole("button", { name: /Deploy changes/ }));

    await waitFor(() => expect(flush).toHaveBeenCalledOnce());
    await act(async () => {
      await flush.mock.results[0]?.value;
    });
    expect(screen.queryByText("deploy view")).toBeNull();
  });
});

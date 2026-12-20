import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { type FakeRuns, fakeRuns } from "../../test/runs";
import type { RunSummary } from "../../types";
import { runSummary, type RunSummaryOverrides } from "../../test/helpers";
import { DeployControl } from "./DeployControl";
import { renderAt } from "../../test/router";
import { onPhone } from "../../test/touch";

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

/** On a phone the control is a round pin beside ⋯ (phone listing editor, plan P5). */
describe("DeployControl on a phone", () => {
  beforeEach(() => onPhone());
  afterEach(() => vi.unstubAllGlobals());

  const pin = (name: string) => screen.findByRole("button", { name });

  it("is an accent pin that deploys, and a pin for each state of a run that opens it", async () => {
    renderControl();
    const deploy = await pin("Deploy changes");
    expect(deploy).toHaveClass("bg-accent");
    expect(deploy).not.toHaveTextContent(/\w/);
  });

  it.each([
    [{ kind: "plan", phase: "planning" }, "Deploying, view progress"],
    [{ phase: "applied", seen: false }, "Deployed, view result"],
    [{ phase: "failed", seen: false }, "Deploy failed, view"],
  ] as const)("shows a run's state %o as %s, opening the deploy screen", async (run, name) => {
    runs.latest.mockResolvedValue(summary(run));
    const { flush } = renderControl();

    await userEvent.click(await pin(name));

    expect(await screen.findByText("deploy view")).toBeInTheDocument();
    expect(flush).not.toHaveBeenCalled();
  });

  it("marks a run under way as busy", async () => {
    runs.latest.mockResolvedValue(summary({ kind: "plan", phase: "planning" }));
    renderControl();
    expect(await pin("Deploying, view progress")).toHaveAttribute("aria-busy", "true");
  });

  it("flushes before it navigates, and stays when the flush fails", async () => {
    const failing = vi.fn().mockResolvedValue({ written: false, message: "no" });
    renderControl(failing);
    await userEvent.click(await pin("Deploy changes"));
    await act(async () => {
      await failing.mock.results[0]?.value;
    });
    expect(screen.queryByText("deploy view")).toBeNull();
  });

  it("navigates once the flush has written", async () => {
    const { flush } = renderControl();
    await userEvent.click(await pin("Deploy changes"));
    expect(flush).toHaveBeenCalledOnce();
    expect(await screen.findByText("deploy view")).toBeInTheDocument();
  });
});

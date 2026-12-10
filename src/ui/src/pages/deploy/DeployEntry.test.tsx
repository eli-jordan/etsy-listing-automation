import { screen, waitFor } from "@testing-library/react";
import { useLocation } from "react-router-dom";
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { conflict, type FakeRuns, fakeRuns } from "../../test/runs";
import { runSummary } from "../../test/helpers";
import { renderAt } from "../../test/router";
import { DeployEntry } from "./DeployEntry";

function WhereAmI() {
  const location = useLocation();
  return <output data-testid="where">{location.pathname + location.search}</output>;
}

function open() {
  renderAt("/listings/take-a-hike/deploy", {
    "/listings/:name/deploy": <DeployEntry />,
    "/listings/deploy/:runId": <WhereAmI />,
  });
}

async function expectReviewOf(run: string) {
  await waitFor(() =>
    expect(screen.getByTestId("where")).toHaveTextContent(
      `/listings/deploy/${run}?listing=take-a-hike`,
    ),
  );
}

afterEach(() => vi.restoreAllMocks());

let runs: FakeRuns;

beforeEach(() => {
  runs = fakeRuns();
});

describe("DeployEntry", () => {
  it.each([
    ["still running", runSummary({ id: "live", phase: "planning", seen: true })],
    [
      "finished but not yet seen",
      runSummary({ id: "live", phase: "applied", kind: "apply", finished: true }),
    ],
  ])("opens the listing's current run when it is %s", async (_case, current) => {
    runs.latest.mockResolvedValue(current);
    open();

    await expectReviewOf("live");
    expect(runs.create).not.toHaveBeenCalled();
  });

  it("plans the listing afresh when its last run was seen", async () => {
    runs.latest.mockResolvedValue(
      runSummary({ id: "old", phase: "applied", kind: "apply", seen: true, finished: true }),
    );
    const create = runs.create.mockResolvedValue(runSummary({ id: "fresh" }));

    open();

    await expectReviewOf("fresh");
    expect(create).toHaveBeenCalledWith({
      kind: "plan",
      scope: "listings",
      listings: ["take-a-hike"],
      publish: false,
    });
  });

  it("follows the run already holding the listing", async () => {
    runs.create.mockResolvedValue(conflict("batch-7"));

    open();

    await expectReviewOf("batch-7");
  });

  it("says so when no plan can be started", async () => {
    runs.latest.mockRejectedValue(new Error("offline"));

    open();

    expect(
      await screen.findByText("Could not start a plan. Go back and try again."),
    ).toBeInTheDocument();
  });
});

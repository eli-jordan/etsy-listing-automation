import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewListing } from "../../api/batches";
import { refusal } from "../../test/api";
import { runSummary } from "../../test/helpers";
import { lookedAt, passes, reviewListing } from "../../test/review";
import { allSaved, openEnd, openReview, press } from "../../test/reviewPage";
import { conflict, fakeRuns } from "../../test/runs";
import type { RunSummary } from "../../types";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => void vi.useRealTimers());

const REVIEWED = "/api/batches/{batch_id}/rows/{row}/reviewed";
const ENTER = "Enter doesn't send. Click the button when you're ready.";

const done = (name: string, over: Partial<ReviewListing> = {}) =>
  reviewListing(name, { reviewed: true, deployable: true, ...over });
const send = (words = /^Send /) => screen.getByRole("button", { name: words });
const deployPage = () => screen.queryByText("the deploy page");

/** The last screen, for long enough that a press on *Send* is meant for it. */
async function ended(listings: ReviewListing[]) {
  const page = await openEnd(listings);
  const runs = fakeRuns();
  await passes(1_000);
  return { ...page, runs };
}

describe("Send", () => {
  it("starts the plan Deploy reviewed starts, and opens its page", async () => {
    const { runs, router } = await ended([done("moth"), done("rain"), reviewListing("lake")]);
    expect(send()).toHaveTextContent("Send 2 drafts to Etsy");
    fireEvent.click(send());
    fireEvent.click(send());
    await waitFor(() => expect(deployPage()).toBeInTheDocument());
    expect(runs.create.mock.calls).toEqual([
      [{ kind: "plan", scope: "batch", batch_id: "spring", publish: false }],
    ]);
    expect(router.state.location.pathname).toBe("/listings/deploy/run");
  });

  it("opens the deploy that is running already", async () => {
    const { runs, router } = await ended([done("moth")]);
    runs.create.mockResolvedValue(conflict("other"));
    fireEvent.click(send());
    await waitFor(() => expect(router.state.location.pathname).toBe("/listings/deploy/other"));
  });

  it("says when it couldn't start, and can be pressed again", async () => {
    const { runs } = await ended([done("moth")]);
    runs.create.mockResolvedValueOnce(refusal(500, "No."));
    fireEvent.click(send());
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Could not start a deploy of this batch's reviewed listings.",
    );
    fireEvent.click(send());
    await waitFor(() => expect(deployPage()).toBeInTheDocument());
  });

  it("does nothing within a second of the last approval, which was in its corner", async () => {
    const page = await openReview([reviewListing("moth"), done("lake")]);
    const runs = fakeRuns();
    fireEvent.click(screen.getByRole("button", { name: "Approve and finish" }));
    fireEvent.click(send());
    await passes(900);
    fireEvent.click(send());
    await passes(200);
    expect(runs.create).not.toHaveBeenCalled();
    fireEvent.click(send());
    await waitFor(() => expect(runs.create).toHaveBeenCalledOnce());
    expect(page.listings()[0]?.reviewed).toBe(true);
  });

  it("does nothing right after an approval on a card either", async () => {
    const { runs } = await ended([reviewListing("moth"), done("lake")]);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(send()).toHaveTextContent("Send 2 drafts to Etsy"));
    expect(send()).toHaveFocus();
    fireEvent.click(send());
    await allSaved();
    expect(runs.create).not.toHaveBeenCalled();
  });

  it("waits for the approvals that are on their way, and doesn't start if one is refused", async () => {
    const page = await ended([reviewListing("moth"), done("lake")]);
    const answers: ((answer: Response) => void)[] = [];
    page.server.on("PUT", REVIEWED, () => new Promise<Response>((done) => answers.push(done)));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await passes(1_100);
    fireEvent.click(send());
    await passes(100);
    expect(page.runs.create).not.toHaveBeenCalled();
    await act(async () => answers[0]?.(refusal(409, "It was renamed.")));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not approved. It was renamed.");
    await passes(100);
    expect(page.runs.create).not.toHaveBeenCalled();
    expect(send()).toBeEnabled();
  });

  it("is never pressed by Enter, on it or anywhere else", async () => {
    const { runs } = await ended([done("moth")]);
    press("Enter");
    expect(screen.getByText(ENTER)).toBeInTheDocument();
    await passes(4_100);
    expect(screen.queryByText(ENTER)).toBeNull();
    send().focus();
    expect(fireEvent.keyDown(send(), { key: "Enter" })).toBe(false);
    expect(
      screen.getByText("Enter doesn't send. Press Space when you're ready."),
    ).toBeInTheDocument();
    expect(runs.create).not.toHaveBeenCalled();
  });

  it("isn't spoken of by the Enters that approved the last listing", async () => {
    await openReview([reviewListing("moth"), done("lake")]);
    press("Enter");
    await passes(500);
    press("Enter");
    expect(screen.queryByText(ENTER)).toBeNull();
    await allSaved();
  });

  it("is disabled with its reason when nothing is new, and Enter says nothing", async () => {
    await ended([done("moth", { deployable: false, on_etsy: true })]);
    expect(send(/^Nothing/)).toHaveTextContent("Nothing new to send");
    expect(send(/^Nothing/)).toBeDisabled();
    press("Enter");
    expect(screen.queryByText(ENTER)).toBeNull();
  });

  it("says beside it what stays behind", async () => {
    await ended([done("moth"), reviewListing("lake")]);
    expect(screen.getByText("Lake stays here until approved.")).toBeInTheDocument();
  });
});

/** The last screen, come back to once this deploy has started. */
async function deploying(run: RunSummary) {
  const page = await openEnd([done("moth")]);
  const runs = fakeRuns();
  runs.latest.mockResolvedValue(run);
  fireEvent.focus(window);
  return { ...page, runs };
}

describe("a deploy of the batch", () => {
  it("stands in Send's place while it runs, and leads to its page", async () => {
    const { router } = await deploying(runSummary({ id: "now", kind: "apply", scope: "batch" }));
    const status = await screen.findByRole("button", { name: /Deploying…/ });
    expect(screen.queryByRole("button", { name: /^Send/ })).toBeNull();
    fireEvent.click(status);
    expect(router.state.location.pathname).toBe("/batches/spring/review/end");
    await passes(1_000);
    fireEvent.click(status);
    expect(router.state.location.pathname).toBe("/listings/deploy/now");
  });

  it("is followed to its end, and gives the place back once it was looked at", async () => {
    const { runs } = await deploying(runSummary({ scope: "batch" }));
    await screen.findByRole("button", { name: /Planning…/ });
    runs.latest.mockResolvedValue(runSummary({ scope: "batch", phase: "ready", finished: true }));
    await passes(5_100);
    expect(
      await screen.findByRole("button", { name: "Plan ready · View changes →" }),
    ).toBeInTheDocument();
    runs.latest.mockResolvedValue(
      runSummary({ scope: "batch", phase: "ready", finished: true, seen: true }),
    );
    fireEvent.focus(window);
    await waitFor(() => expect(send()).toBeInTheDocument());
  });
});

it("starts no deploy from anywhere else in the review", async () => {
  const page = await openReview([reviewListing("moth"), reviewListing("rain")]);
  const runs = fakeRuns();
  press("f");
  await lookedAt();
  fireEvent.click(screen.getByRole("button", { name: "Next" }));
  await lookedAt();
  fireEvent.click(screen.getByRole("button", { name: "Approve and finish" }));
  await lookedAt();
  fireEvent.click(screen.getByRole("button", { name: "Remove flag" }));
  await lookedAt();
  fireEvent.click(screen.getByRole("button", { name: "Approve" }));
  await waitFor(() => expect(page.listings().every(({ reviewed }) => reviewed)).toBe(true));
  await allSaved();
  expect(runs.create).not.toHaveBeenCalled();
});

import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { type FakeApi, refusal } from "../../test/api";
import { lookedAt, passes, picturesCome, review, reviewListing } from "../../test/review";
import { closesFreely, openReview, press } from "../../test/reviewPage";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => void vi.useRealTimers());

const REVIEWED = "/api/batches/{batch_id}/rows/{row}/reviewed";

const title = (name: string) => screen.queryByRole("heading", { name: `The title of ${name}` });
const main = (name: string) => screen.getByRole("button", { name });
const count = () => screen.getByRole("banner").textContent;

const three = () => [reviewListing("moth"), reviewListing("rain"), reviewListing("lake")];
const approvedOn = ({ listings }: Awaited<ReturnType<typeof openReview>>) =>
  listings()
    .filter(({ reviewed }) => reviewed)
    .map(({ name }) => name);

/** Has the server keep every approval waiting, until the test answers it. */
function holdApprovals(server: FakeApi) {
  const waiting: ((answer: Response) => void)[] = [];
  server.on("PUT", REVIEWED, () => new Promise<Response>((answer) => waiting.push(answer)));
  return {
    waiting,
    async refuse(why: string) {
      await waitFor(() => expect(waiting).not.toHaveLength(0));
      await act(async () => waiting.shift()?.(refusal(409, why)));
      await screen.findByRole("alert");
    },
  };
}

describe("approving", () => {
  it("opens the next listing that waits, by a click or by Enter", async () => {
    const batch = await openReview([
      reviewListing("moth"),
      reviewListing("done", { reviewed: true }),
      reviewListing("rain"),
      reviewListing("lake"),
    ]);
    fireEvent.click(main("Approve and next"));
    expect(title("rain")).toBeInTheDocument();
    await lookedAt();
    press("Enter");
    expect(title("lake")).toBeInTheDocument();
    await waitFor(() => expect(approvedOn(batch)).toEqual(["moth", "done", "rain"]));
  });

  it("shows before the server has answered", async () => {
    const batch = await openReview(three());
    holdApprovals(batch.server);
    press("Enter");
    expect(title("rain")).toBeInTheDocument();
    await waitFor(() => expect(count()).toContain("1 of 3 approved"));
    expect(screen.getByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(approvedOn(batch)).toEqual([]);
  });

  it("has the browser ask before the page is closed until the server has answered", async () => {
    const { server } = await openReview(three());
    const { refuse } = holdApprovals(server);
    expect(closesFreely()).toBe(true);
    press("Enter");
    await waitFor(() => expect(closesFreely()).toBe(false));
    await refuse("It was deleted.");
    await waitFor(() => expect(closesFreely()).toBe(true));
  });

  it("is sent even when the page goes before the browser had a connection for it", async () => {
    const { server } = await openReview(three());
    press("Enter");
    await waitFor(() =>
      expect(server.taken.filter(({ method }) => method === "PUT")).toHaveLength(1),
    );
    expect(server.taken.find(({ method }) => method === "PUT")?.keepalive).toBe(true);
  });

  it("doesn't wait for the listing before to be answered", async () => {
    const batch = await openReview(three());
    const { waiting } = holdApprovals(batch.server);
    press("Enter");
    await lookedAt();
    press("Enter");
    await waitFor(() => expect(waiting).toHaveLength(2));
    expect(count()).toContain("2 of 3 approved");
  });

  it("goes round to a listing passed over, and finishes on the last screen", async () => {
    const batch = await openReview(three(), "lake");
    press("Enter");
    expect(title("moth")).toBeInTheDocument();
    await lookedAt();
    press("Enter");
    expect(title("rain")).toBeInTheDocument();
    await lookedAt();
    fireEvent.click(main("Approve and finish"));
    expect(screen.getByRole("heading", { name: "All 3 approved" })).toBeInTheDocument();
    await waitFor(() => expect(approvedOn(batch)).toHaveLength(3));
  });
});

describe("a listing nobody has looked at", () => {
  it("isn't approved by a second press right after the first", async () => {
    const batch = await openReview(three());
    press("Enter");
    picturesCome();
    await passes(100);
    press("Enter");
    await passes(250);
    fireEvent.click(main("Approve and next"));
    expect(title("rain")).toBeInTheDocument();
    await waitFor(() => expect(approvedOn(batch)).toEqual(["moth"]));
  });

  it("isn't approved by an Enter that is held down", async () => {
    const batch = await openReview(three());
    press("Enter");
    picturesCome();
    for (let held = 0; held < 2000; held += 100) {
      await passes(100);
      press("Enter", { repeat: true });
    }
    expect(title("rain")).toBeInTheDocument();
    expect(approvedOn(batch)).toEqual(["moth"]);
  });

  it("isn't approved by an Enter held on the button itself", async () => {
    await openReview(three());
    const held = fireEvent.keyDown(main("Approve and next"), { key: "Enter", repeat: true });
    expect(held).toBe(false);
  });

  it("isn't approved before its images are there, which the button says after a moment", async () => {
    const batch = await openReview(three());
    press("Enter");
    expect(main("Approve and next")).toBeInTheDocument();
    await passes(600);
    expect(main("Loading images")).toHaveAttribute("aria-disabled", "true");
    press("Enter");
    fireEvent.click(main("Loading images"));
    expect(title("rain")).toBeInTheDocument();
    picturesCome();
    expect(main("Approve and next")).not.toHaveAttribute("aria-disabled");
    await waitFor(() => expect(approvedOn(batch)).toEqual(["moth"]));
  });

  it("isn't approved before its first image is there at its full size", async () => {
    const batch = await openReview(three());
    press("Enter");
    const wall = screen.getByRole("region", { name: "Images" });
    wall.querySelectorAll("img").forEach((tile) => fireEvent.load(tile));
    await passes(600);
    expect(main("Loading images")).toBeInTheDocument();
    press("ArrowRight");
    press("Escape");
    await passes(600);
    press("Enter");
    expect(title("rain")).toBeInTheDocument();
    expect(main("Loading images")).toBeInTheDocument();
    await waitFor(() => expect(approvedOn(batch)).toEqual(["moth"]));
  });

  it("is still one the seller has seen when they go back to its first image", async () => {
    const batch = await openReview(three());
    press("ArrowRight");
    press("Escape");
    press("Enter");
    expect(title("rain")).toBeInTheDocument();
    await waitFor(() => expect(approvedOn(batch)).toEqual(["moth"]));
  });

  it("is one the seller has seen, though an image of it is still coming large", async () => {
    const batch = await openReview(three());
    press("ArrowRight");
    press("Enter");
    expect(title("rain")).toBeInTheDocument();
    await waitFor(() => expect(approvedOn(batch)).toEqual(["moth"]));
  });

  it("isn't approved in the moment an approval elsewhere was taken back", async () => {
    const batch = await openReview([
      reviewListing("moth", { reviewed: true }),
      reviewListing("rain"),
    ]);
    batch.change("row-moth", (listing) => ({ ...listing, reviewed: false }));
    fireEvent.focus(window);
    await screen.findByRole("button", { name: "Approve and next" });
    press("Enter");
    await passes(50);
    expect(title("moth")).toBeInTheDocument();
    expect(approvedOn(batch)).toEqual([]);
  });
});

describe("a listing there is nothing to approve on", () => {
  const FLAGGED = { flags: [{ image: "folded-ivory", changed: false }] };

  it.each([
    ["Approved", { reviewed: true }],
    ["Held back until it's fixed", FLAGGED],
    [
      "Can't go to Etsy yet: Listing Images",
      { blocked: [{ part: "other" as const, where: "Listing Images", message: "None." }] },
    ],
  ])("says %s, and has Next go on", async (says, over) => {
    const batch = await openReview([reviewListing("moth", over), reviewListing("rain")]);
    expect(screen.getByText(says)).toBeInTheDocument();
    const before = approvedOn(batch);
    press("Enter");
    expect(title("rain")).toBeInTheDocument();
    expect(approvedOn(batch)).toEqual(before);
  });

  it("finishes when no other listing waits", async () => {
    await openReview([reviewListing("moth", FLAGGED), reviewListing("rain", { reviewed: true })]);
    fireEvent.click(main("Finish"));
    expect(
      screen.getByRole("heading", { name: "1 approved, 1 listing flagged" }),
    ).toBeInTheDocument();
  });

  it("passes over one with an image that didn't load, until it does", async () => {
    await openReview(three());
    const wall = within(screen.getByRole("region", { name: "Images" }));
    const tile = wall.getByRole("button", { name: "Look at Folded, Crimson" });
    const picture = tile.querySelector("img");
    fireEvent.error(picture as HTMLImageElement);
    expect(main("Next")).toBeInTheDocument();
    expect(screen.getByText("An image didn't load")).toBeInTheDocument();
    fireEvent.click(wall.getByRole("button", { name: "Retry Folded, Crimson" }));
    picturesCome();
    expect(main("Approve and next")).toBeInTheDocument();
  });

  it("isn't approved while a mockup lacks its layers, which buyers would see", async () => {
    const versions = { "folded-ivory": { scene: "s1", layered: "l1" } };
    await openReview([
      reviewListing("moth", { picture_versions: versions }),
      reviewListing("rain"),
    ]);
    const large = screen.getByRole("group", { name: "The image" });
    fireEvent.error(within(large).getByRole("img"));
    picturesCome();
    expect(main("Next")).toBeInTheDocument();
  });

  it("doesn't wait for what every listing of the batch has", async () => {
    await openReview(three());
    const guide = screen.getByRole("button", { name: "Size guide" });
    fireEvent.error(guide.querySelector("img") as HTMLImageElement);
    expect(main("Approve and next")).toBeInTheDocument();
  });
});

describe("Undo", () => {
  it("takes the last approval back and returns to that listing", async () => {
    const batch = await openReview(three());
    press("Enter");
    expect(await screen.findByText("Moth approved")).toBeInTheDocument();
    fireEvent.click(main("Undo"));
    expect(title("moth")).toBeInTheDocument();
    expect(main("Approve and next")).toBeInTheDocument();
    await waitFor(() => expect(count()).toContain("0 of 3 approved"));
    await waitFor(() =>
      expect(batch.server.sent("PUT", "/api/batches/spring/rows/row-moth/reviewed")).toHaveLength(
        2,
      ),
    );
    expect(approvedOn(batch)).toEqual([]);
  });

  it("is there for eight seconds", async () => {
    await openReview(three());
    press("Enter");
    picturesCome();
    await passes(7_900);
    expect(screen.getByText("Moth approved")).toBeInTheDocument();
    await passes(200);
    expect(screen.queryByText("Moth approved")).toBeNull();
  });

  it("stays on an approved listing for as long as that is on screen", async () => {
    const batch = await openReview([
      reviewListing("moth", { reviewed: true }),
      reviewListing("rain"),
    ]);
    await passes(10_000);
    fireEvent.click(main("Undo"));
    await waitFor(() => expect(approvedOn(batch)).toEqual([]));
    expect(title("moth")).toBeInTheDocument();
    expect(main("Approve and next")).toBeInTheDocument();
  });

  it("goes to the server after the approval it takes back", async () => {
    const batch = await openReview(three());
    const { waiting } = holdApprovals(batch.server);
    press("Enter");
    fireEvent.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(count()).toContain("0 of 3 approved"));
    expect(waiting).toHaveLength(1);
    // Refused, the approval has nothing left to say: the press after it wants the same.
    await act(async () => waiting.shift()?.(refusal(409, "No.")));
    await waitFor(() => expect(waiting).toHaveLength(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("a press the server refuses", () => {
  it("is put back after the seller has gone on, with its name and the way back", async () => {
    const batch = await openReview(three());
    const { refuse } = holdApprovals(batch.server);
    press("Enter");
    await waitFor(() => expect(count()).toContain("1 of 3 approved"));
    await refuse("It was deleted.");
    expect(screen.getByRole("alert")).toHaveTextContent("Moth wasn't approved. It was deleted.");
    expect(count()).toContain("0 of 3 approved");
    expect(title("rain")).toBeInTheDocument();

    fireEvent.click(main("Go back"));
    expect(title("moth")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent("Not approved. It was deleted.");
  });

  it("can be pressed again after a lost connection, which clears the message", async () => {
    const batch = await openReview(three());
    onlineManager.setOnline(false);
    onTestFinished(() => onlineManager.setOnline(true));
    batch.server.on("PUT", REVIEWED, () => {
      throw new TypeError("offline");
    });
    press("Enter");
    fireEvent.click(await screen.findByRole("button", { name: "Go back" }));
    expect(screen.getByRole("alert")).toHaveTextContent("The server could not be reached.");
    batch.server.on("PUT", REVIEWED, () => ({ rows: [{ id: "row-moth", reviewed: true }] }));
    await lookedAt();
    press("Enter");
    await waitFor(() => expect(count()).toContain("1 of 3 approved"));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("counts the others that failed with it", async () => {
    const batch = await openReview(three());
    const { waiting, refuse } = holdApprovals(batch.server);
    press("Enter");
    await lookedAt();
    press("Enter");
    await waitFor(() => expect(waiting).toHaveLength(2));
    await refuse("No.");
    await refuse("No.");
    expect(screen.getByRole("alert")).toHaveTextContent("Moth wasn't approved. No. 1 more failed");
  });

  it("is forgotten once the seller has been back to it", async () => {
    const batch = await openReview(three());
    const { refuse } = holdApprovals(batch.server);
    press("Enter");
    await refuse("No.");
    fireEvent.click(main("Go back"));
    press("j");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("has no way back to a listing that has left the batch", async () => {
    const batch = await openReview(three());
    batch.server
      .on("PUT", REVIEWED, () => refusal(404, "It was deleted."))
      .on("GET", "/api/batches/{batch_id}/review", () => review(batch.listings().slice(1)));
    press("Enter");
    await waitFor(() => expect(count()).toContain("0 of 2 approved"));
    expect(screen.getByRole("alert")).toHaveTextContent("Moth wasn't approved.");
    expect(screen.queryByRole("button", { name: "Go back" })).toBeNull();
  });
});

it("isn't put back by an older read that arrives after it, whose news is asked for again", async () => {
  const batch = await openReview(three());
  batch.change("row-lake", (listing) => ({ ...listing, reviewed: true }));
  const old = review(batch.listings());
  const reads: ((answer: unknown) => void)[] = [];
  batch.server.on("GET", "/api/batches/{batch_id}/review", () =>
    reads.length > 0 ? review(batch.listings()) : new Promise((done) => reads.push(done)),
  );
  fireEvent.focus(window);
  await waitFor(() => expect(reads).toHaveLength(1));
  press("Enter");
  await waitFor(() => expect(count()).toContain("2 of 3 approved"));
  reads[0]?.(old);
  await passes(50);
  expect(count()).toContain("2 of 3 approved");
});

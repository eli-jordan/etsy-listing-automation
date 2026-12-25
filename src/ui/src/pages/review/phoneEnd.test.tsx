import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewListing } from "../../api/batches";
import { runSummary } from "../../test/helpers";
import { goBack, goesBy, openOnPhone, pressMain, scrolls } from "../../test/phoneReview";
import { passes, picturesCome, reviewListing } from "../../test/review";
import { allSaved } from "../../test/reviewPage";
import { fakeRuns } from "../../test/runs";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(async () => {
  await allSaved();
  await waitFor(() => expect(window.history.state?.phoneSheet).toBeUndefined());
  vi.useRealTimers();
});

const CAFE = "Woman at a cafe, Ivory";
const OTHERS = [CAFE, "Clip", "Folded, Crimson"];
const done = (name: string) => reviewListing(name, { reviewed: true, deployable: true });
const flagged = (name: string, changed = false) =>
  reviewListing(name, { flags: [{ image: "folded-ivory", changed }] });

const heading = () => screen.getByRole("heading", { level: 2 }).textContent;
const card = (name: string) => within(screen.getByRole("article", { name }));
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const atEnd = (listings: ReviewListing[]) => openOnPhone(listings, { at: "end" });

describe("the last screen on a phone", () => {
  it("has the cards of what is held back over what is approved, and the way back", async () => {
    await atEnd([flagged("moth"), done("lake")]);
    expect(heading()).toBe("1 approved, 1 listing flagged");
    const moth = screen.getByRole("article", { name: "Moth" });
    const ready = screen.getByRole("list", { name: "Approved" });
    expect(moth.compareDocumentPosition(ready)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(card("Moth").getByRole("link", { name: "Edit this image" })).toHaveAttribute(
      "href",
      "/listings/moth/images/folded-ivory?review=spring%2Frow-moth&image=folded-ivory&end=1",
    );
    expect(screen.getByRole("link", { name: "Back to the batch" })).toHaveAttribute(
      "href",
      "/batches/spring",
    );
  });

  it("comes after the last approval, which can be taken back until the page is scrolled", async () => {
    const batch = await openOnPhone([reviewListing("moth"), done("lake")]);
    goesBy(...OTHERS);
    await pressMain();
    expect(heading()).toBe("All 2 approved");
    scrolls(25);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    await passes(460);
    fireEvent.click(button("Moth"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Moth");
    await waitFor(() => expect(batch.listings()[0]?.reviewed).toBe(true));
  });

  it("takes the last approval back on its listing", async () => {
    const batch = await openOnPhone([reviewListing("moth"), done("lake")]);
    goesBy(...OTHERS);
    await pressMain();
    fireEvent.click(button("Undo"));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Moth");
    await waitFor(() => expect(batch.listings()[0]?.reviewed).toBe(false));
  });

  it("opens a card's image across the phone, which Back closes", async () => {
    await atEnd([flagged("moth"), done("lake")]);
    fireEvent.click(card("Moth").getByRole("button", { name: "Folded, Ivory, larger" }));
    await passes(20);
    expect(screen.getByRole("dialog", { name: "Folded, Ivory" })).toBeInTheDocument();
    await goBack();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(heading()).toBe("1 approved, 1 listing flagged");
  });

  it("leads from the large image to its editor, whose way back is this screen", async () => {
    const { router } = await atEnd([flagged("moth"), done("lake")]);
    fireEvent.click(card("Moth").getByRole("button", { name: "Folded, Ivory, larger" }));
    await passes(20);
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("link", { name: "Edit" }));
    await screen.findByText("the editor");
    expect(router.state.location.search).toBe("?review=spring%2Frow-moth&image=folded-ivory&end=1");
  });
});

describe("a card on a phone", () => {
  it("approves nothing whose images haven't been seen, and leads to them", async () => {
    const { router } = await atEnd([reviewListing("moth"), done("lake")]);
    expect(card("Moth").queryByRole("button", { name: "Approve" })).toBeNull();
    fireEvent.click(card("Moth").getByRole("link", { name: "See all images" }));
    expect(router.state.location.pathname).toBe("/batches/spring/review/row-moth");
    picturesCome();
    await passes(10);
    goesBy(...OTHERS);
    await pressMain();
    expect(heading()).toBe("All 2 approved");
  });

  it("approves one whose others were seen, once its new image is on the card", async () => {
    const batch = await openOnPhone([reviewListing("moth"), done("lake")]);
    goesBy(...OTHERS);
    fireEvent.click(button("Flag"));
    await pressMain();
    expect(heading()).toBe("1 approved, 1 listing flagged");
    batch.change("row-moth", (listing) => ({
      ...listing,
      flags: [{ image: "folded-ivory", changed: true }],
      picture_versions: {
        ...listing.picture_versions,
        "folded-ivory": { scene: "drawn-anew", layered: null },
      },
    }));
    fireEvent.focus(window);
    expect(await screen.findByText("Image changed")).toBeInTheDocument();
    picturesCome();
    await passes(460);
    fireEvent.click(card("Moth").getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(heading()).toBe("All 2 approved"));
  });

  it("remembers what was seen while the seller was in the editor", async () => {
    const { router } = await openOnPhone([reviewListing("moth"), done("lake")]);
    goesBy(...OTHERS);
    await router.navigate("/listings/moth/images?review=spring%2Frow-moth");
    await screen.findByText("the editor");
    await router.navigate("/batches/spring/review/end");
    await screen.findByRole("article", { name: "Moth" });
    expect(card("Moth").getByRole("button", { name: "Approve" })).toBeInTheDocument();
  });
});

describe("Send on a phone", () => {
  it("says what stays behind over it, and opens the deploy page", async () => {
    await atEnd([flagged("moth"), done("lake")]);
    const runs = fakeRuns();
    expect(screen.getByText("Moth stays here until it's fixed.")).toBeInTheDocument();
    fireEvent.click(button(/^Send/));
    expect(runs.create).not.toHaveBeenCalled();
    await passes(1_000);
    fireEvent.click(button("Send 1 draft to Etsy"));
    expect(await screen.findByText("the deploy page")).toBeInTheDocument();
    expect(runs.create).toHaveBeenCalledOnce();
  });

  it("gives its place to a deploy that runs", async () => {
    await atEnd([done("lake")]);
    const runs = fakeRuns();
    runs.latest.mockResolvedValue(runSummary({ scope: "batch" }));
    fireEvent.focus(window);
    expect(await screen.findByRole("button", { name: /Planning…/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Send/ })).toBeNull();
  });
});

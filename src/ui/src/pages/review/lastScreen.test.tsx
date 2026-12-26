import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewListing } from "../../api/batches";
import { refusal } from "../../test/api";
import {
  image,
  lookedAt,
  passes,
  picturesCome,
  review,
  reviewListing,
  setupWith,
} from "../../test/review";
import { allSaved, openEnd, openReview, press } from "../../test/reviewPage";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => void vi.useRealTimers());

const REVIEWED = "/api/batches/{batch_id}/rows/{row}/reviewed";
const FOLDED = "folded-ivory";
const CAFE = "woman-at-a-cafe-ivory";
const flag = (id: string, changed = false) => ({ image: id, changed });

const done = (name: string) => reviewListing(name, { reviewed: true, deployable: true });
const flagged = (name: string, over: Partial<ReviewListing> = {}) =>
  reviewListing(name, { flags: [flag(FOLDED)], ...over });
const asks = (name: string, over: Partial<ReviewListing> = {}) =>
  reviewListing(name, {
    setup: setupWith({ pricing: { name: "Launch sale", about: "$19.99", state: "open" } }),
    ...over,
  });

const heading = () => screen.getByRole("heading", { level: 2 }).textContent;
const title = (name: string) => screen.queryByRole("heading", { name: `The title of ${name}` });
const cards = () =>
  screen.queryAllByRole("article").map((card) => within(card).getByRole("heading").textContent);
const card = (name: string) => within(screen.getByRole("article", { name }));
const ready = () =>
  within(screen.getByRole("list", { name: "Approved" }))
    .getAllByRole("button")
    .map((each) => each.textContent);
const click = (name: string, on: string) =>
  fireEvent.click(card(name).getByRole("button", { name: on }));
const at = ({ router }: Awaited<ReturnType<typeof openEnd>>) =>
  router.state.location.pathname + router.state.location.search;

describe("the last screen", () => {
  it("comes after the last listing that waits, with what is held back beside what is approved", async () => {
    await openReview([flagged("moth"), reviewListing("rain"), done("lake")], "rain");
    press("Enter");
    expect(heading()).toBe("2 approved, 1 listing flagged");
    expect(cards()).toEqual(["Moth"]);
    expect(ready()).toEqual(["Rain", "Lake"]);
    await allSaved();
  });

  it("has only the approved listings once nothing is held back, each of which opens", async () => {
    const page = await openEnd([done("moth"), done("lake")]);
    expect(heading()).toBe("All 2 approved");
    expect(cards()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Lake" }));
    expect(title("lake")).toBeInTheDocument();
    await lookedAt();
    fireEvent.click(screen.getByRole("button", { name: "Finish" }));
    expect(at(page)).toBe("/batches/spring/review/end");
  });

  it("goes back to the batch by its arrow", async () => {
    await openEnd([done("moth")]);
    expect(screen.getByRole("link", { name: "Back to the batch" })).toHaveAttribute(
      "href",
      "/batches/spring",
    );
  });

  it("says how many are still being drafted, which join when they are ready", async () => {
    const page = await openEnd([done("moth")]);
    let drafting = 2;
    page.server.on("GET", "/api/batches/{batch_id}/review", () =>
      review(drafting ? [done("moth")] : [done("moth"), reviewListing("rain")], { drafting }),
    );
    fireEvent.focus(window);
    expect(await screen.findByText("2 still being drafted")).toBeInTheDocument();
    drafting = 0;
    await passes(5_100);
    await waitFor(() => expect(cards()).toEqual(["Rain"]));
    expect(screen.queryByText(/still being drafted/)).toBeNull();
  });
});

describe("a card", () => {
  it("offers a flagged image to the editor, which comes back here, and to take the flag off", async () => {
    await openEnd([flagged("moth"), done("lake")]);
    const moth = card("Moth");
    expect(moth.getByText("Flagged")).toBeInTheDocument();
    expect(moth.getByText("Folded, Ivory")).toBeInTheDocument();
    expect(moth.getByRole("link", { name: "Edit this image" })).toHaveAttribute(
      "href",
      "/listings/moth/images?review=spring%2Frow-moth&image=folded-ivory&end=1",
    );
    expect(moth.queryByRole("button", { name: "Approve" })).toBeNull();
  });

  it("offers a flagged video to the full editor, and shows its still", async () => {
    const clip = image("video", "Clip");
    await openEnd([reviewListing("moth", { flags: [flag(clip.id)] })]);
    expect(card("Moth").getByRole("link", { name: "Open in full editor" })).toHaveAttribute(
      "href",
      `/listings/moth?review=spring%2Frow-moth&image=${encodeURIComponent(clip.id)}&end=1`,
    );
    expect(card("Moth").queryByRole("link", { name: "Edit this image" })).toBeNull();
    expect(document.querySelector("article canvas")).toBeInTheDocument();
    expect(document.querySelector("article video")).toBeNull();
  });

  it("goes with its approval, and the next one gets the focus", async () => {
    const page = await openEnd([reviewListing("moth"), flagged("rain"), reviewListing("lake")]);
    click("Moth", "Approve");
    await waitFor(() => expect(cards()).toEqual(["Rain", "Lake"]));
    expect(ready()).toEqual(["Moth"]);
    expect(heading()).toBe("1 approved, 1 listing flagged, 1 to approve");
    expect(screen.getByRole("article", { name: "Rain" })).toHaveFocus();
    await passes(500);
    click("Lake", "Approve");
    await waitFor(() => expect(cards()).toEqual(["Rain"]));
    expect(screen.getByRole("article", { name: "Rain" })).toHaveFocus();
    await waitFor(() => expect(page.listings()[2]?.reviewed).toBe(true));
  });

  it("isn't approved by the second click of the one before", async () => {
    const page = await openEnd([reviewListing("moth"), reviewListing("rain")]);
    click("Moth", "Approve");
    await waitFor(() => expect(cards()).toEqual(["Rain"]));
    picturesCome();
    click("Rain", "Approve");
    await allSaved();
    expect(page.listings().map(({ reviewed }) => reviewed)).toEqual([true, false]);
  });

  it("isn't approved before its image is there", async () => {
    const page = await openEnd([reviewListing("moth")]);
    fireEvent.error(card("Moth").getByRole("img"));
    click("Moth", "An image didn't load");
    fireEvent.click(card("Moth").getByRole("button", { name: "Retry Folded, Ivory" }));
    await passes(500);
    click("Moth", "Loading images");
    await passes(50);
    expect(page.listings()[0]?.reviewed).toBe(false);
    picturesCome();
    click("Moth", "Approve");
    await waitFor(() => expect(heading()).toBe("1 approved"));
    await allSaved();
  });

  it("says when a flag was taken off, until the page is left, and can put it back", async () => {
    const page = await openEnd([flagged("moth"), done("lake")]);
    const toggle = card("Moth").getByRole("button", { name: "Remove flag" });
    toggle.focus();
    fireEvent.click(toggle);
    expect(await screen.findByText("Flag removed")).toBeInTheDocument();
    expect(card("Moth").getByRole("button", { name: "Approve" })).toBeInTheDocument();
    expect(card("Moth").getByRole("button", { name: "Put the flag back" })).toHaveFocus();

    await passes(500);
    fireEvent.click(card("Moth").getByRole("link", { name: "See the listing" }));
    await lookedAt();
    await act(() => page.router.navigate("/batches/spring/review/end"));
    await lookedAt();
    click("Moth", "Put the flag back");
    expect(await screen.findByText("Flagged")).toBeInTheDocument();
    await waitFor(() => expect(page.listings()[0]?.flags).toEqual([flag(FOLDED)]));
  });

  it("has a changed image to approve or to edit again, beside one that is still flagged", async () => {
    await openEnd([reviewListing("moth", { flags: [flag(CAFE), flag(FOLDED, true)] })]);
    const [first, second] = card("Moth").getAllByRole("group");
    const [folded, cafe] = [within(first as HTMLElement), within(second as HTMLElement)];
    expect(folded.getByText("Image changed")).toBeInTheDocument();
    expect(folded.getByRole("link", { name: "Edit again" })).toBeInTheDocument();
    expect(cafe.getByRole("link", { name: "Edit this image" })).toBeInTheDocument();
    expect(card("Moth").queryByRole("button", { name: "Approve" })).toBeNull();
    fireEvent.click(cafe.getByRole("button", { name: "Remove flag" }));
    expect(await card("Moth").findByRole("button", { name: "Approve" })).toBeInTheDocument();
    await allSaved();
  });

  it("has what else to do about an image after what comes first", async () => {
    await openEnd([asks("moth", { flags: [flag(FOLDED, true)] }), flagged("rain")]);
    const offers = (name: string) =>
      [...screen.getByRole("article", { name }).querySelectorAll("a, button")]
        .map((each) => each.textContent)
        .filter((words) => words !== "");
    expect(offers("Moth")).toEqual([
      expect.stringContaining("Use Standard tee"),
      expect.stringContaining("Keep Launch sale"),
      "Pick a price first",
      "Edit again",
      "See the listing",
    ]);
    expect(offers("Rain").map((words) => words?.trim())).toEqual([
      "Edit this image",
      "Remove flag",
      "See the listing",
    ]);
    fireEvent.click(card("Rain").getByRole("button", { name: "Remove flag" }));
    await screen.findByText("Flag removed");
    expect(offers("Rain")).toEqual(["Approve", "Put the flag back", "See the listing"]);
    await allSaved();
  });

  it("waits with Approve for the answer to its question, and points at it", async () => {
    const page = await openEnd([asks("moth"), done("lake")]);
    click("Moth", "Pick a price first");
    expect(card("Moth").getByText("Pick a price first.")).toBeInTheDocument();
    click("Moth", "Keep Launch sale, $19.99");
    expect(await card("Moth").findByText("Launch sale kept")).toBeInTheDocument();
    expect(screen.getByRole("article", { name: "Moth" })).toHaveFocus();
    await passes(500);
    click("Moth", "Undo");
    expect(await card("Moth").findByText("price?", { exact: false })).toBeInTheDocument();
    await passes(500);
    click("Moth", "Use Standard tee, $24.99");
    expect(await card("Moth").findByText("Using Standard tee")).toBeInTheDocument();
    await passes(500);
    click("Moth", "Approve");
    await waitFor(() => expect(heading()).toBe("All 2 approved"));
    await waitFor(() => expect(page.listings()[0]?.reviewed).toBe(true));
  });

  it("asks nothing while an image is flagged", async () => {
    await openEnd([asks("moth", { flags: [flag(FOLDED)] })]);
    expect(card("Moth").queryByRole("group", { name: "Which price?" })).toBeNull();
    click("Moth", "Remove flag");
    expect(await card("Moth").findByRole("group", { name: "Which price?" })).toBeInTheDocument();
    await allSaved();
  });

  it.each([
    ["title", { title: "" }, "No title yet", "Write it"],
    ["lead", { lead: "" }, "No lead yet", "Write it"],
    [
      "title",
      { title: "x".repeat(141), images: [], setup: [] },
      "The title is over 140 characters",
      "Shorten it",
    ],
  ] as const)("has the %s written on the listing", async (part, over, says, does) => {
    const blocked = [{ part, where: "Details", message: "None." }];
    const page = await openEnd([
      reviewListing("moth", { ...over, blocked } as Partial<ReviewListing>),
      done("lake"),
    ]);
    expect(card("Moth").getByText(says)).toBeInTheDocument();
    fireEvent.click(card("Moth").getByRole("link", { name: does }));
    expect(at(page)).toBe(`/batches/spring/review/row-moth?write=${part}`);
    expect(document.activeElement).toHaveAttribute("data-field", part);
  });

  it("says what else keeps its listing from Etsy, for the full editor", async () => {
    const blocked = [{ part: "other" as const, where: "Images", message: "It has no images." }];
    await openEnd([reviewListing("moth", { blocked, images: [] })]);
    expect(card("Moth").getByText("Can't go to Etsy yet")).toBeInTheDocument();
    expect(card("Moth").getByText("It has no images.")).toBeInTheDocument();
    expect(card("Moth").getByRole("link", { name: "Open in full editor" })).toHaveAttribute(
      "href",
      "/listings/moth?review=spring%2Frow-moth&end=1",
    );
  });

  it("opens its listing at the flagged image", async () => {
    const page = await openEnd([
      reviewListing("moth", { flags: [flag("folded-crimson")] }),
      done("lake"),
    ]);
    fireEvent.click(card("Moth").getByRole("link", { name: "See the listing" }));
    expect(at(page)).toBe("/batches/spring/review/row-moth?image=folded-crimson");
    const left = within(screen.getByRole("group", { name: "The image" }));
    expect(left.getByRole("img", { name: "Folded, Crimson" })).toBeInTheDocument();
  });

  it("opens its image large, where it can be flagged", async () => {
    await openEnd([reviewListing("moth"), done("lake")]);
    click("Moth", "Folded, Ivory, larger");
    expect(screen.getByRole("dialog", { name: "Folded, Ivory" })).toHaveFocus();
    press("f");
    await waitFor(() => expect(heading()).toBe("1 approved, 1 listing flagged"));
    press("Escape");
    expect(screen.queryByRole("dialog")).toBeNull();
    await allSaved();
  });

  it("comes back with the reason when its approval is refused", async () => {
    const page = await openEnd([reviewListing("moth"), done("lake")]);
    page.server.on("PUT", REVIEWED, () => refusal(409, "It was renamed."));
    click("Moth", "Approve");
    await screen.findByRole("article", { name: "Moth" });
    expect(card("Moth").getByRole("alert")).toHaveTextContent("Not approved. It was renamed.");
    expect(heading()).toBe("1 approved, 1 to approve");
  });
});

describe("the last approval", () => {
  it("can be taken back here, which returns to its listing", async () => {
    const page = await openReview([reviewListing("moth"), done("lake")]);
    press("Enter");
    expect(await screen.findByText("Moth approved")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(title("moth")).toBeInTheDocument();
    await waitFor(() => expect(page.listings()[0]?.reviewed).toBe(false));
    await allSaved();
  });

  it("tells here when the server refused it, on the listing's card", async () => {
    const page = await openReview([reviewListing("moth"), done("lake")]);
    page.server.on("PUT", REVIEWED, () => refusal(409, "It was renamed."));
    press("Enter");
    await screen.findByRole("article", { name: "Moth" });
    expect(card("Moth").getByRole("alert")).toHaveTextContent("Not approved. It was renamed.");
  });

  it("tells here when a flag on an approved listing was refused, with the way to it", async () => {
    const page = await openReview([done("moth"), done("lake")]);
    const answers: ((answer: Response) => void)[] = [];
    page.server.on(
      "PUT",
      "/api/batches/{batch_id}/rows/{row}/flags",
      () => new Promise<Response>((answer) => answers.push(answer)),
    );
    press("f");
    await waitFor(() => expect(screen.getByRole("button", { name: "Finish" })).toBeInTheDocument());
    press("Enter");
    expect(cards()).toEqual(["Moth"]);
    await act(async () => answers[0]?.(refusal(409, "No.")));
    expect(await screen.findByRole("alert")).toHaveTextContent("Moth wasn't flagged. No.");
    expect(heading()).toBe("All 2 approved");
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(title("moth")).toBeInTheDocument();
  });
});

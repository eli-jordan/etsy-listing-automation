import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewListing } from "../../api/batches";
import { goesBy, main, openOnPhone, pressMain } from "../../test/phoneReview";
import { passes, picturesCome, reviewListing, setupWith } from "../../test/review";
import { allSaved, openBatch, openReview, press } from "../../test/reviewPage";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(async () => {
  await allSaved();
  vi.useRealTimers();
});

const at = ({ router }: { router: { state: { location: { pathname: string } } } }) =>
  router.state.location.pathname;
const END = "/batches/spring/review/end";
const lacks = (part: "title" | "lead" | "other") => ({
  part,
  where: "Details",
  message: `No ${part}.`,
});
const NO_TITLE = { title: "", blocked: [lacks("title")] };
const untitled = (name: string, over: Partial<ReviewListing> = {}) =>
  reviewListing(name, { ...NO_TITLE, ...over });
const ten = ["a", "b", "c", "d", "e", "f", "g", "h", "i", "j"];

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const isOn = (name: string) =>
  expect(screen.getByRole("navigation").querySelector("[aria-current]")).toHaveAccessibleName(
    new RegExp(`^${name}`, "i"),
  );
async function looked() {
  picturesCome();
  await passes(460);
}
async function skips() {
  await looked();
  fireEvent.click(button("Skip for now"));
  await passes(10);
}
async function approves() {
  await looked();
  press("Enter");
  await passes(10);
}
function write(name: "Title" | "Lead", value: string) {
  const field = screen.getByRole("textbox", { name });
  act(() => field.focus());
  fireEvent.change(field, { target: { value } });
  return field;
}

describe("a listing that lacks only its words", () => {
  it("is what the review of a batch without titles opens on, and each is skipped once", async () => {
    const page = await openBatch(ten.map((name) => untitled(name)));
    for (const name of ten) {
      isOn(name);
      expect(button("Write a title first")).toBeInTheDocument();
      await skips();
    }
    expect(at(page)).toBe(END);
    expect(screen.getAllByRole("article")).toHaveLength(10);
  });

  it.each([0, 5, 9])("comes in its turn among nine good ones, at place %i", async (place) => {
    const page = await openBatch(
      ten.map((name, at) => (at === place ? untitled(name) : reviewListing(name))),
    );
    for (const [at, name] of ten.entries()) {
      isOn(name);
      await (at === place ? skips() : approves());
    }
    expect(at(page)).toBe(END);
    expect(screen.getAllByRole("article")).toHaveLength(1);
  });

  it("makes the main button go on to it", async () => {
    await openReview([reviewListing("moth"), untitled("rain")]);
    expect(button("Approve and next")).toBeInTheDocument();
  });

  it("isn't gone to with a flag, nor with something the review can't mend", async () => {
    const page = await openBatch([
      reviewListing("moth"),
      untitled("rain", { flags: [{ image: "folded-ivory", changed: false }] }),
      untitled("lake", { blocked: [lacks("title"), lacks("other")] }),
    ]);
    isOn("moth");
    expect(button("Approve and finish")).toBeInTheDocument();
    await approves();
    expect(at(page)).toBe(END);
  });

  it("is asked about its price first, and then has its title written", async () => {
    await openBatch([
      reviewListing("moth", { reviewed: true }),
      untitled("rain", {
        setup: setupWith({ pricing: { name: "Launch sale", state: "open" } }),
      }),
    ]);
    isOn("rain");
    await looked();
    press("2");
    expect(button("Write a title first")).toBeInTheDocument();
  });

  it("is approved by the press that ends the writing", async () => {
    const page = await openBatch([untitled("moth"), untitled("rain")]);
    await looked();
    write("Title", "Written here");
    await passes(500);
    fireEvent.click(button("Approve and next"));
    await waitFor(() => isOn("rain"));
    await waitFor(() =>
      expect(page.listings()[0]).toMatchObject({ title: "Written here", reviewed: true }),
    );
  });
});

describe("a skipped listing", () => {
  it("isn't what a second click of the same press lands on", async () => {
    await openBatch([untitled("moth"), untitled("rain")]);
    await skips();
    fireEvent.click(button("Skip for now"));
    await passes(10);
    isOn("rain");
    expect(button("Write a title first")).toBeInTheDocument();
  });

  it("shows as it is to whoever goes to it", async () => {
    await openBatch([untitled("moth"), untitled("rain")]);
    await skips();
    press("k");
    isOn("moth");
    expect(button("Write a title first")).toBeInTheDocument();
    expect(button("Skip for now")).toBeInTheDocument();
  });

  it("has its title written from its card on the last screen", async () => {
    const page = await openBatch([untitled("moth"), untitled("rain")]);
    await skips();
    await skips();
    await passes(1_000);
    const moth = within(screen.getByRole("article", { name: "Moth" }));
    fireEvent.click(moth.getByRole("link", { name: "Write it" }));
    isOn("moth");
    fireEvent.keyDown(write("Title", "Written here"), { key: "Enter" });
    await allSaved();
    expect(button("Approve and finish")).toBeInTheDocument();
    await approves();
    expect(at(page)).toBe(END);
    expect(screen.getAllByRole("article")).toHaveLength(1);
  });

  it("is on the last screen with its flag when it is flagged as well", async () => {
    const page = await openBatch([untitled("moth"), reviewListing("rain")]);
    await skips();
    press("k");
    press("f");
    await looked();
    fireEvent.click(button("Next"));
    isOn("rain");
    await approves();
    expect(at(page)).toBe(END);
    const moth = within(screen.getByRole("article", { name: "Moth" }));
    expect(moth.getByText("Flagged")).toBeInTheDocument();
  });

  it("is gone to again once its title was written in the editor", async () => {
    const page = await openBatch([untitled("moth"), untitled("rain")]);
    await skips();
    await act(() => page.router.navigate("/listings/moth"));
    page.change("row-moth", (listing) => ({ ...listing, title: "Written there", blocked: [] }));
    await act(() => page.router.navigate("/batches/spring/review/row-moth"));
    await waitFor(() => expect(button("Approve and next")).toBeInTheDocument());
    press("j");
    isOn("rain");
    await skips();
    isOn("moth");
  });

  it("stays skipped through the editor, and is asked about when the review is opened anew", async () => {
    const page = await openBatch([untitled("moth"), untitled("rain"), untitled("lake")]);
    await skips();
    await act(() => page.router.navigate("/listings/rain"));
    await act(() => page.router.navigate("/batches/spring/review/row-rain"));
    await skips();
    await skips();
    expect(at(page)).toBe(END);
    await act(() => page.router.navigate("/batches/spring"));
    await act(() => page.router.navigate("/batches/spring/review"));
    isOn("moth");
  });
});

describe("a listing without a title on a phone", () => {
  const OTHERS = ["Woman at a cafe, Ivory", "Clip", "Folded, Crimson"];
  const heading = () => screen.getByRole("heading", { level: 1 }).textContent;

  it("has its images brought up once the title is there, and then is approved", async () => {
    const page = await openOnPhone([untitled("moth"), untitled("rain")]);
    expect(main()).toHaveTextContent("Write a title first");
    const title = write("Title", "Written here");
    // The field is left by the press on the button, whatever the button said until then.
    act(() => title.blur());
    fireEvent.click(main());
    await allSaved();
    expect(heading()).toBe("Moth");
    expect(main()).toHaveTextContent("See all images");
    expect(page.listings()[0]?.reviewed).toBe(false);
    goesBy(...OTHERS);
    expect(main()).toHaveTextContent("Approve and next");
    await pressMain();
    expect(heading()).toBe("Rain");
  });

  it("can be skipped, up to the last screen", async () => {
    const page = await openOnPhone([untitled("moth"), untitled("rain")]);
    await skips();
    expect(heading()).toBe("Rain");
    await skips();
    expect(at(page)).toBe(END);
  });
});

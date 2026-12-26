import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReviewListing } from "../../api/batches";
import {
  goBack,
  goesBy,
  main,
  openOnPhone,
  pressMain,
  shows,
  slipsOut,
} from "../../test/phoneReview";
import { image, passes, reviewListing, setupWith } from "../../test/review";
import { allSaved } from "../../test/reviewPage";
import { drag } from "../../test/touch";

beforeEach(() => void vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(async () => {
  await allSaved();
  // A closed sheet gives its entry back a moment later.
  await waitFor(() => expect(window.history.state?.phoneSheet).toBeUndefined());
  vi.useRealTimers();
});

const PRINT = { x: 50, y: 60, width: 40 };
const IMAGES = [
  { ...image("colour", "Folded", "Ivory"), print: PRINT },
  image("photo", "Woman at a cafe", "Ivory"),
  image("video", "Clip"),
  { ...image("colour", "Folded", "Crimson"), print: PRINT },
  image("shared", "Size guide"),
];
const two = (over: Partial<ReviewListing> = {}) => [
  reviewListing("moth", { images: IMAGES, ...over }),
  reviewListing("rain", { images: IMAGES }),
];

const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await passes(20);
};
const open = () => screen.queryByRole("dialog");
const inIt = () => within(screen.getByRole("dialog"));
const heading = () => screen.getByRole("heading", { level: 1, hidden: true }).textContent;

describe("the batch, from the bottom of a phone", () => {
  it("opens on a press of the count, with each listing by its name, and closes by Back", async () => {
    await openOnPhone(two());
    await press(/of 2 approved/);
    expect(open()).toHaveAccessibleName("Cottage & trail, spring");
    expect(inIt().getByRole("button", { name: "Moth" })).toHaveAttribute("aria-current", "true");
    expect(inIt().getByText("Rain")).toBeInTheDocument();
    await goBack();
    expect(open()).toBeNull();
    expect(heading()).toBe("Moth");
  });

  it("goes to the listing that is pressed, in place of this one", async () => {
    const { router } = await openOnPhone(two());
    await press(/of 2 approved/);
    fireEvent.click(inIt().getByRole("button", { name: "Rain" }));
    await waitFor(() => expect(heading()).toBe("Rain"));
    expect(open()).toBeNull();
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("hides the images under it, which don't count if they are gone as it closes", async () => {
    await openOnPhone(two());
    await press(/of 2 approved/);
    shows("Woman at a cafe, Ivory", 100);
    slipsOut("Woman at a cafe, Ivory");
    await goBack();
    expect(open()).toBeNull();
    expect(main()).toHaveTextContent("See all images");
  });
});

describe("the tags, from the bottom of a phone", () => {
  const field = () => inIt().getByRole("textbox", { name: "Add a tag" });

  it("are taken out and added to, and close by Back", async () => {
    const batch = await openOnPhone(two({ tags: ["moth shirt", "moon tee"] }));
    await press("2 tags");
    expect(open()).toHaveAccessibleName("2 tags");
    // The keyboard would be over the tags.
    expect(field()).not.toHaveFocus();
    fireEvent.click(inIt().getByRole("button", { name: "Remove moon tee" }));
    fireEvent.change(field(), { target: { value: "celestial, moth gift" } });
    fireEvent.keyDown(field(), { key: "Enter" });
    await waitFor(() => expect(open()).toHaveAccessibleName("3 tags"));
    await goBack();
    expect(open()).toBeNull();
    await waitFor(() =>
      expect(batch.listings()[0]?.tags).toEqual(["moth shirt", "celestial", "moth gift"]),
    );
  });

  const done = () => fireEvent.click(inIt().getByRole("button", { name: "Done" }));
  const beside = () => fireEvent.click(document.querySelector(".modal-backdrop") as HTMLElement);
  const types = (tags: string) => fireEvent.change(field(), { target: { value: tags } });

  it.each([
    ["Done", done],
    ["a press beside them", beside],
  ])("add what is in the field by %s, and say once what Etsy won't take", async (_, closes) => {
    const batch = await openOnPhone(two({ tags: ["moth shirt"] }));
    await press("1 tag");
    types("moon tee, moth shirt");
    closes();
    await waitFor(() => expect(batch.listings()[0]?.tags).toEqual(["moth shirt", "moon tee"]));
    expect(open()).toHaveAccessibleName("2 tags");
    expect(field()).toHaveValue("moth shirt");
    expect(inIt().getByRole("alert")).toHaveTextContent('"moth shirt" is already there.');
    closes();
    await passes(20);
    expect(open()).toBeNull();
  });

  it("say it of each text, and close when there is none left", async () => {
    await openOnPhone(two({ tags: ["moth shirt"] }));
    await press("1 tag");
    types("moth shirt");
    done();
    types("a tag that is much too long for Etsy");
    done();
    expect(inIt().getByRole("alert")).toBeInTheDocument();
    types("");
    done();
    await passes(20);
    expect(open()).toBeNull();
  });

  it("close by Back with such a tag too, which is there when they open again", async () => {
    await openOnPhone(two({ tags: ["moth shirt"] }));
    await press("1 tag");
    types("moth shirt");
    await goBack();
    expect(open()).toBeNull();
    await press("1 tag");
    expect(field()).toHaveValue("moth shirt");
    expect(inIt().getByRole("alert")).toHaveTextContent('"moth shirt" is already there.');
  });
});

describe("what a listing is made with", () => {
  const SEE = "See the files, sizes and prices";
  const kept = () =>
    two({ setup: setupWith({ pricing: { name: "Launch sale", about: "$19.99", state: "kept" } }) });
  const part = (name: string) => within(inIt().getByRole("region", { name }));

  it("opens as one sheet, with each part's file and what is in it", async () => {
    await openOnPhone(kept());
    await press(SEE);
    expect(open()).toHaveAccessibleName("Made with");
    expect(part("Garment").getByText("garment-profiles/heavy-tee.yaml")).toBeInTheDocument();
    expect(part("Description").getByText(/Soft cotton/)).toBeInTheDocument();
    expect(part("Price").getByText(/The batch's price is/)).toHaveTextContent("Standard tee");
    await goBack();
    expect(open()).toBeNull();
    expect(heading()).toBe("Moth");
  });

  it("opens the editor where a part is chosen, and Back is the listing", async () => {
    const { router } = await openOnPhone(kept());
    await press(SEE);
    fireEvent.click(part("Description").getByRole("button", { name: "Open in the editor" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/listings/moth/details"));
    expect(router.state.location.hash).toBe("#details-description-source");
    await act(() => router.navigate(-1));
    expect(heading()).toBe("Moth");
    expect(open()).toBeNull();
  });

  it("asks again about a part that was kept", async () => {
    const batch = await openOnPhone(kept());
    await press(SEE);
    expect(part("Garment").queryByRole("button", { name: "Choose again" })).toBeNull();
    fireEvent.click(part("Price").getByRole("button", { name: "Choose again" }));
    await passes(20);
    expect(open()).toBeNull();
    await waitFor(() => expect(batch.listings()[0]?.setup[2]?.state).toBe("open"));
  });

  it("can't be asked about again on an approved listing", async () => {
    await openOnPhone(kept().map((listing) => ({ ...listing, reviewed: true })));
    await press(SEE);
    expect(inIt().queryByRole("button", { name: "Choose again" })).toBeNull();
  });
});

describe("an image across the phone", () => {
  const says = () => inIt().getByRole("status").textContent;
  const row = () => within(inIt().getByRole("group", { name: "All images" }));
  const swipe = async (to: "left" | "right") => {
    const stage = document.querySelector("[data-stage] img, [data-stage] video") as HTMLElement;
    act(() => drag(stage, [200, 300], to === "left" ? [40, 300] : [360, 300]));
    await passes(240);
  };

  it("opens on a press, with its name and its place, and closes by Done and by Back", async () => {
    await openOnPhone(two());
    await press("Look at Woman at a cafe, Ivory");
    expect(says()).toBe("Moth, 1 of 5Woman at a cafe, Ivory");
    await press("Done");
    expect(open()).toBeNull();
    await press("Folded, Ivory, larger");
    expect(says()).toBe("Moth, 3 of 5First image, Ivory");
    await goBack();
    expect(open()).toBeNull();
    expect(heading()).toBe("Moth");
  });

  it("changes by a swipe and by the row, and stops at both ends", async () => {
    await openOnPhone(two());
    await press("Look at Woman at a cafe, Ivory");
    await swipe("right");
    expect(says()).toContain("1 of 5");
    await swipe("left");
    expect(says()).toBe("Moth, 2 of 5Clip");
    fireEvent.click(row().getByRole("button", { name: "Size guide" }));
    expect(says()).toBe("The same on all 2 listingsSize guide");
    await swipe("left");
    expect(says()).toContain("Size guide");
  });

  it("has been seen once it was there, and what is under it hasn't", async () => {
    await openOnPhone(two());
    await press("Look at Woman at a cafe, Ivory");
    goesBy("Folded, Crimson");
    await swipe("left");
    await press("Done");
    expect(main()).toHaveTextContent("1 more image");
    await press("Look at Clip");
    await swipe("left");
    await swipe("left");
    await press("Done");
    expect(main()).toHaveTextContent("Approve and next");
  });

  it("is flagged and brought close in it", async () => {
    const batch = await openOnPhone(two());
    await press("Look at Folded, Crimson");
    fireEvent.click(inIt().getByRole("button", { name: "Zoom" }));
    expect(open()?.querySelector("[style*=scale]")).not.toBeNull();
    fireEvent.click(inIt().getByRole("button", { name: "Whole" }));
    fireEvent.click(inIt().getByRole("button", { name: "Flag" }));
    expect(inIt().getByRole("button", { name: "Flagged" })).toBeInTheDocument();
    await waitFor(() => expect(batch.listings()[0]?.flags[0]?.image).toBe("folded-crimson"));
  });

  it("leads to its editor, and leaves the review's address with the image in it", async () => {
    const { router } = await openOnPhone(two());
    await press("Look at Folded, Crimson");
    const seen: string[] = [];
    router.subscribe(({ location }) => seen.push(location.pathname + location.search));
    fireEvent.click(inIt().getByRole("link", { name: "Edit" }));
    await screen.findByText("the editor");
    expect(seen).toEqual([
      "/batches/spring/review/row-moth?image=folded-crimson",
      "/listings/moth/images/folded-crimson?review=spring%2Frow-moth&image=folded-crimson",
    ]);
  });

  it("is open when the address names it, but for the first one, which is on the page", async () => {
    await openOnPhone(two(), { search: "?image=folded-crimson" });
    expect(says()).toContain("Crimson");
    await press("Done");
    expect(open()).toBeNull();
  });

  it("isn't opened for the first image", async () => {
    await openOnPhone(two(), { search: "?image=folded-ivory" });
    expect(open()).toBeNull();
  });

  it("shows the size guide, which has nothing to flag, from its own button", async () => {
    await openOnPhone(two());
    await press("Size and info");
    expect(says()).toContain("Size guide");
    expect(inIt().queryByRole("button", { name: "Flag" })).toBeNull();
  });

  it("plays a clip, one at a time, and shows the others by their stills", async () => {
    await openOnPhone(two());
    await press("Look at Woman at a cafe, Ivory");
    expect(document.querySelectorAll("video")).toHaveLength(0);
    await swipe("left");
    expect(document.querySelectorAll("video")).toHaveLength(1);
    await press("Done");
    expect(document.querySelectorAll("video")).toHaveLength(0);
  });

  it("takes no press on the button under it before it has been away for a moment", async () => {
    const batch = await openOnPhone(two());
    goesBy("Woman at a cafe, Ivory", "Clip", "Folded, Crimson");
    await press("Look at Folded, Crimson");
    await passes(460);
    fireEvent.click(inIt().getByRole("button", { name: "Done" }));
    fireEvent.click(main());
    await passes(50);
    expect(batch.listings()[0]?.reviewed).toBe(false);
    await pressMain();
    expect(heading()).toBe("Rain");
  });
});

import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ReviewListing } from "../../api/batches";
import { image, review, reviewListing, serveReview, setupWith } from "../../test/review";
import { renderAt } from "../../test/router";
import { ReviewPage } from "./ReviewPage";

const open = (at: string) =>
  renderAt(`/batches/spring/review${at}`, {
    "/batches/:id": <p>the batch page</p>,
    "/batches/:id/review/:row?": <ReviewPage />,
  });

/** The review of `listings`, opened at the first of them, once it shows. */
async function opened(listings: ReviewListing[]) {
  serveReview(() => review(listings));
  const page = open(`/${listings[0]?.row}`);
  await screen.findByRole("heading", { name: "Cottage & trail, spring" });
  return page;
}

const press = (key: string, init = {}) => fireEvent.keyDown(document.body, { key, ...init });
const pathOf = ({ router }: ReturnType<typeof open>) => router.state.location.pathname;
const title = (name: string) => screen.queryByRole("heading", { name: `The title of ${name}` });
const tiles = () => within(screen.getByRole("region", { name: "Images" }));
const large = () => screen.getByRole("group", { name: "The image" });
function imgIn(element: HTMLElement): HTMLImageElement {
  const img = element.querySelector("img");
  if (img === null) throw new Error("no picture there");
  return img;
}

const three = () => [reviewListing("moth"), reviewListing("rain"), reviewListing("lake")];

describe("the review's addresses", () => {
  it("open the first listing that waits", async () => {
    serveReview(() => review([reviewListing("moth", { reviewed: true }), reviewListing("rain")]));
    const page = open("");
    await waitFor(() => expect(title("rain")).toBeInTheDocument());
    expect(pathOf(page)).toBe("/batches/spring/review/row-rain");
  });

  it.each(["", "/end"])("open the last screen once no listing waits, from review%s", async (at) => {
    serveReview(() => review([reviewListing("moth", { reviewed: true })]));
    const page = open(at);
    expect(await screen.findByRole("heading", { name: "1 approved" })).toBeInTheDocument();
    expect(pathOf(page)).toBe("/batches/spring/review/end");
  });

  it("open a listing of the batch, and one of its images", async () => {
    serveReview(() => review(three()));
    open("/row-rain?image=folded-crimson");
    await waitFor(() => expect(title("rain")).toBeInTheDocument());
    expect(within(large()).getByRole("img", { name: "Folded, Crimson" })).toBeInTheDocument();
  });

  it("open a listing at what is flagged on it, which the batch page can't name", async () => {
    const flags = [
      { image: "woman-at-a-cafe-ivory", changed: true },
      { image: "folded-crimson", changed: false },
    ];
    serveReview(() => review([reviewListing("moth", { flags }), reviewListing("rain")]));
    const page = open("/row-moth?flagged=1");
    await waitFor(() => expect(title("moth")).toBeInTheDocument());
    expect(within(large()).getByRole("img", { name: "Folded, Crimson" })).toBeInTheDocument();
    expect(page.router.state.location.search).toBe("?image=folded-crimson");
  });

  it("open a listing whose flag is gone meanwhile at its first image", async () => {
    serveReview(() => review(three()));
    const page = open("/row-rain?flagged=1");
    await waitFor(() => expect(title("rain")).toBeInTheDocument());
    expect(page.router.state.location.search).toBe("");
  });

  it("say when there is no such batch, with the way to the others", async () => {
    serveReview(() => review([]));
    renderAt("/batches/autumn/review", { "/batches/:id/review/:row?": <ReviewPage /> });
    expect(await screen.findByRole("alert")).toHaveTextContent("no such batch");
    expect(screen.getByRole("link", { name: "Batches" })).toHaveAttribute("href", "/batches");
  });

  it("say when the batch has no such listing, with the way back to it", async () => {
    serveReview(() => review(three()));
    open("/row-gone");
    expect(await screen.findByText("That listing isn't in this batch")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the batch" })).toHaveAttribute(
      "href",
      "/batches/spring",
    );
    expect(screen.getByRole("link", { name: "Review the batch" })).toHaveAttribute(
      "href",
      "/batches/spring/review",
    );
  });

  it("have Back leave the review, however many listings were looked at", async () => {
    serveReview(() => review(three()));
    const page = renderAt("/batches/spring", {
      "/batches/:id": <p>the batch page</p>,
      "/batches/:id/review/:row?": <ReviewPage />,
    });
    await act(() => page.router.navigate("/batches/spring/review"));
    await waitFor(() => expect(title("moth")).toBeInTheDocument());
    press("j");
    press("j");
    expect(title("lake")).toBeInTheDocument();
    await act(() => page.router.navigate(-1));
    expect(await screen.findByText("the batch page")).toBeInTheDocument();
  });
});

describe("a listing", () => {
  it("shows its first image, its title and its lead", async () => {
    await opened(three());
    expect(within(large()).getByRole("img", { name: "Folded, Ivory" })).toBeInTheDocument();
    expect(within(large()).getByText("First image, Ivory")).toBeInTheDocument();
    expect(title("moth")).toBeInTheDocument();
    expect(screen.getByText("The lead of moth", { selector: "p" })).toBeInTheDocument();
  });

  it("has every image on one wall, with the flag of each but the one at the left", async () => {
    await opened(three());
    const names = tiles()
      .getAllByRole("button")
      .map((tile) => tile.getAttribute("aria-label") ?? tile.textContent);
    expect(names).toEqual([
      "Look at Woman at a cafe, Ivory",
      "Flag Woman at a cafe, Ivory",
      "Look at Clip",
      "Flag Clip",
      "Size guide",
      "Look at Folded, Ivory",
      "Look at Folded, Crimson",
      "Flag Folded, Crimson",
    ]);
    expect(tiles().getByRole("heading", { name: "2 colours" })).toBeInTheDocument();
    expect(tiles().getByText("Crimson")).toBeInTheDocument();
    expect(tiles().getByText(", first").parentElement).toHaveTextContent("Ivory, first");
  });

  it("opens in the full editor, which knows the way back", async () => {
    await opened(three());
    expect(screen.getByRole("link", { name: "Full editor" })).toHaveAttribute(
      "href",
      "/listings/moth?review=spring%2Frow-moth&image=folded-ivory",
    );
  });

  it("says in the header what it is made with, and how each part stands to the batch's", async () => {
    const setup = setupWith({
      description: { name: "Gift tee", state: "open" },
      pricing: { name: "Launch sale", about: "$19.99", state: "kept" },
    });
    await opened([reviewListing("moth", { setup })]);
    const parts = within(screen.getByRole("list", { name: "Made with" })).getAllByRole("listitem");
    expect(parts.map((part) => part.textContent)).toEqual([
      "Heavy tee, same as the batch",
      "Gift tee description, not the batch's",
      "Launch sale kept, $19.99",
    ]);
  });

  it("says when a title or a lead is missing", async () => {
    await opened([reviewListing("moth", { title: "", lead: "" })]);
    expect(screen.getByText("Write a title")).toBeInTheDocument();
    expect(screen.getByText("Write the lead")).toBeInTheDocument();
  });

  it("says why it can't be read, in place of its images", async () => {
    await opened([
      reviewListing("moth", {
        images: [],
        setup: [],
        blocked: [{ part: "other", where: "listing.yaml", message: "Line 3 isn't valid YAML." }],
      }),
    ]);
    expect(screen.getByText("No images yet")).toBeInTheDocument();
    expect(screen.getByText("Line 3 isn't valid YAML.")).toBeInTheDocument();
    expect(title("moth")).toBeInTheDocument();
  });

  it("has no wall and no arrows with a single image", async () => {
    await opened([reviewListing("moth", { images: [image("photo", "Cafe", "Ivory")] })]);
    expect(tiles().queryAllByRole("button")).toEqual([]);
    expect(screen.queryByRole("button", { name: "Next image" })).toBeNull();
  });
});

describe("going through the batch", () => {
  it("goes to the next and the previous listing with J and K, round the ends", async () => {
    const page = await opened(three());
    press("j");
    expect(title("rain")).toBeInTheDocument();
    expect(title("moth")).toBeNull();
    expect(pathOf(page)).toBe("/batches/spring/review/row-rain");
    press("k");
    press("k");
    expect(title("lake")).toBeInTheDocument();
    press("J");
    expect(title("moth")).toBeInTheDocument();
  });

  it("leaves the keys to a field, and to the browser's own shortcuts", async () => {
    await opened(three());
    press("j", { ctrlKey: true });
    press("j", { metaKey: true });
    const field = document.body.appendChild(document.createElement("input"));
    fireEvent.keyDown(field, { key: "j" });
    field.remove();
    expect(title("moth")).toBeInTheDocument();
  });

  it("has the whole batch as a strip, with the listing on screen marked", async () => {
    await opened(three());
    const strip = within(screen.getByRole("navigation", { name: "Listings in this batch" }));
    fireEvent.click(strip.getByRole("button", { name: "Lake" }));
    expect(title("lake")).toBeInTheDocument();
    expect(strip.getByRole("button", { current: true })).toHaveAccessibleName("Lake");
    expect(strip.getAllByRole("button")).toHaveLength(3);
  });

  it("counts the approved ones", async () => {
    await opened([reviewListing("moth"), reviewListing("rain", { reviewed: true })]);
    expect(screen.getByText("of 2 approved")).toHaveTextContent("1 of 2 approved");
  });

  it("announces the listing, and starts the keyboard at the page's start", async () => {
    await opened(three());
    screen.getByRole("button", { name: "Next image" }).focus();
    press("j");
    expect(screen.getByText("Rain, 2 of 3")).toHaveAttribute("role", "status");
    const page = document.activeElement;
    expect(page).toContainElement(screen.getByRole("link", { name: "Back to the batch" }));
    expect(page).toContainElement(title("rain"));
  });
});

describe("the image at the left", () => {
  const shown = () => imgIn(large()).alt;

  it("steps through the wall's order with the arrow keys, round the ends", async () => {
    await opened(three());
    press("ArrowRight");
    expect(shown()).toBe("Folded, Crimson");
    press("ArrowRight");
    expect(shown()).toBe("Size guide");
    press("ArrowRight");
    expect(shown()).toBe("Woman at a cafe, Ivory");
    press("ArrowRight");
    expect(within(large()).getByLabelText("Clip").tagName).toBe("VIDEO");
    press("ArrowLeft");
    expect(shown()).toBe("Woman at a cafe, Ivory");
  });

  it("is the one pressed on the wall, until its name or Esc brings the first back", async () => {
    await opened(three());
    const crimson = tiles().getByRole("button", { name: "Look at Folded, Crimson" });
    fireEvent.click(crimson);
    expect(shown()).toBe("Folded, Crimson");
    expect(crimson).toHaveAttribute("aria-current", "true");
    fireEvent.click(screen.getByRole("button", { name: "Crimson. Back to the first image" }));
    expect(shown()).toBe("Folded, Ivory");

    fireEvent.click(tiles().getByRole("button", { name: "Size guide" }));
    expect(shown()).toBe("Size guide");
    press("Escape");
    expect(shown()).toBe("Size guide");
    press("Escape");
    expect(shown()).toBe("Folded, Ivory");
  });

  it("is the first again on another listing", async () => {
    await opened(three());
    fireEvent.click(screen.getByRole("button", { name: "Next image" }));
    expect(shown()).toBe("Folded, Crimson");
    press("j");
    expect(shown()).toBe("Folded, Ivory");
  });
});

describe("a picture that doesn't load", () => {
  it("says so in its place and loads again on a press, with the rest there meanwhile", async () => {
    await opened(three());
    const tile = tiles().getByRole("button", { name: "Look at Folded, Crimson" });
    const failed = imgIn(tile);
    fireEvent.error(failed);
    expect(tiles().getByText("Didn't load")).toBeInTheDocument();
    expect(within(large()).getByRole("img", { name: "Folded, Ivory" })).toBeInTheDocument();
    expect(title("moth")).toBeInTheDocument();

    fireEvent.click(tiles().getByRole("button", { name: "Retry Folded, Crimson" }));
    expect(tiles().queryByText("Didn't load")).toBeNull();
    const again = imgIn(tile);
    expect(again).not.toBe(failed);
    expect(again).toHaveAttribute("src", failed.getAttribute("src"));
  });

  it("is forgotten on another listing", async () => {
    await opened(three());
    fireEvent.error(imgIn(large()));
    expect(within(large()).getByText("Didn't load")).toBeInTheDocument();
    press("j");
    expect(within(large()).queryByText("Didn't load")).toBeNull();
  });

  it("is the plain mockup, said to be, when only its layers can't be drawn", async () => {
    const versions = { "folded-ivory": { scene: "s1", layered: "l1" } };
    await opened([reviewListing("moth", { picture_versions: versions })]);
    expect(imgIn(large()).getAttribute("src")).toContain("layers=1");
    fireEvent.error(imgIn(large()));
    expect(imgIn(large()).getAttribute("src")).not.toContain("layers=1");
    expect(
      screen.getByText("The layers failed to render. This is the plain mockup."),
    ).toBeInTheDocument();
  });
});

describe("a batch that is still being drafted", () => {
  it("has nothing to review until a listing is", async () => {
    serveReview(() => review([], { drafting: 10 }));
    open("");
    expect(await screen.findByText("Nothing to review yet")).toBeInTheDocument();
    expect(screen.getByText("10 are being drafted.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to the batch" })).toBeInTheDocument();
  });

  it("is read again every five seconds, and gains the listings that are done", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let answer = review([reviewListing("moth")], { drafting: 1 });
    const server = serveReview(() => answer);
    open("/row-moth");
    await waitFor(() => expect(title("moth")).toBeInTheDocument());
    answer = review([reviewListing("moth"), reviewListing("rain")]);
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect(await screen.findByRole("button", { name: "Rain" })).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(server.sent("GET", "/api/batches/spring/review")).toHaveLength(2);
  });
});

it("reads the batch again when the seller comes back to the window", async () => {
  let answer = review(three());
  serveReview(() => answer);
  open("/row-moth");
  await waitFor(() => expect(title("moth")).toBeInTheDocument());
  answer = review([reviewListing("moth", { title: "A better title" }), reviewListing("rain")]);
  fireEvent.focus(window);
  expect(await screen.findByRole("heading", { name: "A better title" })).toBeInTheDocument();
});

it("opens the listing that took the place of one that left the batch", async () => {
  let listings = three();
  serveReview(() => review(listings));
  const page = open("/row-rain");
  await waitFor(() => expect(title("rain")).toBeInTheDocument());
  listings = listings.filter((each) => each.name !== "rain");
  fireEvent.focus(window);
  await waitFor(() => expect(title("lake")).toBeInTheDocument());
  expect(pathOf(page)).toBe("/batches/spring/review/row-lake");
});

it("asks for a wider window in a narrow one", async () => {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("940px"),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  serveReview(() => review(three()));
  open("/row-moth");
  await waitFor(() =>
    expect(screen.getByText("The review needs a wider window for now")).toBeInTheDocument(),
  );
  expect(screen.getByRole("link", { name: "Back to the batch" })).toBeInTheDocument();
  expect(title("moth")).toBeNull();
});

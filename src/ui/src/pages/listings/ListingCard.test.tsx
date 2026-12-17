import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fakeListings, listingDetail, listingSummary } from "../../test/listings";
import { ListingCard } from "./ListingCard";

const LAYERED =
  "/api/listings/take-a-hike/scene-preview" +
  "?template=flat-lay-01&colour=black&scale=editor&v=drawn-1&entry=lead&layers=1";

const asked: { src: string; onerror: (() => void) | null }[] = [];

beforeEach(() => {
  asked.length = 0;
  vi.stubGlobal(
    "Image",
    class {
      src = "";
      onerror = null;
      constructor() {
        asked.push(this);
      }
    },
  );
  fakeListings().getListing.mockResolvedValue(
    listingDetail({
      media: [
        { id: "lead", template: "flat-lay-01", colour: "black", layers: "./layers/lead.yaml" },
      ],
      picture_versions: { lead: { scene: "bare-1", layered: "drawn-1" } },
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

async function openSlideshow() {
  const { container } = render(
    <MemoryRouter>
      <ListingCard row={listingSummary()} count={undefined} onGesture={vi.fn()} />
    </MemoryRouter>,
  );
  const face = container.querySelector("img");
  expect(face).toHaveAttribute("loading", "lazy");
  expect(face?.getAttribute("src")).toContain("/api/files/designs/");
  expect(asked).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "View images of take-a-hike" }));
  return within(await screen.findByRole("dialog"));
}

it("opens the listing's images with their layers", async () => {
  const slideshow = await openSlideshow();
  expect(slideshow.getByAltText("flat-lay-01 · black")).toHaveAttribute("src", LAYERED);
});

it("shows the plain mockup when the layers can't be drawn", async () => {
  const slideshow = await openSlideshow();

  act(() => asked.find(({ src }) => src === LAYERED)?.onerror?.());

  expect(slideshow.getByAltText("flat-lay-01 · black")).toHaveAttribute(
    "src",
    LAYERED.replace("&layers=1", ""),
  );
});

it("switches to the lossless full-resolution scene when 1:1 is toggled", async () => {
  const slideshow = await openSlideshow();

  fireEvent.click(slideshow.getByRole("button", { name: "1:1" }));

  expect(slideshow.getByAltText("flat-lay-01 · black")).toHaveAttribute(
    "src",
    LAYERED.replace("&scale=editor", ""),
  );
});

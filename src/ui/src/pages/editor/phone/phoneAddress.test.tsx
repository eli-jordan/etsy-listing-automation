import { act, render, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import type { LightboxItem } from "../../../components/Lightbox";
import type { MediaEntry } from "../../../types";
import {
  addedTemplate,
  addKey,
  type ImagePageAddress,
  imageIndex,
  landingIndex,
  type PhoneAddress,
  PhoneAddressProvider,
  shownSection,
  useImagePage,
  usePhoneEditorAddress,
  usePhoneSection,
} from "./phoneAddress";

const MEDIA: MediaEntry[] = [
  { id: "tee-black", template: "tee", colour: "black" },
  "./spin.mp4",
  { id: "tee-ivory", template: "tee", colour: "ivory" },
];
const ITEMS = MEDIA.map((_, index) => ({ id: `item-${index}` }) as LightboxItem);

/** The shell's address and the images tab's page, as the editor holds them, read after each
 * render. */
interface Seen {
  address: PhoneAddress;
  page: ImagePageAddress;
}

type See = (seen: Partial<Seen>) => void;

function Page({ see }: { see: See }) {
  see({ page: useImagePage(MEDIA) });
  return null;
}

function Shell({ see, images }: { see: See; images: boolean }) {
  const address = usePhoneEditorAddress({
    media: MEDIA,
    items: ITEMS,
    images,
    flush: () => undefined,
  });
  see({ address });
  return (
    <PhoneAddressProvider value={address}>
      <Page see={see} />
    </PhoneAddressProvider>
  );
}

/** The listing's routes as the app has them: sections and image pages under the listing, whose
 * page stays mounted. */
async function open(path: string, { images = true } = {}) {
  const seen: Partial<Seen> = {};
  const shell = <Shell see={(now) => Object.assign(seen, now)} images={images} />;
  const router = createMemoryRouter(
    [
      {
        path: "/listings/:name",
        element: shell,
        children: [
          { path: "images/:entryId", element: null },
          { path: ":section", element: null },
        ],
      },
      {
        path: "/batches/:id/review/:row",
        element: null,
      },
      {
        path: "/listing-templates/:name",
        element: shell,
        children: [{ path: ":section", element: null }],
      },
    ],
    { initialEntries: [path] },
  );
  render(<RouterProvider router={router} />);
  await waitFor(() => expect(seen.address).toBeDefined());
  const go = (move: (now: Seen) => void) =>
    act(async () => {
      move(seen as Seen);
      await Promise.resolve();
    });
  const at = () => router.state.location.pathname;
  return { seen: seen as Seen, router, go, at, full: () => at() + router.state.location.search };
}

describe("an image page's key", () => {
  it("is the entry's id, or `@` and the position of an image with none", async () => {
    expect(imageIndex(MEDIA, "tee-ivory")).toBe(2);
    expect(imageIndex(MEDIA, "@2")).toBe(1);
    expect(imageIndex(MEDIA, "@9")).toBeNull();
    expect(imageIndex(MEDIA, "gone")).toBeNull();
  });

  it("names an add screen's template, and no gallery image", async () => {
    expect(addedTemplate(addKey("tee"))).toBe("tee");
    expect(imageIndex(MEDIA, addKey("tee"))).toBeNull();
    expect(addedTemplate("tee-black")).toBeNull();
    expect(addedTemplate("@2")).toBeNull();
    expect(addedTemplate(undefined)).toBeNull();
  });
});

describe("a section's address", () => {
  it("opens from the list, and Back steps back to it", async () => {
    const { seen, go, at } = await open("/listings/take-a-hike");
    expect(seen.address.section).toBeNull();
    await go((now) => now.address.openSection("pricing"));
    expect(at()).toBe("/listings/take-a-hike/pricing");
    expect(seen.address.section).toBe("pricing");
    await go((now) => now.address.closeSection());
    expect(at()).toBe("/listings/take-a-hike");
  });

  it("opened directly, closes to the listing in its place", async () => {
    const { seen, go, router, at } = await open("/listing-templates/tee/details");
    expect(seen.address.section).toBe("details");
    await go((now) => now.address.closeSection());
    expect(at()).toBe("/listing-templates/tee");
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("links a row to the section's address, marked as opened from the list", async () => {
    const { seen } = await open("/listings/take-a-hike/variants");
    expect(seen.address.sectionLink("images")).toEqual({
      to: { pathname: "/listings/take-a-hike/images", search: "" },
      state: { from: "list" },
    });
  });

  it("shows a section on a phone only where this kind of listing has it", () => {
    expect(shownSection({ section: "messages" }, true, "custom")).toBe("messages");
    expect(shownSection({ section: "messages" }, true, "stock")).toBeNull();
    expect(shownSection({ section: "design" }, true, "stock")).toBe("design");
    expect(shownSection({ section: "pricing" }, false, "stock")).toBeNull();
  });

  it("names the Listing images section under an image's page", async () => {
    const { seen } = await open("/listings/take-a-hike/images/tee-black");
    expect(seen.address.section).toBe("images");
    expect(seen.page.index).toBe(0);
  });
});

describe("an image page's address", () => {
  it("opens from the list, steps in place, and Back returns to the list", async () => {
    const { seen, go, router, at } = await open("/listings/take-a-hike/images");
    await go((now) => now.page.open(1));
    expect(at()).toBe("/listings/take-a-hike/images/@2");
    expect(seen.page).toMatchObject({ index: 1, back: "Images", routed: true });
    await go((now) => now.page.step(2));
    expect(at()).toBe("/listings/take-a-hike/images/tee-ivory");
    expect(router.state.historyAction).toBe("REPLACE");
    await go((now) => now.page.close());
    expect(at()).toBe("/listings/take-a-hike/images");
    expect(seen.page.key).toBeUndefined();
  });

  it("opened directly, closes to the Listing images section", async () => {
    const { go, router, at } = await open("/listings/take-a-hike/images/@3");
    await go((now) => now.page.close());
    expect(at()).toBe("/listings/take-a-hike/images");
    expect(router.state.historyAction).toBe("REPLACE");
  });

  it("closes once, and closes by itself when its image leaves the gallery", async () => {
    const { seen, go, at } = await open("/listings/take-a-hike/images/gone");
    expect(at()).toBe("/listings/take-a-hike/images");
    expect(seen.page.key).toBeUndefined();
    await go((now) => now.page.close());
    expect(at()).toBe("/listings/take-a-hike/images");
  });

  it("opens an add screen, which is no image's page", async () => {
    const { seen, go, at } = await open("/listings/take-a-hike/images");
    await go((now) => now.page.openAdd("tee"));
    expect(at()).toBe("/listings/take-a-hike/images/+tee");
    expect(seen.page).toMatchObject({ adding: "tee", index: null });
  });

  it("is held as state where images have no addresses", async () => {
    const { seen, go, at } = await open("/listing-templates/tee/images", { images: false });
    await go((now) => now.page.open(2));
    expect(at()).toBe("/listing-templates/tee/images");
    expect(seen.page).toMatchObject({ key: "tee-ivory", index: 2, routed: false });
    await go((now) => now.page.close());
    expect(seen.page.key).toBeUndefined();
  });
});

describe("the way back to a batch's review", () => {
  const FROM_REVIEW = "?review=b1%2Fr1&image=tee-black";
  const REVIEW = "/batches/b1/review/r1?image=tee-black";

  it("is the back of an image's page the review opened, whichever image is on it", async () => {
    const { seen, go, full } = await open(`/listings/take-a-hike/images/tee-black${FROM_REVIEW}`);
    expect(seen.page.back).toBe("review");
    await go((now) => now.page.step(2));
    expect(full()).toBe(`/listings/take-a-hike/images/tee-ivory${FROM_REVIEW}`);
    expect(seen.page.back).toBe("review");
    await go((now) => now.page.close());
    expect(full()).toBe(REVIEW);
  });

  it("is a step back when the review is what the page was opened over", async () => {
    const { go, router, full } = await open("/listings/take-a-hike");
    await act(() => router.navigate(REVIEW));
    const image = `/listings/take-a-hike/images/tee-black${FROM_REVIEW}`;
    await act(() => router.navigate(image, { state: { from: "review" } }));
    await go((now) => now.page.step(2));
    await go((now) => now.page.close());
    expect(full()).toBe(REVIEW);
    expect(router.state.historyAction).toBe("POP");
  });

  it("can be taken again after it was held for a save that failed", async () => {
    const { go, router, full } = await open(`/listings/take-a-hike/images/tee-black${FROM_REVIEW}`);
    router.getBlocker("save", ({ nextLocation }) => nextLocation.pathname.startsWith("/batches"));
    await go((now) => now.page.close());
    router.deleteBlocker("save");
    expect(full()).toContain("/images/tee-black");
    await go((now) => now.page.close());
    expect(full()).toBe(REVIEW);
  });

  it("stays in the address of every section, image and slideshow of the listing", async () => {
    const { seen, go, full } = await open(`/listings/take-a-hike${FROM_REVIEW}`);
    const at = (path: string) => expect(full()).toBe(`/listings/take-a-hike${path}${FROM_REVIEW}`);
    await go((now) => now.address.openSection("images"));
    at("/images");
    await go((now) => now.page.open(0));
    at("/images/tee-black");
    expect(seen.page.back).toBe("Images");
    await go((now) => now.page.close());
    at("/images");
    await go((now) => now.address.closeSection());
    at("");
    await go((now) => now.address.slideshow.show());
    await go((now) => now.address.slideshow.edit?.(2));
    at("/images/tee-ivory");
    expect(seen.page.back).toBe("Slideshow");
    await go((now) => now.page.close());
    at("");
  });

  it("is kept by the images list under a page opened directly from the batch's page", async () => {
    const { go, full } = await open("/listings/take-a-hike/images/tee-black?batch=b1");
    await go((now) => now.page.close());
    expect(full()).toBe("/listings/take-a-hike/images?batch=b1");
  });
});

describe("the slideshow", () => {
  it("is a history entry on the listing's address, which Back closes", async () => {
    const { seen, go, at } = await open("/listings/take-a-hike");
    await go((now) => now.address.slideshow.show());
    expect(seen.address.slideshow.open).toBe(true);
    expect(at()).toBe("/listings/take-a-hike");
    await go((now) => now.address.slideshow.hide());
    expect(seen.address.slideshow.open).toBe(false);
  });

  it("edits a picture on its page, whose Back returns to the slideshow on that picture", async () => {
    const { seen, go, at } = await open("/listings/take-a-hike");
    await go((now) => now.address.slideshow.show());
    await go((now) => now.address.slideshow.edit?.(0));
    expect(at()).toBe("/listings/take-a-hike/images/tee-black");
    expect(seen.page.back).toBe("Slideshow");
    // A step keeps the way back to the slideshow, which then reopens on the picture shown.
    await go((now) => now.page.step(2));
    expect(seen.page.back).toBe("Slideshow");
    await go((now) => now.page.close());
    expect(at()).toBe("/listings/take-a-hike");
    expect(seen.address.slideshow.open).toBe(true);
    expect(seen.address.slideshow.landing).toEqual({ id: "item-2", index: 2 });
  });

  it("has no Edit where images have no addresses", async () => {
    const { seen } = await open("/listing-templates/tee", { images: false });
    expect(seen.address.slideshow.edit).toBeUndefined();
  });

  it("reopens on the landing's picture, or the one now in its place", async () => {
    expect(landingIndex(ITEMS, { id: "item-1", index: 0 })).toBe(1);
    expect(landingIndex(ITEMS, { id: "gone", index: 7 })).toBe(2);
  });

  it("shows the list of sections to a head mounted without the shell", () => {
    const { result } = renderHook(() => usePhoneSection("custom"));
    expect(result.current.section).toBeNull();
    expect(() => result.current.close()).not.toThrow();
  });
});

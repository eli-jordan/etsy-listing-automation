import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Lightbox, type LightboxItem } from "./Lightbox";

const ITEMS: LightboxItem[] = [
  { id: "black", label: "black", url: "blob:black" },
  { id: "ivory", label: "ivory", url: "blob:ivory" },
  { id: "moss", label: "moss", url: "blob:moss" },
];

function setup(props: Partial<Parameters<typeof Lightbox>[0]> = {}) {
  const onIndexChange = vi.fn();
  const onClose = vi.fn();
  const onActualSizeChange = vi.fn();
  const view = render(
    <Lightbox
      items={ITEMS}
      index={1}
      actualSize={false}
      onActualSizeChange={onActualSizeChange}
      onIndexChange={onIndexChange}
      onClose={onClose}
      {...props}
    />,
  );
  return { ...view, onIndexChange, onClose, onActualSizeChange };
}

describe("Lightbox", () => {
  it("shows the item at the given index, and where it sits in the set", () => {
    setup();
    expect(screen.getByAltText("ivory")).toHaveAttribute("src", "blob:ivory");
    expect(screen.getByText("2 / 3")).toBeInTheDocument();
  });

  it("draws a design on the white or grey chosen for it, and remembers the choice", () => {
    localStorage.removeItem("lightbox-design-background");
    const design = { id: "design", label: "design", url: "blob:design", transparent: true };
    const items = [design, ITEMS[0] as LightboxItem];
    const { unmount } = setup({ items, index: 0 });
    const ground = screen.getByRole("group", { name: "Design background" });
    expect(within(ground).getByRole("button", { name: "White" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByAltText("design").className).toContain("[background:#ffffff]");

    fireEvent.click(within(ground).getByRole("button", { name: "Grey" }));
    expect(screen.getByAltText("design").className).toContain("[background:#444444]");
    unmount();

    // Open again: the grey is kept.
    setup({ items, index: 0 });
    expect(screen.getByAltText("design").className).toContain("[background:#444444]");
  });

  it("offers no background choice on a picture that isn't a bare design", () => {
    setup();
    expect(screen.queryByRole("group", { name: "Design background" })).toBeNull();
    expect(screen.getByAltText("ivory").className).not.toContain("[background:");
  });

  it("arrow keys walk the set and wrap", () => {
    const { onIndexChange } = setup();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onIndexChange).toHaveBeenLastCalledWith(2);
    fireEvent.keyDown(window, { key: "ArrowLeft" });
    expect(onIndexChange).toHaveBeenLastCalledWith(0);
  });

  it("wraps past the ends rather than stopping", () => {
    const { onIndexChange } = setup({ index: 2 });
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onIndexChange).toHaveBeenLastCalledWith(0);
  });

  it("does not offer stepping through a set of one", () => {
    const { onIndexChange } = setup({ items: [ITEMS[0] as LightboxItem], index: 0 });
    expect(screen.queryByLabelText("Next preview")).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onIndexChange).not.toHaveBeenCalled();
  });

  it("closes on Escape and on a click that lands on the backdrop", () => {
    const { onClose, container } = setup();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("dialog"));
    expect(onClose).toHaveBeenCalledTimes(2);

    // A click on the image is not a click on the backdrop -- releasing a drag
    // inside the picture must not shut the thing you are studying.
    fireEvent.click(screen.getByAltText("ivory"));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(container.querySelector(".lightbox__stage--actual")).toBeNull();
  });

  it("closes on Escape after focus has left the dialog", () => {
    const { onClose } = setup();
    (document.activeElement as HTMLElement | null)?.blur();
    expect(screen.getByRole("dialog")).not.toContainElement(
      document.activeElement as HTMLElement | null,
    );
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("swaps in a fresh picture element on a step, so the old picture never lingers", () => {
    const { rerender } = setup();
    const before = screen.getByRole("img");
    rerender(
      <Lightbox
        items={ITEMS}
        index={2}
        actualSize={false}
        onActualSizeChange={vi.fn()}
        onIndexChange={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("img")).not.toBe(before);
  });

  it("1:1 is a toggle owned above, so it survives stepping between images", () => {
    const { onActualSizeChange } = setup();
    fireEvent.click(screen.getByRole("button", { name: "1:1" }));
    expect(onActualSizeChange).toHaveBeenCalledWith(true);
  });

  it("scrolls at true pixels rather than shrinking to fit", () => {
    const { container } = setup({ actualSize: true });
    expect(container.querySelector(".lightbox__stage--actual")).not.toBeNull();
    expect(screen.getByRole("button", { name: "1:1" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows the lighter url at fit-to-screen and switches to fullUrl at 1:1", () => {
    const paired: LightboxItem[] = [
      { id: "one", label: "one", url: "/scene?scale=editor", fullUrl: "/scene" },
    ];
    const { rerender } = setup({ items: paired, index: 0, actualSize: false });
    expect(screen.getByAltText("one")).toHaveAttribute("src", "/scene?scale=editor");

    rerender(
      <Lightbox
        items={paired}
        index={0}
        actualSize={true}
        onActualSizeChange={vi.fn()}
        onIndexChange={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByAltText("one")).toHaveAttribute("src", "/scene");
  });

  it("the buttons step the set and close it too", () => {
    const { onIndexChange, onClose } = setup();
    fireEvent.click(screen.getByLabelText("Previous preview"));
    expect(onIndexChange).toHaveBeenLastCalledWith(0);
    fireEvent.click(screen.getByRole("button", { name: /close/i }));
    expect(onClose).toHaveBeenCalled();
  });

  it("renders nothing for an index that is not in the set", () => {
    const { container } = setup({ index: 9 });
    expect(container.querySelector(".lightbox")).toBeNull();
  });
});

describe("Lightbox's preloading", () => {
  it("loads the pictures either side ahead of a step, wrapping, and skips videos", () => {
    const src = vi.spyOn(HTMLImageElement.prototype, "src", "set");
    try {
      setup({
        items: [...ITEMS, { id: "intro", label: "intro", url: "/intro.mp4", kind: "video" }],
        index: 0,
      });
      // Every image src set but the shown one's (black) is a preload. Two
      // either side of black: intro (a video, skipped) and moss behind, ivory
      // and moss ahead -- each fetched once.
      const preloads = src.mock.calls.map(([url]) => url).filter((url) => url !== "blob:black");
      expect(preloads.sort()).toEqual(["blob:ivory", "blob:moss"]);
    } finally {
      src.mockRestore();
    }
  });

  it("reveals the image only after it finishes loading and hides its placeholder", async () => {
    const paired: LightboxItem[] = [
      { id: "p", label: "p", url: "blob:unloaded-editor", placeholderUrl: "blob:cached-tile" },
    ];
    const { container } = setup({ items: paired, index: 0 });
    const img = screen.getByAltText("p");
    expect(img.className).toContain("opacity-0");
    expect(container.querySelector(".lightbox__placeholder")).toHaveAttribute(
      "src",
      "blob:cached-tile",
    );

    fireEvent.load(img);
    await waitFor(() => expect(img.className).toContain("opacity-100"));
    expect(container.querySelector(".lightbox__placeholder")).toBeNull();
  });

  it("on phone, avoids wrap-around at slide 0 and looks ahead past mounted slides once current loads", async () => {
    const originalMatchMedia = window.matchMedia;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("max-width"),
      media: query,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: vi.fn(),
      onchange: null,
    }));
    const src = vi.spyOn(HTMLImageElement.prototype, "src", "set");
    try {
      const five: LightboxItem[] = [
        { id: "s0", label: "s0", url: "blob:phone-0" },
        { id: "s1", label: "s1", url: "blob:phone-1" },
        { id: "s2", label: "s2", url: "blob:phone-2" },
        { id: "s3", label: "s3", url: "blob:phone-3" },
        { id: "s4", label: "s4", url: "blob:phone-4" },
      ];
      setup({ items: five, index: 0 });
      const beforeLoad = src.mock.calls.map(([url]) => url);
      expect(beforeLoad).not.toContain("blob:phone-4");
      expect(beforeLoad).not.toContain("blob:phone-2");

      fireEvent.load(screen.getByAltText("s0"));
      await waitFor(() => {
        const afterLoad = src.mock.calls.map(([url]) => url);
        expect(afterLoad).toContain("blob:phone-2");
        expect(afterLoad).toContain("blob:phone-3");
        expect(afterLoad).not.toContain("blob:phone-4");
      });
    } finally {
      src.mockRestore();
      window.matchMedia = originalMatchMedia;
    }
  });
});

describe("Lightbox, for a video", () => {
  it("plays a video item with the browser's own controls instead of drawing a picture", () => {
    setup({
      items: [...ITEMS, { id: "intro", label: "intro", url: "/intro.mp4", kind: "video" }],
      index: 3,
    });
    const clip = screen.getByLabelText("intro", { selector: "video" });
    expect(clip).toHaveAttribute("src", "/intro.mp4");
    expect(clip).toHaveAttribute("controls");
    expect(screen.queryByAltText("intro")).not.toBeInTheDocument();
  });
});

/** Edit from the slideshow (phone listing editor, plan P8): a caller's way into an image. */
describe("Lightbox's Edit", () => {
  const VIDEO: LightboxItem = { id: "intro", label: "intro", url: "/intro.mp4", kind: "video" };

  it("opens the picture on screen for editing", () => {
    const onEdit = vi.fn();
    setup({ onEdit });
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(onEdit).toHaveBeenCalledWith(1);
  });

  it("is not offered on a video", () => {
    setup({ items: [...ITEMS, VIDEO], index: 3, onEdit: vi.fn() });
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("is not offered on a picture the caller says it can't edit", () => {
    setup({ onEdit: vi.fn(), editable: (item) => item.id !== "ivory" });
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });

  it("is not offered without onEdit, so other callers stay as they are", () => {
    setup();
    expect(screen.queryByRole("button", { name: "Edit" })).toBeNull();
  });
});

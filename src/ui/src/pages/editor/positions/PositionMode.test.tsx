import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as calibrator from "../../../api/calibrator";
import { fakeCalibrator } from "../../../test/calibrator";
import * as preparationApi from "../../../api/preparation";
import { serveSettings, workspaceSettings } from "../../../test/settings";
import { listingDetail, fakeListings } from "../../../test/listings";
import type { ListingDetail, TemplateConfigState, TemplateSummary } from "../../../types";
import { must } from "../../../test/helpers";
import { drag as fingerDrag, onPhone } from "../../../test/touch";
import { ImagesTab } from "../ImagesTab";
import { type LiveRenderer, createLiveRenderer } from "./liveRenderer";
import { type Pose, type Quad, compose, decompose } from "./pose";

// jsdom has no WebGL. The shader itself runs in the browser layer.
vi.mock("./liveRenderer", () => ({ createLiveRenderer: vi.fn() }));

/**
 * Position mode on the Listing Images preview pane (interactions: *Entry and
 * the Adjust position switch*, *Adjusting*, *Multiple templates*, *Position
 * outside the limits*). The stage's rectangle is the photo's own size here,
 * so a pointer's client coordinates are photo pixels.
 */

const W = 480;
const H = 576;
/** An upright box from its top-left to its bottom-right corner. */
function rect(left: number, top: number, right: number, bottom: number): Quad {
  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ] as unknown as Quad;
}
const FOLDED_BOX = rect(100, 100, 300, 400);
const LEFT = rect(40, 100, 180, 300);
const RIGHT = rect(280, 100, 420, 300);

const photoWarp = {
  type: "photo-warp",
  config: { shade: { enabled: true, blend: "soft-light", opacity: 0.6 } },
} as TemplateConfigState["renderer"];

const CONFIGS: Record<string, TemplateConfigState> = {
  folded: { kind: "colour-matrix", labels: [], bounding_box: FOLDED_BOX, renderer: photoWarp },
  pair: {
    kind: "multiple",
    labels: [],
    colour_coverage: "exact",
    placements: [
      { id: "left-shirt", colour: "black", bounding_box: LEFT },
      { id: "right-shirt", colour: "white", bounding_box: RIGHT },
    ],
    renderer: photoWarp,
  } as TemplateConfigState,
  glossy: {
    kind: "single",
    labels: [],
    bounding_box: FOLDED_BOX,
    renderer: { type: "marigold" } as TemplateConfigState["renderer"],
  },
};

function summary(name: string, over: Partial<TemplateSummary> = {}): TemplateSummary {
  return {
    name,
    kind: must(CONFIGS[name]).kind,
    colours: ["black", "white"],
    photos: [],
    has_config: true,
    labels: [],
    status: "calibrated",
    status_reason: null,
    width: W,
    height: H,
    renderer: must(CONFIGS[name]).renderer.type,
    ...over,
  };
}

const LIMITS = { scale: { min: 0.8, max: 1.1 }, offset: 0.1, rotation: 15 };

const SIZE_CHART = {
  name: "size-chart.png",
  file: "common-media/size-chart.png",
  ref: "common-media/size-chart.png",
  kind: "image",
} as const;

function detail(over: Partial<ListingDetail> = {}): ListingDetail {
  return listingDetail({
    colors: ["black", "white"],
    design_content_hash: "d1",
    media: [
      { template: "folded", colour: "black" },
      { template: "folded", colour: "white" },
      { template: "pair", colour: null },
      { template: "glossy", colour: null },
      "common-media/size-chart.png",
    ],
    ...over,
  });
}

/** The listing with folded's design moved by `pose`; the rest of the pose is the template's. */
function folded(pose: Partial<Pose>): ListingDetail {
  const box = compose(FOLDED_BOX, { scale: 1, offsetX: 0, offsetY: 0, rotation: 0, ...pose });
  return detail({ template_positions: { folded: { bounding_box: box } } });
}

beforeEach(() => {
  vi.mocked(createLiveRenderer).mockReturnValue(null);
  fakeListings().listCommonMedia.mockResolvedValue([]);
  fakeListings().listListingMediaFiles.mockResolvedValue([]);
  fakeCalibrator().listTemplates.mockResolvedValue([
    summary("folded"),
    summary("pair"),
    summary("glossy"),
  ]);
  vi.spyOn(calibrator, "getTemplateConfig").mockImplementation((name) =>
    Promise.resolve({ config: must(CONFIGS[name]), modifiedAt: "", revision: "r1" }),
  );
  serveSettings(workspaceSettings({ template_positions: LIMITS }));
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue({
    left: 0,
    top: 0,
    width: W,
    height: H,
    right: W,
    bottom: H,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

interface Mounted {
  onUpdate: ReturnType<typeof vi.fn>;
  onFlush: ReturnType<typeof vi.fn>;
  rerender: (next: ListingDetail) => void;
  unmount: () => void;
}

function mount(listing: ListingDetail = detail()): Mounted {
  const onUpdate = vi.fn();
  const onFlush = vi.fn(() => Promise.resolve());
  const view = render(<ImagesTab detail={listing} onUpdate={onUpdate} onFlush={onFlush} />);
  return {
    onUpdate,
    onFlush,
    rerender: (next) =>
      view.rerender(<ImagesTab detail={next} onUpdate={onUpdate} onFlush={onFlush} />),
    unmount: view.unmount,
  };
}

async function selectTile(label: string) {
  const reel = document.querySelector<HTMLElement>(".reel__track");
  if (reel === null) throw new Error("no reel");
  fireEvent.click(await within(reel).findByRole("img", { name: label }));
}

/** The picture the preview pane is showing, whichever element draws it. */
function stagePicture(): string | null {
  const stage = document.querySelector(".preview-stage");
  const img = stage?.querySelector("img");
  return img?.getAttribute("src") ?? stage?.querySelector("image")?.getAttribute("href") ?? null;
}

const adjustSwitch = () => screen.findByRole("switch", { name: "Adjust position" });

async function adjust(label: string) {
  await selectTile(label);
  fireEvent.click(await adjustSwitch());
  return screen.findByRole("button", { name: /position — drag to move/ });
}

/** A pointer pressed on `target` at `from`, then moved through `moves`. */
function drag(target: Element, from: [number, number], ...moves: [number, number][]) {
  fireEvent.pointerDown(target, { clientX: from[0], clientY: from[1], pointerId: 1, button: 0 });
  for (const [x, y] of moves) {
    fireEvent.pointerMove(target, { clientX: x, clientY: y, pointerId: 1 });
  }
}

function release(target: Element, [x, y]: [number, number]) {
  fireEvent.pointerUp(target, { clientX: x, clientY: y, pointerId: 1 });
}

/** One arrow-key nudge, run past its debounce on fake timers. */
function nudge(box: HTMLElement, key: string) {
  vi.useFakeTimers();
  fireEvent.keyDown(box, { key });
  act(() => vi.advanceTimersByTime(400));
}

/** The pose the last save wrote for `template` (or a placement of it). */
function savedPose(onUpdate: Mounted["onUpdate"], box: Quad, path: string[]) {
  const positions = onUpdate.mock.lastCall?.[0].template_positions as Record<string, unknown>;
  const entry = path.reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], positions);
  return decompose(box, (entry as { bounding_box: Quad }).bounding_box).pose;
}

describe("the Adjust position switch", () => {
  it("is offered for a template entry in the listing, off to begin with", async () => {
    mount();
    await selectTile("folded · black");
    expect(await adjustSwitch()).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByRole("button", { name: /position — drag to move/ })).toBeNull();
  });

  it("is offered for a Marigold template too", async () => {
    mount();
    await selectTile("glossy");
    expect(await adjustSwitch()).toHaveAttribute("aria-checked", "false");
  });

  describe("on the image the tab was opened on", () => {
    const named = (template: string, colour: string | null) => ({ template, colour, id: "asked" });
    const others = [{ template: "folded", colour: "black" }];

    function open(entry: ReturnType<typeof named>) {
      const media = [...others, entry];
      render(
        <ImagesTab
          detail={detail({ media })}
          onUpdate={vi.fn()}
          opensOn={{ image: "asked", visit: "one" }}
        />,
      );
    }

    it("is on from the start, until it is pressed", async () => {
      open(named("folded", "white"));
      const control = await adjustSwitch();
      expect(control).toHaveAttribute("aria-checked", "true");
      fireEvent.click(control);
      expect(control).toHaveAttribute("aria-checked", "false");
      await selectTile("folded · black");
      await selectTile("folded · white");
      expect(await adjustSwitch()).toHaveAttribute("aria-checked", "false");
    });

    it("is off on every other image", async () => {
      open(named("folded", "white"));
      await adjustSwitch();
      await selectTile("folded · black");
      expect(await adjustSwitch()).toHaveAttribute("aria-checked", "false");
    });

    it("waits for a template that is still being prepared", async () => {
      fakeCalibrator().getPositionReadiness.mockResolvedValue({ ready: false, preparing: true });
      open(named("glossy", null));
      const control = await adjustSwitch();
      await waitFor(() => expect(control).toHaveAttribute("aria-checked", "false"));
      expect(control).toHaveAttribute("aria-disabled", "true");
    });
  });

  it("is absent for a file ref", async () => {
    fakeListings().listCommonMedia.mockResolvedValue([SIZE_CHART]);
    mount();
    await selectTile("folded · black");
    await adjustSwitch();
    await selectTile("size-chart");
    await waitFor(() =>
      expect(screen.queryByRole("switch", { name: "Adjust position" })).toBeNull(),
    );
  });

  it("turns off when another reel tile is selected", async () => {
    mount();
    await adjust("folded · black");
    await selectTile("folded · white");
    expect(await adjustSwitch()).toHaveAttribute("aria-checked", "false");
  });

  it("shows the composite of the saved listing, signed by the saved position", async () => {
    const { rerender } = mount();
    await selectTile("folded · black");
    const before = stagePicture();
    expect(before).toContain("scene-preview");

    const moved = compose(FOLDED_BOX, { scale: 0.9, offsetX: 0, offsetY: 0, rotation: 0 });
    rerender(
      detail({
        template_positions: { folded: { bounding_box: moved } },
        modified_at: "2026-09-17T10:05:00Z",
      }),
    );
    const after = stagePicture();
    expect(after).not.toEqual(before);
  });
});

describe("a Marigold template not ready for positions", () => {
  const ready = { ready: true, preparing: false };
  const preparing = { ready: false, preparing: true };
  const uncovered = { ready: false, preparing: false };
  const note = "This template is being prepared. Adjusting will be available soon.";

  async function refusedSwitch() {
    mount();
    await selectTile("glossy");
    const control = await adjustSwitch();
    await waitFor(() => expect(control).toHaveAttribute("aria-disabled", "true"));
    fireEvent.click(control);
    return control;
  }

  it("stays off and says why while preparation is running", async () => {
    fakeCalibrator().getPositionReadiness.mockResolvedValue(preparing);
    const queue = fakeCalibrator().queueCoverage.mockResolvedValue(null);
    const control = await refusedSwitch();
    expect(await screen.findByText(note)).toBeInTheDocument();
    expect(control).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByRole("button", { name: /position — drag to move/ })).toBeNull();
    expect(queue).not.toHaveBeenCalled();
  });

  it("starts the preparation it is waiting for when nothing is running", async () => {
    fakeCalibrator().getPositionReadiness.mockResolvedValue(uncovered);
    const queue = fakeCalibrator().queueCoverage.mockResolvedValue({
      id: "job",
    } as preparationApi.PreparationJob);
    await refusedSwitch();
    expect(await screen.findByText(note)).toBeInTheDocument();
    expect(queue).toHaveBeenCalledExactlyOnceWith("glossy");
  });

  it("says so when the preparation cannot start", async () => {
    fakeCalibrator().getPositionReadiness.mockResolvedValue(uncovered);
    fakeCalibrator().queueCoverage.mockResolvedValue(null);
    await refusedSwitch();
    expect(await screen.findByText(/could not start/)).toBeInTheDocument();
  });

  it("lets the switch work when the template's status cannot be read", async () => {
    const read = fakeCalibrator().getPositionReadiness.mockRejectedValue(new Error("offline"));
    mount();
    await selectTile("glossy");
    const control = await adjustSwitch();
    await waitFor(() => expect(read).toHaveBeenCalled());
    await act(async () => undefined);

    fireEvent.click(control);

    expect(control).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByText(note)).toBeNull();
  });

  it("works again, with the note gone, once the template is ready", async () => {
    const read = fakeCalibrator().getPositionReadiness.mockResolvedValue(preparing);
    const control = await refusedSwitch();
    await screen.findByText(note);
    read.mockResolvedValue(ready);
    await waitFor(() => expect(control).not.toHaveAttribute("aria-disabled"), {
      timeout: 5000,
    });
    expect(screen.queryByText(note)).toBeNull();
    fireEvent.click(control);
    expect(control).toHaveAttribute("aria-checked", "true");
  }, 8000);

  it("shows a placeholder for a picture it cannot load, then tries it again", async () => {
    const read = fakeCalibrator().getPositionReadiness.mockResolvedValue(ready);
    mount();
    await selectTile("glossy");
    await adjustSwitch();
    read.mockResolvedValue(preparing);
    fireEvent.error(must(document.querySelector(".preview-stage img")));
    expect(
      await screen.findByText("This picture will appear when preparation finishes"),
    ).toBeInTheDocument();
    read.mockResolvedValue(ready);
    await waitFor(() => expect(stagePicture()).not.toBeNull(), { timeout: 5000 });
  }, 8000);

  it("says a picture could not load when nothing is being prepared", async () => {
    fakeCalibrator().getPositionReadiness.mockResolvedValue(ready);
    mount();
    await selectTile("glossy");
    await adjustSwitch();
    fireEvent.error(must(document.querySelector(".preview-stage img")));
    expect(await screen.findByText("This picture could not load")).toBeInTheDocument();
  });
});

describe("adjusting a position", () => {
  it("shows handles but no ghost or Reset while the listing has no position", async () => {
    mount();
    await adjust("folded · black");
    expect(screen.getAllByLabelText("Drag to resize")).toHaveLength(4);
    expect(screen.getByLabelText("Drag to tilt")).toBeInTheDocument();
    expect(document.querySelector(".tp-ghost")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reset to template" })).toBeNull();
    expect(screen.getByText("Applies to all 2 folded colours in this listing")).toBeInTheDocument();
  });

  it("saves a move once, on pointer release", async () => {
    const { onUpdate, onFlush } = mount();
    const box = await adjust("folded · black");
    drag(box, [200, 250], [210, 250], [220, 235]);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(document.querySelector(".tp-overlay")).not.toBeNull();
    release(box, [220, 235]);

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onFlush).toHaveBeenCalledTimes(1);
    const pose = savedPose(onUpdate, FOLDED_BOX, ["folded"]);
    expect(pose.offsetX).toBeCloseTo(0.1, 6);
    expect(pose.offsetY).toBeCloseTo(-0.05, 6);
  });

  it("resizes uniformly from a corner and stops at the limit", async () => {
    const { onUpdate } = mount();
    await adjust("folded · black");
    const corner = must(screen.getAllByLabelText("Drag to resize")[2]);
    drag(corner, [300, 400], [400, 550]);
    release(corner, [400, 550]);
    expect(savedPose(onUpdate, FOLDED_BOX, ["folded"]).scale).toBeCloseTo(1.1, 6);
  });

  it("tilts in whole degrees", async () => {
    const { onUpdate } = mount();
    await adjust("folded · black");
    const handle = screen.getByLabelText("Drag to tilt");
    // 20 px right of the centre and 150 px above it: 7.59 degrees, rounded to 8.
    drag(handle, [200, 80], [220, 100]);
    release(handle, [220, 100]);
    expect(savedPose(onUpdate, FOLDED_BOX, ["folded"]).rotation).toBeCloseTo(8, 6);
  });

  it("debounces arrow-key nudges into one save", async () => {
    const { onUpdate } = mount();
    const box = await adjust("folded · black");
    vi.useFakeTimers();
    fireEvent.keyDown(box, { key: "ArrowRight" });
    fireEvent.keyDown(box, { key: "ArrowRight" });
    fireEvent.keyDown(box, { key: "ArrowDown", shiftKey: true });
    expect(onUpdate).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(400));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    const pose = savedPose(onUpdate, FOLDED_BOX, ["folded"]);
    expect(pose.offsetX).toBeCloseTo(0.02, 6);
    expect(pose.offsetY).toBeCloseTo(0.05, 6);
  });

  it("saves a nudge still waiting out its debounce when the tab closes", async () => {
    const { onUpdate, onFlush, unmount } = mount();
    const box = await adjust("folded · black");
    vi.useFakeTimers();
    fireEvent.keyDown(box, { key: "ArrowRight" });
    unmount();
    act(() => vi.advanceTimersByTime(400));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onFlush).toHaveBeenCalledTimes(1);
    expect(savedPose(onUpdate, FOLDED_BOX, ["folded"]).offsetX).toBeCloseTo(0.01, 6);
  });

  it("writes the template's own box as no entry", async () => {
    const { onUpdate } = mount(folded({ offsetX: 0.01 }));
    nudge(await adjust("folded · black"), "ArrowLeft");
    expect(onUpdate).toHaveBeenCalledWith({ template_positions: null });
  });

  it("shows the ghost and resets to the template by removing the entry", async () => {
    const moved = compose(FOLDED_BOX, { scale: 0.9, offsetX: 0.05, offsetY: 0, rotation: 4 });
    const positions = { folded: { bounding_box: moved }, pair: { placements: {} } };
    const { onUpdate, onFlush } = mount(detail({ template_positions: positions }));
    await adjust("folded · black");
    expect(document.querySelector(".tp-ghost")).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reset to template" }));
    expect(onUpdate).toHaveBeenCalledWith({ template_positions: { pair: { placements: {} } } });
    expect(onFlush).toHaveBeenCalled();
  });

  it("never shows the drag overlay with the switch off", async () => {
    mount();
    await selectTile("folded · black");
    await adjustSwitch();
    expect(document.querySelector(".tp-overlay")).toBeNull();
    expect(screen.queryAllByLabelText("Drag to resize")).toHaveLength(0);
  });
});

describe("the live scene", () => {
  const stageImages = () =>
    [...document.querySelectorAll(".tp-stage image")].map((i) => i.getAttribute("href") ?? "");
  const liveShown = () => document.querySelector(".tp-live--on") !== null;

  // jsdom has no `decode`, which is what keeps a real scene from loading here.
  afterEach(() => Reflect.deleteProperty(HTMLImageElement.prototype, "decode"));

  function gpu() {
    const drawn: LiveRenderer = {
      setPhoto: vi.fn(),
      setLayer: vi.fn(),
      clearLayers: vi.fn(),
      resize: vi.fn(),
      draw: vi.fn(),
      dispose: vi.fn(),
    };
    vi.mocked(createLiveRenderer).mockReturnValue(drawn);
    HTMLImageElement.prototype.decode = () => Promise.resolve();
    return drawn;
  }

  /** Adjust mode with the pictures uploaded. */
  async function adjustLive(drawn: LiveRenderer, label: string) {
    const box = await adjust(label);
    await waitFor(() => expect(drawn.setPhoto).toHaveBeenCalled());
    return box;
  }

  function move(box: HTMLElement, x: number) {
    fireEvent.pointerMove(box, { clientX: x, clientY: 250, pointerId: 1 });
  }

  it("without a GPU, draws the bare photo and the layer's artwork, not the old print", async () => {
    mount();
    const box = await adjust("folded · black");
    drag(box, [200, 250], [210, 250]);

    expect(stageImages().some((href) => href.includes("/api/files/templates/folded/"))).toBe(true);
    const artwork = document.querySelector(".tp-overlay image:last-child")?.getAttribute("href");
    expect(artwork).toContain("/scene-artwork?");
    expect(artwork).toContain("colour=black");
  });

  it("draws the live scene under the stage's SVG, never inside it, where Safari misplaces it", async () => {
    const drawn = gpu();
    mount();
    const box = await adjustLive(drawn, "folded · black");
    drag(box, [200, 250], [210, 250]);

    const stage = must(document.querySelector(".tp-stage"));
    expect(stage.querySelector("foreignObject")).toBeNull();
    const live = must(document.querySelector(".tp-live--on"));
    expect(live.tagName).toBe("CANVAS");
    expect(live.nextElementSibling).toBe(stage);
  });

  it("draws every move at once, and only once a position differs", async () => {
    const drawn = gpu();
    mount();
    const box = await adjustLive(drawn, "folded · black");
    drag(box, [200, 250]);
    expect(liveShown()).toBe(false);

    move(box, 210);
    expect(liveShown()).toBe(true);
    const first = vi.mocked(drawn.draw).mock.lastCall?.[2][0]?.quad;
    move(box, 215);
    const second = vi.mocked(drawn.draw).mock.lastCall?.[2][0]?.quad;

    expect(must(second)[0].x).toBeGreaterThan(must(first)[0].x);
    expect(document.querySelector(".tp-overlay")).toBeNull();
  });

  it("stays until the saved composite has loaded, then gives way to it", async () => {
    const drawn = gpu();
    const { onUpdate, rerender } = mount();
    const box = await adjustLive(drawn, "folded · black");
    drag(box, [200, 250], [215, 250]);
    release(box, [215, 250]);
    const saved = onUpdate.mock.lastCall?.[0] as Pick<ListingDetail, "template_positions">;

    // The optimistic document, then the response landing.
    rerender(detail(saved));
    expect(liveShown()).toBe(true);
    rerender(detail({ ...saved, modified_at: "2026-09-17T10:05:00Z" }));
    expect(liveShown()).toBe(true);

    fireEvent.load(must(document.querySelector(".tp-stage image")));
    expect(liveShown()).toBe(false);
  });

  it("prints a Photo warp template by its own shade, without masks", async () => {
    const drawn = gpu();
    mount();
    const box = await adjustLive(drawn, "folded · black");
    drag(box, [200, 250], [210, 250]);

    expect(vi.mocked(drawn.draw).mock.lastCall?.[1]).toEqual({
      kind: "photo-warp",
      blend: "soft-light",
      opacity: 0.6,
    });
    expect(vi.mocked(drawn.setLayer).mock.lastCall?.[2]).toBeNull();
  });

  it("cuts a Marigold template's print to its mask", async () => {
    const drawn = gpu();
    fakeCalibrator().getPositionReadiness.mockResolvedValue({
      ready: true,
      preparing: false,
    });
    mount();
    await adjustLive(drawn, "glossy");

    expect(vi.mocked(drawn.setLayer).mock.lastCall?.[2]).not.toBeNull();
  });

  it("uploads each placement of a multiple template and draws them all", async () => {
    const drawn = gpu();
    mount();
    const box = await adjustLive(drawn, "pair");
    drag(box, [100, 200], [105, 200]);

    expect(vi.mocked(drawn.setLayer).mock.calls.map(([id]) => id)).toEqual([
      "left-shirt",
      "right-shirt",
    ]);
    expect(vi.mocked(drawn.draw).mock.lastCall?.[2].map((layer) => layer.id)).toEqual([
      "left-shirt",
      "right-shirt",
    ]);
  });
});

describe("a multiple template", () => {
  it("edits the first placement and selects another by clicking it", async () => {
    const { onUpdate } = mount();
    await adjust("pair");
    expect(screen.getByText("Click the other shirt to switch")).toBeInTheDocument();
    expect(screen.getByText("right-shirt")).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole("button", { name: "Select right-shirt" }), {
      pointerId: 1,
      button: 0,
    });
    expect(screen.getByText("left-shirt")).toBeInTheDocument();

    nudge(screen.getByRole("button", { name: /position — drag to move/ }), "ArrowUp");
    expect(savedPose(onUpdate, RIGHT, ["pair", "placements", "right-shirt"]).offsetY).toBeCloseTo(
      -0.01,
      6,
    );
  });

  it("resets only the selected placement", async () => {
    const left = compose(LEFT, { scale: 0.9, offsetX: 0, offsetY: 0, rotation: 0 });
    const right = compose(RIGHT, { scale: 0.9, offsetX: 0, offsetY: 0, rotation: 0 });
    const { onUpdate } = mount(
      detail({
        template_positions: {
          pair: {
            placements: {
              "left-shirt": { bounding_box: left },
              "right-shirt": { bounding_box: right },
            },
          },
        },
      }),
    );
    await adjust("pair");
    fireEvent.click(screen.getByRole("button", { name: "Reset left-shirt" }));
    expect(onUpdate).toHaveBeenCalledWith({
      template_positions: { pair: { placements: { "right-shirt": { bounding_box: right } } } },
    });
  });
});

describe("a stored position outside the limits", () => {
  const STALE = { scale: 1.2, offsetX: -0.11 };

  it("opens in Position mode with a red box, a note and Fit within limits", async () => {
    const { onUpdate } = mount(folded(STALE));
    await selectTile("folded · black");
    expect(await adjustSwitch()).toHaveAttribute("aria-checked", "true");
    expect(document.querySelector(".tp-box--invalid")).not.toBeNull();
    expect(
      screen.getByText("Outside the limits since the template's box moved"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Fit within limits" }));
    const pose = savedPose(onUpdate, FOLDED_BOX, ["folded"]);
    expect(pose.scale).toBeCloseTo(1.1, 6);
    expect(pose.offsetX).toBeCloseTo(-0.1, 6);
    expect(await adjustSwitch()).toHaveAttribute("aria-checked", "true");
  });

  it("stays in Position mode once a nudge brings it within limits", async () => {
    const { onUpdate, rerender } = mount(folded(STALE));
    await selectTile("folded · black");
    const box = await screen.findByRole("button", { name: /position — drag to move/ });
    vi.useFakeTimers();
    fireEvent.keyDown(box, { key: "ArrowRight" });
    // The draft must not unmount the box under the keyboard mid-gesture.
    expect(document.contains(box)).toBe(true);
    act(() => vi.advanceTimersByTime(400));
    const saved = onUpdate.mock.lastCall?.[0] as {
      template_positions: ListingDetail["template_positions"];
    };
    rerender(detail({ template_positions: saved.template_positions ?? null }));

    expect(screen.getByRole("switch", { name: "Adjust position" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(document.querySelector(".tp-box--invalid")).toBeNull();
  });

  it("says so when the box is not a plain move, resize or tilt", async () => {
    const skewed = [...FOLDED_BOX] as unknown as Quad[number][];
    skewed[2] = { x: 330, y: 400 };
    mount(detail({ template_positions: { folded: { bounding_box: skewed as unknown as Quad } } }));
    await selectTile("folded · black");
    await waitFor(() =>
      expect(
        screen.getByText("Not a plain move, resize or tilt of the template's box"),
      ).toBeInTheDocument(),
    );
  });
});

describe("the gallery", () => {
  it("badges every tile of a template this listing positions", async () => {
    mount(folded({ scale: 0.9 }));
    await screen.findAllByRole("img", { name: "folded · black" });
    expect(screen.getAllByTitle("This listing positions the design on this template")).toHaveLength(
      2,
    );
  });
});

/** A phone adjusts in place, on the image page Adjust position is on (seller review 5). Held
 * sideways differs only in CSS, which the landscape browser tests cover. */
describe("on a phone", () => {
  beforeEach(() => onPhone({ reducedMotion: true }));
  afterEach(() => vi.unstubAllGlobals());

  const imagePage = () => screen.getByRole("dialog", { name: /^Image \d+ of \d+$/ });
  const card = () => within(within(imagePage()).getByRole("region", { name: "Mockup template" }));

  async function openPage(label: string) {
    fireEvent.click(await screen.findByRole("button", { name: `Open ${label}` }));
    return within(imagePage());
  }

  /** The image page of folded · black, adjusting: the box its stage moves. */
  async function adjustInPlace(listing?: ListingDetail) {
    const { onUpdate } = mount(listing);
    const page = await openPage("Folded · Black");
    fireEvent.click(await page.findByRole("button", { name: "Adjust position" }));
    const box = await page.findByRole("button", { name: /position — drag to move/ });
    return { page, box, onUpdate };
  }

  it("shows the gallery as a list, with no preview pane", async () => {
    mount();
    await screen.findByRole("button", { name: "Open Folded · Black" });
    expect(document.querySelector(".preview-pane")).toBeNull();
  });

  it("adjusts on the image page itself: the picture turns into the stage, the card holds Done", async () => {
    const { page } = await adjustInPlace();

    expect(screen.getAllByRole("dialog")).toEqual([imagePage()]);
    expect(page.getByRole("group", { name: "Folded · Black — position" })).toHaveClass("tp-stage");
    expect(page.queryByRole("img", { name: "Folded · Black" })).toBeNull();
    expect(card().getByRole("button", { name: "Reset to template" })).toBeDisabled();
    expect(card().queryByRole("button", { name: "Adjust position" })).toBeNull();
    expect(card().queryByRole("switch")).toBeNull();
    // The card says once that a position is the template's, in every colour.
    expect(
      card().getByText("Adjust position applies to every colour of this template."),
    ).toBeInTheDocument();
    expect(page.queryByText(/^Applies to all/)).toBeNull();

    fireEvent.click(card().getByRole("button", { name: "Done" }));
    expect(page.queryByRole("group", { name: /position$/ })).toBeNull();
    expect(page.getByRole("img", { name: "Folded · Black" })).toBeInTheDocument();
    expect(card().getByRole("button", { name: "Adjust position" })).toBeInTheDocument();
  });

  it("saves a move of the design on the picture to the template's position", async () => {
    const { box, onUpdate } = await adjustInPlace();
    drag(box, [200, 250], [210, 250], [220, 235]);
    release(box, [220, 235]);

    const pose = savedPose(onUpdate, FOLDED_BOX, ["folded"]);
    expect(pose.offsetX).toBeCloseTo(0.1, 6);
    expect(pose.offsetY).toBeCloseTo(-0.05, 6);
    expect(card().getByRole("button", { name: "Reset to template" })).toBeInTheDocument();
  });

  it("holds the picture's swipe and slideshow off while adjusting, and gives them back on Done", async () => {
    const { page } = await adjustInPlace();
    const stage = page.getByRole("group", { name: /position$/ });
    expect(stage).toHaveAttribute("data-swipe-ignore");
    expect(page.queryByRole("button", { name: /in the slideshow$/ })).toBeNull();

    act(() => fingerDrag(must(stage.parentElement), [400, 300], [60, 300]));
    fireEvent.click(stage);
    expect(imagePage()).toHaveAccessibleName("Image 1 of 5");
    expect(screen.queryByText("1 / 5")).toBeNull();

    fireEvent.click(card().getByRole("button", { name: "Done" }));
    const picture = must(page.getByRole("img", { name: "Folded · Black" }).parentElement);
    act(() => fingerDrag(picture, [400, 300], [60, 300]));
    expect(imagePage()).toHaveAccessibleName("Image 2 of 5");
  });

  it("resets a moved design from the card", async () => {
    await adjustInPlace(folded({ scale: 0.9, offsetX: 0.05, rotation: 4 }));
    fireEvent.click(card().getByRole("button", { name: "Reset to template" }));
    expect(screen.getAllByRole("dialog")).toEqual([imagePage()]);
  });

  it("leaves Position mode with its page: another image opens with its picture", async () => {
    await adjustInPlace();

    fireEvent.click(within(imagePage()).getByRole("button", { name: "Back to Images" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    const page = await openPage("Folded · White");
    expect(page.getByRole("img", { name: "Folded · White" })).toBeInTheDocument();
    expect(card().getByRole("button", { name: "Adjust position" })).toBeInTheDocument();
  });

  it("offers no Adjust position for a file, which has no design to position", async () => {
    fakeListings().listCommonMedia.mockResolvedValue([SIZE_CHART]);
    mount();
    const page = await openPage("Size Chart");
    expect(page.queryByRole("button", { name: "Adjust position" })).toBeNull();
  });
});

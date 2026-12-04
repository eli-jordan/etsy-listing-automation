import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as calibrator from "../api/calibrator";
import * as settingsApi from "../api/workspaceSettings";
import { must } from "../test/helpers";
import type { TemplateConfigState, TemplateSummary } from "../types";
import { createLiveRenderer } from "../pages/editor/positions/liveRenderer";
import type { Quad } from "../pages/editor/positions/pose";
import { type MockupChoice, MockupPicker } from "./MockupPicker";

// jsdom has no WebGL. The shader itself runs in the browser layer.
vi.mock("../pages/editor/positions/liveRenderer", () => ({ createLiveRenderer: vi.fn() }));

/**
 * The shared mockup picker (interactions: *Mockup*, *Proof mockup*): the
 * listing's proof mockup across the colours it sells, and an order's own
 * mockup in the one colour the buyer ordered.
 */

const W = 480;
const H = 576;
const BOX = [
  { x: 100, y: 100 },
  { x: 300, y: 100 },
  { x: 300, y: 400 },
  { x: 100, y: 400 },
] as unknown as Quad;
const DESIGN = "orders/4271093384/versions/v2.png";

const photoWarp = {
  type: "photo-warp",
  config: { shade: { enabled: true, blend: "soft-light", opacity: 0.6 } },
} as TemplateConfigState["renderer"];

function template(name: string, colours: string[], over: Partial<TemplateSummary> = {}) {
  return {
    name,
    kind: "colour-matrix",
    colours,
    photos: colours.map((colour) => ({ colour, file: `mockup-templates/${name}/${colour}.png` })),
    has_config: true,
    labels: [],
    status: "calibrated",
    status_reason: null,
    width: W,
    height: H,
    renderer: "photo-warp",
    ...over,
  } as TemplateSummary;
}

const TEMPLATES = [
  template("folded", ["white", "ivory", "crimson"], { labels: ["flat lay"] }),
  template("fence", ["bay", "berry"], { labels: ["outdoor"] }),
  template("porch", ["white", "ivory", "crimson", "blue-jean"]),
  template("studio", [], {
    kind: "single",
    photos: [{ colour: null, file: "mockup-templates/studio/scene.png" }],
  }),
  template("pair", [], {
    kind: "multiple",
    photos: [{ colour: null, file: "mockup-templates/pair/scene.png" }],
  }),
];

beforeEach(() => {
  vi.mocked(createLiveRenderer).mockReturnValue(null);
  vi.spyOn(calibrator, "listTemplates").mockResolvedValue(TEMPLATES);
  vi.spyOn(calibrator, "getTemplateConfig").mockResolvedValue({
    config: { kind: "colour-matrix", labels: [], bounding_box: BOX, renderer: photoWarp },
    modifiedAt: "",
    revision: "r1",
  });
  vi.spyOn(settingsApi, "getSettings").mockResolvedValue({
    template_positions: { scale: { min: 0.8, max: 1.1 }, offset: 0.1, rotation: 15 },
  } as unknown as settingsApi.WorkspaceSettings);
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
  vi.restoreAllMocks();
});

function row(name: string): HTMLElement {
  const title = screen
    .getAllByText(name, { selector: ".loc-tmpl__name" })
    .find((el) => el.textContent === name);
  return must(must(title).closest<HTMLElement>(".loc-tmpl"));
}

async function openRow(name: string): Promise<HTMLElement> {
  await screen.findByText(name, { selector: ".loc-tmpl__name" });
  if (!row(name).classList.contains("loc-tmpl--open")) {
    fireEvent.click(must(row(name).querySelector(".loc-tmpl__head")));
  }
  return row(name);
}

function badge(name: string): string | null {
  return row(name).querySelector(".loc-tmpl__count")?.textContent ?? null;
}

function preview(): URL {
  const img = must(document.querySelector(".preview-stage img"));
  return new URL(must(img.getAttribute("src")), window.location.origin);
}

const LISTING_COLOURS = ["white", "ivory", "crimson", "blue-jean"];

function listing(value: MockupChoice | null) {
  const onChange = vi.fn();
  const view = render(
    <MockupPicker
      mode="listing"
      colours={LISTING_COLOURS}
      design={DESIGN}
      value={value}
      onChange={onChange}
    />,
  );
  return { onChange, view };
}

function order(value: MockupChoice | null, listingDefault: MockupChoice) {
  const onChange = vi.fn();
  const element = (v: MockupChoice | null) => (
    <MockupPicker
      mode="order"
      colours={["ivory"]}
      design={DESIGN}
      value={v}
      listingDefault={listingDefault}
      onChange={onChange}
    />
  );
  const view = render(element(value));
  return { onChange, rerender: (v: MockupChoice | null) => view.rerender(element(v)) };
}

describe("the picker in listing mode", () => {
  it("offers a chip per colour the listing sells, striking through a colour with no photo", async () => {
    listing({ template: "folded" });
    const folded = await openRow("folded");

    const chips = within(folded).getAllByRole("button", { name: /white|ivory|crimson|blue-jean/ });
    expect(chips.map((c) => c.textContent)).toEqual(LISTING_COLOURS);
    const missing = within(folded).getByRole("button", { name: "blue-jean" });
    expect(missing).toBeDisabled();
    expect(missing).toHaveAttribute("title", "No blue-jean photo");
    expect(folded).toHaveTextContent(
      "No photo for blue-jean. Orders in that colour fall back to the next template that has one.",
    );
  });

  it("previews the chosen design on a template in the colour its chip names", async () => {
    listing({ template: "folded" });
    const folded = await openRow("folded");

    fireEvent.click(within(folded).getByRole("button", { name: "crimson" }));

    const url = preview();
    expect(url.pathname).toBe("/api/mockup-preview");
    expect(url.searchParams.get("design")).toBe(DESIGN);
    expect(url.searchParams.get("template")).toBe("folded");
    expect(url.searchParams.get("colour")).toBe("crimson");
    expect(
      screen.getByText("folded · crimson", { selector: ".preview-meta__title" }),
    ).toBeVisible();
  });

  it("marks the chosen template Proof default, and Use as proof mockup picks another", async () => {
    const { onChange } = listing({ template: "folded" });
    await openRow("folded");
    expect(badge("folded")).toBe("Proof default");
    expect(within(row("folded")).queryByRole("button", { name: "Use as proof mockup" })).toBeNull();

    const porch = await openRow("porch");
    fireEvent.click(within(porch).getByRole("button", { name: "Use as proof mockup" }));

    expect(onChange).toHaveBeenLastCalledWith({ template: "porch", position: null });
  });

  it("picks a template on click, with no Use button, when it selects on click", async () => {
    const onChange = vi.fn();
    render(
      <MockupPicker
        mode="listing"
        selectOnClick
        colours={LISTING_COLOURS}
        design={DESIGN}
        value={{ template: "folded" }}
        onChange={onChange}
      />,
    );
    const porch = await openRow("porch");

    expect(onChange).toHaveBeenLastCalledWith({ template: "porch", position: null });
    expect(within(porch).queryByRole("button", { name: "Use as proof mockup" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Use as proof mockup" })).toBeNull();

    onChange.mockClear();
    await openRow("fence");
    expect(onChange).not.toHaveBeenCalled();
  });

  it("says when a template has no photo in any colour the listing sells", async () => {
    listing({ template: "folded" });
    const fence = await openRow("fence");

    expect(fence).toHaveClass("loc-tmpl--dimmed");
    expect(fence).toHaveTextContent(
      "Photos in bay and berry only, none in this listing's colours.",
    );
    expect(within(fence).queryByRole("button", { name: "Use as proof mockup" })).toBeNull();
  });

  it("previews a saved position and resets it to the template's own box", async () => {
    const moved = BOX.map((p) => ({ x: p.x + 10, y: p.y })) as unknown as Quad;
    const { onChange } = listing({ template: "folded", position: { bounding_box: moved } });
    await openRow("folded");
    expect(JSON.parse(must(preview().searchParams.get("position")))).toEqual({
      bounding_box: moved,
    });

    fireEvent.click(await screen.findByRole("switch", { name: "Adjust position" }));
    fireEvent.click(await screen.findByRole("button", { name: "Reset to template" }));

    expect(onChange).toHaveBeenLastCalledWith({ template: "folded", position: null });
  });

  it("writes an adjusted position into the choice", async () => {
    const { onChange } = listing({ template: "folded" });
    await openRow("folded");

    fireEvent.click(await screen.findByRole("switch", { name: "Adjust position" }));
    const box = await screen.findByRole("button", { name: /position — drag to move/ });
    fireEvent.keyDown(box, { key: "ArrowRight" });

    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const choice = onChange.mock.lastCall?.[0] as MockupChoice;
    expect(choice.template).toBe("folded");
    const corners = (choice.position as { bounding_box: Quad }).bounding_box;
    expect(corners[0].x).toBeGreaterThan(BOX[0].x);
  });

  it("prints every colour on a template with one fixed photo, previewed without a colour", async () => {
    const { onChange } = listing({ template: "folded" });
    const studio = await openRow("studio");

    expect(studio).toHaveTextContent("One fixed photo, the same for every colour.");
    expect(preview().searchParams.get("colour")).toBeNull();
    expect(screen.getByText("studio", { selector: ".preview-meta__title" })).toBeVisible();
    expect(screen.getByText("mockup-templates/studio/scene.png")).toBeVisible();
    fireEvent.click(within(studio).getByRole("button", { name: "Use as proof mockup" }));

    expect(onChange).toHaveBeenLastCalledWith({ template: "studio", position: null });
  });

  it("says a template showing several colours carries none of its own, and offers no use", async () => {
    listing({ template: "folded" });
    const pair = await openRow("pair");

    expect(pair).toHaveTextContent(
      "One photo showing several colours at once — it carries no colour of its own.",
    );
    expect(within(pair).queryByRole("button", { name: "Use as proof mockup" })).toBeNull();
  });
});

describe("the picker in order mode", () => {
  const LISTING_DEFAULT: MockupChoice = { template: "folded", position: null };

  it("offers only the ordered colour", async () => {
    order(null, LISTING_DEFAULT);
    const folded = await openRow("folded");

    expect(
      within(folded)
        .getAllByRole("button", { pressed: true })
        .map((c) => c.textContent),
    ).toEqual(["ivory"]);
    expect(within(folded).queryByRole("button", { name: "white" })).toBeNull();
    expect(preview().searchParams.get("colour")).toBe("ivory");
  });

  it("dims a template with no photo in the ordered colour and says which it has", async () => {
    order(null, LISTING_DEFAULT);
    const fence = await openRow("fence");

    expect(fence).toHaveClass("loc-tmpl--dimmed");
    expect(fence).toHaveTextContent("Photos in bay and berry only, none in ivory.");
    expect(within(fence).queryByRole("button", { name: "Use for this order" })).toBeNull();
  });

  it("previews a dimmed template on a photo it has, with nothing to choose", async () => {
    order(null, LISTING_DEFAULT);
    await openRow("fence");

    expect(preview().searchParams.get("template")).toBe("fence");
    expect(preview().searchParams.get("colour")).toBe("bay");
    expect(screen.queryByRole("button", { name: "Use for this order" })).toBeNull();
  });

  it("starts from the listing default and marks a change This order", async () => {
    const { onChange, rerender } = order(null, LISTING_DEFAULT);
    await openRow("folded");
    expect(badge("folded")).toBe("Listing default");
    expect(screen.queryByRole("button", { name: "Reset to listing" })).toBeNull();

    const porch = await openRow("porch");
    fireEvent.click(within(porch).getByRole("button", { name: "Use for this order" }));
    expect(onChange).toHaveBeenLastCalledWith({ template: "porch", position: null });

    rerender({ template: "porch", position: null });
    expect(badge("porch")).toBe("This order");
    expect(badge("folded")).toBe("Listing default");
  });

  it("resets to the listing's mockup", async () => {
    const { onChange } = order({ template: "porch", position: null }, LISTING_DEFAULT);
    await openRow("porch");
    // The foot settles once Position mode has loaded the template.
    await screen.findByRole("switch", { name: "Adjust position" });

    fireEvent.click(screen.getByRole("button", { name: "Reset to listing" }));

    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});

describe("the picker locked", () => {
  const REASON = "Locked: the buyer approved this design.";

  function locked(value: MockupChoice | null) {
    const onChange = vi.fn();
    render(
      <MockupPicker
        mode="order"
        colours={["ivory"]}
        design={DESIGN}
        value={value}
        listingDefault={{ template: "folded", position: null }}
        onChange={onChange}
        locked={REASON}
      />,
    );
    return onChange;
  }

  it("says why, and still previews the order's mockup", async () => {
    locked({ template: "porch", position: null });

    expect(await screen.findByText(REASON)).toBeInTheDocument();
    await waitFor(() => expect(preview().searchParams.get("template")).toBe("porch"));
  });

  it("offers no change: no template to use, no reset and no position to adjust", async () => {
    const onChange = locked({ template: "porch", position: null });
    expect(await screen.findByRole("switch", { name: "Adjust position" })).toBeDisabled();
    const folded = await openRow("folded");

    const use = within(folded).getByRole("button", { name: "Use for this order" });
    expect(use).toBeDisabled();
    fireEvent.click(use);
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Reset to listing" })).not.toBeInTheDocument();
  });
});

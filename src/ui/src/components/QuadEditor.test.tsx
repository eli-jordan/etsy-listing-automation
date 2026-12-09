import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { must } from "../test/helpers";
import { BOX_A, BOX_B, box, loadImage, renderQuad } from "../test/quad";
import type { BoundingBox } from "../types";
import { QuadEditor } from "./QuadEditor";

/** A parent that applies each change, as the calibrator does, so a second
 * move sees the already-moved box in props. */
function ControlledQuad({
  onChangeBox,
}: {
  onChangeBox: (index: number, next: BoundingBox) => void;
}) {
  const [quad, setQuad] = useState(BOX_A);
  return (
    <QuadEditor
      imageUrl="preview.png"
      space={[400, 200]}
      boxes={[quad]}
      selectedIndex={0}
      onSelect={vi.fn()}
      onChangeBox={(index, next) => {
        onChangeBox(index, next);
        setQuad(next);
      }}
    />
  );
}

function renderControlled() {
  const onChangeBox = vi.fn();
  const { container } = render(<ControlledQuad onChangeBox={onChangeBox} />);
  loadImage();
  return { container, onChangeBox };
}

const canvas = () => screen.getByAltText("Rendered preview").parentElement as HTMLElement;

describe("QuadEditor", () => {
  it("renders no overlay until the image has loaded", () => {
    const { container } = renderQuad({}, { load: false });
    expect(container.querySelector(".quad-editor__overlay")).toBeNull();
  });

  it("puts the overlay in the template's space, not the displayed image's", () => {
    // The editor's canvas is a *downscaled* render, so the two differ. If the
    // overlay ever measured the image again, every box dragged on a real
    // template would be saved several times too small -- and nothing on
    // screen would look wrong while it happened.
    const { container } = renderQuad({ imageUrl: "preview.webp", space: [4000, 5000] });
    expect(must(container.querySelector(".quad-editor__overlay")).getAttribute("viewBox")).toBe(
      "0 0 4000 5000",
    );
  });

  it("renders one box group per box, once loaded", () => {
    const { container } = renderQuad({ boxes: [BOX_A, BOX_B] });
    expect(container.querySelectorAll(".quad-editor__box")).toHaveLength(2);
  });

  it("clicking a non-selected box calls onSelect with its index", () => {
    const { container, onSelect } = renderQuad({ boxes: [BOX_A, BOX_B] });
    fireEvent.click(must(container.querySelectorAll(".quad-editor__box")[1]));
    expect(onSelect).toHaveBeenCalledWith(1);
  });

  it("only the selected box shows drag handles", () => {
    const { container } = renderQuad({ boxes: [BOX_A, BOX_B], selectedIndex: 1 });
    expect(container.querySelectorAll(".quad-editor__handle")).toHaveLength(4);
    const groups = container.querySelectorAll(".quad-editor__box");
    expect(must(groups[0]).querySelectorAll(".quad-editor__handle")).toHaveLength(0);
    expect(must(groups[1]).querySelectorAll(".quad-editor__handle")).toHaveLength(4);
  });

  it("arrow key nudges the selected box by one pixel", () => {
    const { onChangeBox } = renderQuad();
    fireEvent.keyDown(canvas(), { key: "ArrowRight" });
    expect(onChangeBox).toHaveBeenCalledWith(0, box(1, 0, 101, 100));
  });

  it("shift+arrow nudges by the fast step", () => {
    const { onChangeBox } = renderQuad();
    fireEvent.keyDown(canvas(), { key: "ArrowDown", shiftKey: true });
    const [, nudged] = must(onChangeBox.mock.calls[0]);
    expect(must(nudged[0]).y).toBe(8);
  });

  it("a non-arrow key is a no-op", () => {
    const { onChangeBox } = renderQuad();
    fireEvent.keyDown(canvas(), { key: "a" });
    expect(onChangeBox).not.toHaveBeenCalled();
  });

  describe("the box context menu", () => {
    const MENU_W = 150;
    const MENU_H = 90;

    /** jsdom reports every rect as zero-sized, so the three things the
     * positioning measures -- the canvas, the menu, and the clipping ancestor
     * -- have to be given sizes for the test to mean anything.
     *
     * Patched on the prototype rather than per node, because the menu is
     * measured inside a layout effect the moment it mounts: there is no point
     * at which a test could hold the node and still be ahead of it.
     *
     * The clip box is deliberately *shorter* than the canvas. That gap is
     * what the first attempt at this got wrong -- it measured against the
     * canvas, so the vertical overflow went unnoticed.
     */
    function sizeEverything() {
      vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
        this: Element,
      ) {
        if (this.classList.contains("quad-editor__menu")) {
          const style = (this as HTMLElement).style;
          return new DOMRect(
            parseFloat(style.left || "0"),
            parseFloat(style.top || "0"),
            MENU_W,
            MENU_H,
          );
        }
        if (this.tagName.toLowerCase() === "svg") return new DOMRect(0, 0, 400, 400);
        return new DOMRect(0, 0, 400, 200);
      });
    }

    function openAt(clientX: number, clientY: number) {
      renderQuad({
        onDuplicateSelected: vi.fn(),
        onBringSelectedToFront: vi.fn(),
        onDeleteSelected: vi.fn(),
      });
      sizeEverything();
      fireEvent.contextMenu(must(document.querySelector(".quad-editor__box")), {
        clientX,
        clientY,
      });
      const menu = must(document.querySelector<HTMLElement>(".quad-editor__menu"));
      const left = parseFloat(menu.style.left);
      const top = parseFloat(menu.style.top);
      return { left, top, right: left + MENU_W, bottom: top + MENU_H, el: menu };
    }

    it("opens at the click, when there is room, with all three actions", () => {
      const menu = openAt(20, 20);
      expect([menu.left, menu.top]).toEqual([20, 20]);
      expect([...menu.el.querySelectorAll('[role="menuitem"]')].map((b) => b.textContent)).toEqual([
        "Duplicate",
        "Bring to front",
        "Delete ⌫",
      ]);
    });

    it("stays inside the clip box when opened near the far corner", () => {
      /* The bug: `.app__preview` clips its overflow, so a menu opening
       * right-and-down from the rightmost box had two of its three items cut
       * off -- "Delete" was unreachable for the last garment in a chart. */
      const menu = openAt(380, 190);
      expect(menu.right).toBeLessThanOrEqual(400);
      expect(menu.bottom).toBeLessThanOrEqual(200);
    });

    it("is not offered when the editor has no box actions", () => {
      renderQuad();
      fireEvent.contextMenu(must(document.querySelector(".quad-editor__box")), {
        clientX: 20,
        clientY: 20,
      });
      expect(document.querySelector(".quad-editor__menu")).toBeNull();
    });
  });
});

/** jsdom implements no SVG geometry, so the two calls the editor maps screen
 * pixels through have to be supplied. Identity, so image space *is* client
 * space and the arithmetic in the assertions stays readable. */
function stubSvgGeometry(): () => void {
  const proto = SVGSVGElement.prototype as unknown as {
    createSVGPoint: () => DOMPoint;
    getScreenCTM: () => DOMMatrix | null;
  };
  const original = { point: proto.createSVGPoint, ctm: proto.getScreenCTM };
  proto.createSVGPoint = () => {
    const p = { x: 0, y: 0, matrixTransform: () => ({ x: p.x, y: p.y }) };
    return p as unknown as DOMPoint;
  };
  proto.getScreenCTM = () => ({ inverse: () => ({}) }) as unknown as DOMMatrix;
  return () => {
    proto.createSVGPoint = original.point;
    proto.getScreenCTM = original.ctm;
  };
}

function useSvgGeometry() {
  let restore = () => {};
  beforeEach(() => {
    restore = stubSvgGeometry();
  });
  afterEach(() => restore());
}

const overlay = (container: HTMLElement) => must(container.querySelector(".quad-editor__overlay"));

const polygon = (container: HTMLElement, index = 0) =>
  must(container.querySelectorAll(".quad-editor__polygon")[index]);

const press = (target: Element, clientX: number, clientY: number, init: PointerEventInit = {}) =>
  fireEvent.pointerDown(target, { button: 0, clientX, clientY, pointerId: 1, ...init });

const move = (container: HTMLElement, clientX: number, clientY: number, init = {}) =>
  fireEvent.pointerMove(overlay(container), { pointerId: 1, clientX, clientY, ...init });

describe("sliding a whole box", () => {
  useSvgGeometry();

  const renderDraggable = () => renderQuad({ boxes: [BOX_A, BOX_B] });

  it("dragging inside a box translates all four corners by the same delta", () => {
    const { container, onChangeBox } = renderDraggable();
    press(polygon(container), 10, 10);
    move(container, 40, 25);
    expect(onChangeBox).toHaveBeenCalledWith(0, box(30, 15, 130, 115));
  });

  it("pressing a dimmed box selects it and drags that one", () => {
    const { container, onChangeBox, onSelect } = renderDraggable();
    press(polygon(container, 1), 0, 0);
    expect(onSelect).toHaveBeenCalledWith(1);

    move(container, 5, 0);
    expect(must(onChangeBox.mock.calls[0])[0]).toBe(1);
  });

  it("slides from the box as it was when the gesture started, not compounding", () => {
    // Measured from the live box, the same pointer position would move it again.
    const { container, onChangeBox } = renderControlled();
    press(polygon(container), 10, 10);
    move(container, 40, 25);
    move(container, 40, 25);
    fireEvent.pointerUp(overlay(container), { pointerId: 1 });

    const slid = box(30, 15, 130, 115);
    expect(onChangeBox.mock.calls).toEqual([
      [0, slid],
      [0, slid],
    ]);
  });

  // A cancelled touch sends no pointerup. A drag left behind moved the box
  // under the next touch anywhere on the photo.
  it.each([
    ["the pointer is released", (el: Element) => fireEvent.pointerUp(el, { pointerId: 1 })],
    [
      "the browser cancels the pointer",
      (el: Element) => fireEvent.pointerCancel(el, { pointerId: 1 }),
    ],
    [
      "the pointer loses capture",
      (el: Element) => fireEvent.lostPointerCapture(el, { pointerId: 1 }),
    ],
  ])("stops moving once %s", (_, end) => {
    const { container, onChangeBox } = renderDraggable();
    press(polygon(container), 0, 0);
    end(overlay(container));
    move(container, 90, 90);
    expect(onChangeBox).not.toHaveBeenCalled();
  });

  it("ignores a right-press, which is the context-menu gesture", () => {
    const { container, onChangeBox } = renderDraggable();
    press(polygon(container), 0, 0, { button: 2 });
    move(container, 90, 90);
    expect(onChangeBox).not.toHaveBeenCalled();
  });

  it("follows only the finger that started the drag", () => {
    const { container, onChangeBox } = renderDraggable();
    press(polygon(container), 0, 0);
    // A second finger lands on the other box: no new drag, and its moves and
    // release leave the first finger's drag alone.
    press(polygon(container, 1), 0, 0, { pointerId: 2 });
    move(container, 90, 90, { pointerId: 2 });
    fireEvent.pointerUp(overlay(container), { pointerId: 2 });
    expect(onChangeBox).not.toHaveBeenCalled();

    move(container, 5, 0);
    expect(must(onChangeBox.mock.calls[0])[0]).toBe(0);
  });
});

describe("the on-canvas box captions", () => {
  function renderLabelled(props: Parameters<typeof renderQuad>[0] = {}) {
    const onLabelChange = vi.fn();
    const view = renderQuad({
      boxes: [BOX_A, BOX_B],
      labels: ["black", ""],
      onLabelChange,
      labelPlaceholder: "assign colour…",
      labelSuggestions: ["ivory"],
      ...props,
    });
    return { ...view, onLabelChange };
  }

  const openCaption = () => {
    fireEvent.click(screen.getByRole("button", { name: "black" }));
    return screen.getByLabelText("Colour for box 1");
  };

  it("captions every box, and prompts on the ones with no colour", () => {
    renderLabelled();
    expect(screen.getByRole("button", { name: "black" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "assign colour…" })).toBeInTheDocument();
  });

  it("positions a caption under its box, in percentages of the image", () => {
    const { container } = renderLabelled();
    // BOX_A spans x 0-100 of a 400px-wide image, and reaches y 100 of 200.
    const caption = must(container.querySelector<HTMLElement>(".quad-editor__label"));
    expect(caption.style.left).toBe("12.5%");
    expect(caption.style.top).toBe("50%");
  });

  it("clicking a caption opens it for editing and reports what is typed", () => {
    const { onLabelChange } = renderLabelled();
    const field = openCaption();
    expect(field).toHaveFocus();

    fireEvent.change(field, { target: { value: "moss" } });
    expect(onLabelChange).toHaveBeenCalledWith(0, "moss");
  });

  it("Enter closes the editor", () => {
    renderLabelled();
    fireEvent.keyDown(openCaption(), { key: "Enter" });
    expect(screen.queryByLabelText("Colour for box 1")).not.toBeInTheDocument();
  });

  it("arrow keys typed into a caption do not nudge the box", () => {
    const onDeleteSelected = vi.fn();
    const { onChangeBox } = renderLabelled({ onDeleteSelected });
    const field = openCaption();
    fireEvent.keyDown(field, { key: "ArrowRight" });
    fireEvent.keyDown(field, { key: "Backspace" });
    expect(onChangeBox).not.toHaveBeenCalled();
    expect(onDeleteSelected).not.toHaveBeenCalled();
  });

  it.each([
    ["hiding the chrome hides the captions with the outlines", "none", 0],
    ["with only the selected outline shown, only its caption is", "selected", 1],
  ] as const)("%s", (_, outlines, count) => {
    const { container } = renderLabelled({ outlines });
    expect(container.querySelectorAll(".quad-editor__label")).toHaveLength(count);
    if (count) expect(screen.getByRole("button", { name: "black" })).toBeInTheDocument();
  });
});

describe("resizing a box from a corner", () => {
  useSvgGeometry();

  /** Grabs the bottom-right handle of BOX_A, whose opposite corner is the
   * origin, so a factor of `f` lands on numbers you can read straight off the
   * assertion. */
  const grabBottomRight = (container: HTMLElement) =>
    press(must(container.querySelectorAll(".quad-editor__handle")[2]), 100, 100);

  it.each([
    [
      "plain-drags one corner and leaves the other three alone",
      160,
      40,
      {},
      [
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 160, y: 40 },
        { x: 0, y: 100 },
      ],
    ],
    // Out along the diagonal to (200, 200): twice as far from the anchor at
    // the origin, so every corner doubles.
    [
      "shift-drag scales the whole box about the opposite corner",
      200,
      200,
      { shiftKey: true },
      box(0, 0, 200, 200),
    ],
    // The centre is (50,50) and the grabbed corner is 50 away on each axis;
    // (150,150) doubles that distance, so the box doubles around the centre.
    [
      "alt-drag scales about the box's own centre",
      150,
      150,
      { altKey: true },
      box(-50, -50, 150, 150),
    ],
  ])("%s", (_, x, y, keys, expected) => {
    const { container, onChangeBox } = renderQuad();
    grabBottomRight(container);
    move(container, x, y, keys);
    expect(onChangeBox).toHaveBeenLastCalledWith(0, expected);
  });

  it("scales from the box as it was when the gesture started, not compounding", () => {
    const { container, onChangeBox } = renderControlled();
    grabBottomRight(container);
    move(container, 200, 200, { shiftKey: true });
    move(container, 200, 200, { shiftKey: true });

    // A projection about a fixed anchor happens to land in the same place from
    // the live box too, so the sliding case above is the one that catches a
    // gesture reading live props; this one pins the callback sequence.
    const doubled = box(0, 0, 200, 200);
    expect(onChangeBox.mock.calls).toEqual([
      [0, doubled],
      [0, doubled],
    ]);
  });
});

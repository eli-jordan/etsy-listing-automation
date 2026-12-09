import { fireEvent, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { vi } from "vitest";
import { QuadEditor } from "../components/QuadEditor";
import type { BoundingBox, PhotoSpace } from "../types";

export type QuadProps = ComponentProps<typeof QuadEditor>;

/** The axis-aligned box with these edges, corners clockwise from top-left. */
export function box(left: number, top: number, right: number, bottom: number): BoundingBox {
  return [
    { x: left, y: top },
    { x: right, y: top },
    { x: right, y: bottom },
    { x: left, y: bottom },
  ];
}

export const BOX_A = box(0, 0, 100, 100);
export const BOX_B = box(200, 0, 300, 100);

/** The template photo's true pixel size, and the displayed image's too. */
export const SPACE: PhotoSpace = [400, 200];

export function loadImage() {
  const img = screen.getByAltText("Rendered preview");
  Object.defineProperty(img, "naturalWidth", { value: SPACE[0], configurable: true });
  Object.defineProperty(img, "naturalHeight", { value: SPACE[1], configurable: true });
  fireEvent.load(img);
}

/** A QuadEditor over BOX_A with its image loaded (unless `load` is false), and
 * the two required callbacks as mocks unless `props` brings its own. */
export function renderQuad(props: Partial<QuadProps> = {}, { load = true } = {}) {
  const onSelect = vi.fn<QuadProps["onSelect"]>();
  const onChangeBox = vi.fn<QuadProps["onChangeBox"]>();
  const view = render(
    <QuadEditor
      imageUrl="preview.png"
      space={SPACE}
      boxes={[BOX_A]}
      selectedIndex={0}
      onSelect={onSelect}
      onChangeBox={onChangeBox}
      {...props}
    />,
  );
  if (load) loadImage();
  return { ...view, onSelect, onChangeBox };
}

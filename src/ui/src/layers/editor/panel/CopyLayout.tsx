import type { Component, Copy } from "../../core/types";
import type { LayerEditor } from "../store";
import { NumberField, Row, Section, Slider } from "./controls";

const SMALLEST = 8;

/** Where a component copy stands. Its width, height and scale are one value: it keeps its shape. */
export function CopyLayout({
  editor,
  copy,
  component: {
    size: [width, height],
  },
}: {
  editor: LayerEditor;
  copy: Copy;
  component: Component;
}) {
  const { x, y, rotation = 0, scale = 1 } = copy;
  const set = (change: Partial<Copy>) =>
    editor.change({ [copy.id]: change }, { merge: `${copy.id}.${Object.keys(change).join()}` });
  const resize = (next: number) =>
    set({ scale: Math.round(Math.max(SMALLEST / Math.max(width, height), next) * 1e6) / 1e6 });
  const boxes = [
    ["X", x, "px", (next: number) => set({ x: next })],
    ["Y", y, "px", (next: number) => set({ y: next })],
    ["Width", width * scale, "px", (next: number) => resize(next / width)],
    ["Height", height * scale, "px", (next: number) => resize(next / height)],
    ["Scale", scale * 100, "%", (next: number) => resize(next / 100)],
  ] as const;
  return (
    <Section title="Layout">
      {boxes.map(([label, value, unit, onChange]) => (
        <Row key={label} label={label}>
          <NumberField label={label} value={value} unit={unit} onChange={onChange} />
        </Row>
      ))}
      <Row label="Rotation">
        <Slider
          label="Rotation"
          value={rotation}
          min={-180}
          max={180}
          step={1}
          unit="°"
          onChange={(next) => set({ rotation: Math.min(180, Math.max(-180, next)) })}
        />
      </Row>
    </Section>
  );
}

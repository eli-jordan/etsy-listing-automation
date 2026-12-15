import { useContext, useMemo } from "react";
import { Group, Layer, Stage } from "react-konva";
import type { LoadImage } from "../../core/build";
import { describeScene } from "../../core/describe";
import { newComponent } from "../../core/model";
import { needs, resolveNodes } from "../../core/resolve";
import type { Component } from "../../core/types";
import { SpecNode } from "../SpecNode";
import { useFonts } from "../assets";
import { Pictures } from "./pictures";

const LIBRARY = { width: 132, height: 132 };

/** A component with its defaults, fitted in `box`, as the canvas and the renderer draw it. */
export function ComponentPreview({
  component,
  load,
  box = LIBRARY,
  margin = 6,
}: {
  component: Component;
  load: LoadImage;
  box?: { width: number; height: number };
  margin?: number;
}) {
  const { context } = useContext(Pictures);
  const scene = useMemo(
    () => ({
      size: { width: component.size[0], height: component.size[1] },
      nodes: resolveNodes(
        [newComponent(component, { x: component.size[0] / 2, y: component.size[1] / 2 })],
        [component],
        context,
      ),
    }),
    [component, context],
  );
  const fonts = useFonts(needs(scene.nodes).fonts);
  const scale = Math.min(
    (box.width - 2 * margin) / scene.size.width,
    (box.height - 2 * margin) / scene.size.height,
  );
  return (
    <span className="editor-component-preview" aria-hidden="true">
      <Stage {...box} listening={false}>
        <Layer key={fonts}>
          <Group
            x={(box.width - scene.size.width * scale) / 2}
            y={(box.height - scene.size.height * scale) / 2}
            scaleX={scale}
            scaleY={scale}
          >
            {describeScene(scene, { placeholders: true }).map((spec) => (
              <SpecNode key={String(spec.attrs.id)} spec={spec} load={load} />
            ))}
          </Group>
        </Layer>
      </Stage>
    </span>
  );
}

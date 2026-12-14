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

export function ComponentPreview({ component, load }: { component: Component; load: LoadImage }) {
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
  const scale = 120 / Math.max(...component.size);
  return (
    <span className="mb-2 block overflow-hidden rounded-sm bg-neutral-100" aria-hidden="true">
      <Stage width={132} height={132} listening={false}>
        <Layer key={fonts}>
          <Group
            x={(132 - scene.size.width * scale) / 2}
            y={(132 - scene.size.height * scale) / 2}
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

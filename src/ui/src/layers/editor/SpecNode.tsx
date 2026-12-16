import Konva from "konva";
import { type ComponentType, type ReactNode, useLayoutEffect, useRef } from "react";
import { Ellipse, Group, Image, Line, Rect, Text, TextPath } from "react-konva";
import { finish, type LoadImage } from "../core/build";
import { konvaAttrs, type Spec } from "../core/describe";
import { useLoaded } from "./assets";

type BuiltNode = Konva.Group | Konva.Shape;
// One react-konva component per class the shared description names; each takes Konva attrs.
const NODES = { Group, Image, Rect, Text, TextPath, Ellipse, Line } as unknown as Record<
  Spec["className"],
  ComponentType<
    Record<string, unknown> & { ref?: (node: BuiltNode | null) => void; children?: ReactNode }
  >
>;

/**
 * The react-konva interpreter of the shared description (P5, the prototype's `SpecNode`): the
 * same `konvaAttrs` and `finish` the core's `build` gives Node, so the editor draws what the
 * renderer renders (`renderer/parity.ts` checks the trees match). It knows no element types;
 * the canvas adds handlers to top-level nodes only. A picture draws once it has loaded.
 */
export function SpecNode({
  spec,
  load,
  handlers,
  nodeRef,
}: {
  spec: Spec;
  load: LoadImage;
  handlers?: Record<string, unknown>;
  nodeRef?: (node: BuiltNode | null) => void;
}) {
  const Node = NODES[spec.className];
  const ref = useRef<BuiltNode | null>(null);
  const loaded = useLoaded(spec.attrs.src, load);
  const image = loaded && loaded.src === spec.attrs.src ? loaded.drawable : null;
  // After each commit React has set the Konva attrs, so the shared finish sees what Node sees.
  useLayoutEffect(() => {
    if (!ref.current) return;
    finish(Konva, ref.current, spec.attrs, image);
    ref.current.getLayer()?.batchDraw();
  });
  if (spec.attrs.src !== undefined && image === null) return null;
  return (
    <Node
      ref={(node) => {
        ref.current = node;
        nodeRef?.(node);
      }}
      {...konvaAttrs(spec.attrs)}
      {...handlers}
    >
      {spec.children?.map((child, i) => (
        <SpecNode key={String(child.attrs.id ?? i)} spec={child} load={load} />
      ))}
    </Node>
  );
}

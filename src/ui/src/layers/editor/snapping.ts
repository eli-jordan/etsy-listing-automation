import { useState } from "react";
import type Konva from "konva";

type Box = { x: number; y: number; width: number; height: number };
type Guide = { axis: "x" | "y"; at: number };

function nearest(edges: number[], lines: number[], tolerance: number) {
  let best: { delta: number; at: number } | null = null;
  for (const edge of edges) {
    for (const at of lines) {
      const delta = at - edge;
      if (Math.abs(delta) < tolerance && (!best || Math.abs(delta) < Math.abs(best.delta)))
        best = { delta, at };
    }
  }
  return best;
}

export function useSnapping(size: { width: number; height: number }, scale: number) {
  const [guides, setGuides] = useState<Guide[]>([]);
  const snap = (node: Konva.Node, box: Box, others: Box[]) => {
    const xs = [0, size.width / 2, size.width, ...others.map((b) => b.x + b.width / 2)];
    const ys = [0, size.height / 2, size.height, ...others.map((b) => b.y + b.height / 2)];
    const x = nearest([box.x, box.x + box.width / 2, box.x + box.width], xs, 7 / scale);
    const y = nearest([box.y, box.y + box.height / 2, box.y + box.height], ys, 7 / scale);
    if (x) node.x(node.x() + x.delta);
    if (y) node.y(node.y() + y.delta);
    setGuides([
      ...(x ? [{ axis: "x" as const, at: x.at }] : []),
      ...(y ? [{ axis: "y" as const, at: y.at }] : []),
    ]);
  };
  return { guides, snap, clear: () => setGuides([]) };
}

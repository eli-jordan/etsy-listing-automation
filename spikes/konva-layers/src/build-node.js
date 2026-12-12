// SPIKE, throwaway. The Node interpreter: a described tree to Konva nodes. Knows no layer types.
import { finish, konvaAttrs } from "./describe.js";

/** `load(src)` returns a promise of a canvas image (e.g. @napi-rs/canvas loadImage). */
export async function build(Konva, spec, load) {
  const node = new Konva[spec.className](konvaAttrs(spec.attrs));
  const image = spec.attrs.src ? await load(spec.attrs.src) : null;
  for (const child of spec.children ?? []) node.add(await build(Konva, child, load));
  finish(Konva, node, spec.attrs, image);
  return node;
}

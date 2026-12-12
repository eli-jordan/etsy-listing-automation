// SPIKE, throwaway. The imperative interpreter: described tree to Konva nodes. Used by Node, and in
// the browser for thumbnails and PNG export. Knows no element types.
import { describeScene, finish, konvaAttrs, sourcesOf } from "./describe.js";

/** `load(src)` returns a promise of a drawable image. */
export async function build(Konva, spec, load) {
  const node = new Konva[spec.className](konvaAttrs(spec.attrs));
  const image = spec.attrs.src ? await load(spec.attrs.src) : null;
  for (const child of spec.children ?? []) node.add(await build(Konva, child, load));
  finish(Konva, node, spec.attrs, image);
  return node;
}

/** A whole scene to a stage of the given size (caller destroys it). */
export async function buildStage(Konva, scene, load, opts = {}) {
  const stage = new Konva.Stage({ width: scene.size.width, height: scene.size.height, ...(opts.container ? { container: opts.container } : {}) });
  const layer = new Konva.Layer();
  stage.add(layer);
  const specs = describeScene(scene, opts);
  await Promise.all(sourcesOf(specs).map(load));
  for (const spec of specs) layer.add(await build(Konva, spec, load));
  layer.draw();
  return stage;
}

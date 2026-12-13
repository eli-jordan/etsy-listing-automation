import type Konva from "konva";
import { describeScene, konvaAttrs, type DescribeOptions, type Scene, type Spec } from "./describe";

export interface Drawable {
  width: number;
  height: number;
}
export type LoadImage = (src: string) => Promise<Drawable>;
type BuiltNode = Konva.Group | Konva.Shape;
export function finish(
  api: typeof Konva,
  node: BuiltNode,
  attrs: Spec["attrs"],
  image: Drawable | null,
): void {
  if (image && node instanceof api.Image) finishImage(node, attrs, image);
  if (attrs.anchor === "center") node.offset({ x: node.width() / 2, y: node.height() / 2 });
}
function finishImage(node: Konva.Image, attrs: Spec["attrs"], image: Drawable): void {
  // Konva types use CanvasImageSource, but its Node backends accept their own drawable images.
  node.image(image as NonNullable<Konva.ImageConfig["image"]>);
  const width = Number(attrs.width);
  const height = Number(attrs.height);
  if (attrs.fit === "cover") {
    const w = Math.min(image.width, (image.height * width) / height);
    const h = (w * height) / width;
    node.crop({
      x: (image.width - w) * Number(attrs.focusX ?? 0.5),
      y: (image.height - h) * Number(attrs.focusY ?? 0.5),
      width: w,
      height: h,
    });
    node.size({ width, height });
  } else if (attrs.fit === "contain") {
    const scale = Math.min(width / image.width, height / image.height);
    node.crop({ x: 0, y: 0, width: image.width, height: image.height });
    node.size({ width: image.width * scale, height: image.height * scale });
  }
  if (attrs.fit) node.offset({ x: node.width() / 2, y: node.height() / 2 });
}
export async function build(api: typeof Konva, spec: Spec, load: LoadImage): Promise<BuiltNode> {
  const attrs = konvaAttrs(spec.attrs);
  const node =
    spec.className === "Image"
      ? new api.Image({ ...attrs, image: undefined })
      : new api[spec.className](attrs);
  try {
    const image = typeof spec.attrs.src === "string" ? await load(spec.attrs.src) : null;
    if (node instanceof api.Group)
      for (const child of spec.children ?? []) node.add(await build(api, child, load));
    finish(api, node, spec.attrs, image);
    return node;
  } catch (error) {
    node.destroy();
    throw error;
  }
}
export async function buildStage(
  api: typeof Konva,
  scene: Scene,
  load: LoadImage,
  opts: DescribeOptions & { container?: string } = {},
): Promise<Konva.Stage> {
  const stage = new api.Stage({
    ...scene.size,
    ...(opts.container ? { container: opts.container } : {}),
  });
  const layer = new api.Layer();
  stage.add(layer);
  const images = new Map<string, Promise<Drawable>>();
  const cached: LoadImage = (src) => {
    const image = images.get(src) ?? load(src);
    images.set(src, image);
    return image;
  };
  try {
    for (const spec of describeScene(scene, opts)) layer.add(await build(api, spec, cached));
    layer.draw();
    return stage;
  } catch (error) {
    stage.destroy();
    throw error;
  }
}

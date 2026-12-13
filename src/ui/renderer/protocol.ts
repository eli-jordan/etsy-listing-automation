// The layer renderer's protocol, shared by the Node worker (main.ts) and the browser parity page
// (parity.ts) so both draw a request the same way (technical design, *The Node renderer*).
import type Konva from "konva";
import { buildStage, type Drawable } from "../src/layers/core/build";
import { issuesFor, needs, resolveNodes } from "../src/layers/core/resolve";
import type { Component, Context, Issue, Layer } from "../src/layers/core/types";

export interface FontFile {
  family: string;
  weight: number;
  file: string;
}
export interface Size {
  width: number;
  height: number;
}
export interface DrawRequest {
  size: Size;
  base?: string | null;
  layers: Layer[];
  components: Component[];
  context: Context;
  /** Each picture value the layers use, mapped to the file (Node) or URL (browser) it loads from. */
  assets: Record<string, string>;
  fonts: FontFile[];
}
export interface RenderRequest extends DrawRequest {
  op: "render";
  /** Raw RGBA (width × height × 4 bytes) is written here; Python encodes the PNG (P6). */
  out: string;
  /** Answer the drawn Konva tree too, for the parity test. */
  tree?: boolean;
}
export type Request =
  | RenderRequest
  | { op: "issues"; layers: Layer[]; components: Component[]; context: Context }
  | { op: "version" };

export interface Backend {
  api: typeof Konva;
  /** Loads the picture at a file or URL; SVGs are given already sized (sizedSvg). */
  loadImage(location: string): Promise<Drawable>;
  registerFont(font: FontFile): Promise<void>;
  pixels(stage: Konva.Stage): Uint8Array | Uint8ClampedArray;
  write(out: string, bytes: Uint8Array | Uint8ClampedArray): Promise<void>;
  versions(): Record<string, string>;
  /** The id of the element a browser stage mounts in; Node stages have none. */
  container?: string;
}

type Scene = Pick<DrawRequest, "layers" | "components" | "context">;
const problems = (req: Scene): Issue[] => issuesFor(req.layers, req.components, req.context);

/** The scene's issues, the pictures and fonts it needs and its resolved nodes: Python supplies
 * those files and hashes the values drawn, without evaluating references itself (technical
 * design, *Principle*). */
function inspect(req: Scene) {
  const resolved = resolveNodes(req.layers, req.components, req.context);
  return { issues: problems(req), needs: needs(resolved), resolved };
}

export async function draw(
  backend: Backend,
  req: DrawRequest,
): Promise<{ stage: Konva.Stage; issues: Issue[] }> {
  const nodes = resolveNodes(req.layers, req.components, req.context);
  const missing = needs(nodes).srcs.find((src) => req.assets[src] === undefined);
  if (missing !== undefined) throw new Error(`No file was given for the picture ${missing}`);
  for (const font of req.fonts) await backend.registerFont(font);
  const base = req.base ?? undefined;
  const assets: Record<string, string> = { ...req.assets, ...(base ? { [base]: base } : {}) };
  const load = (src: string) => backend.loadImage(assets[src] ?? src);
  const stage = await buildStage(
    backend.api,
    { size: req.size, nodes, ...(base ? { background: base } : {}) },
    load,
    backend.container ? { container: backend.container } : {},
  );
  return { stage, issues: problems(req) };
}

export interface TreeNode {
  className: string;
  attrs: Record<string, unknown>;
  image?: [number, number];
  children: TreeNode[];
}
// The prototype's treeOf: the parity test compares these exactly between Node and the browser.
const EDITOR_ONLY = new Set(["listening", "draggable", "image", "container"]);
const round = (v: unknown) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v);
const clean = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(round);
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v).map(([a, b]) => [a, round(b)]));
  return round(v);
};
function walk(node: Konva.Node): TreeNode {
  const attrs = Object.entries(node.attrs as Record<string, unknown>)
    .filter(([k]) => !EDITOR_ONLY.has(k))
    .map(([k, v]): [string, unknown] => [k, clean(v)])
    .sort(([a], [b]) => a.localeCompare(b));
  const image = (node.attrs as { image?: Drawable }).image;
  const children = "getChildren" in node ? (node as Konva.Container).getChildren() : [];
  return {
    className: node.getClassName(),
    attrs: Object.fromEntries(attrs),
    ...(image ? { image: [image.width, image.height] as [number, number] } : {}),
    children: children.map(walk),
  };
}
export function treeOf(stage: Konva.Stage): TreeNode[] {
  return stage.getLayers()[0]?.getChildren().map(walk) ?? [];
}

async function render(backend: Backend, req: RenderRequest) {
  const { stage, issues } = await draw(backend, req);
  try {
    await backend.write(req.out, backend.pixels(stage));
    return { ok: true, issues, out: req.out, ...(req.tree ? { tree: treeOf(stage) } : {}) };
  } finally {
    stage.destroy();
  }
}

/** Answers one request line; a failure is an answer too, so the worker stays up. */
export async function handle(line: string, backend: Backend): Promise<Record<string, unknown>> {
  try {
    const req = JSON.parse(line) as Request;
    if (req.op === "render") return await render(backend, req);
    if (req.op === "issues") return { ok: true, ...inspect(req) };
    if (req.op === "version") return { ok: true, ...backend.versions() };
    return { ok: false, error: `Unknown request ${JSON.stringify((req as { op?: unknown }).op)}` };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

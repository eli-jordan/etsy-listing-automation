import { fileURLToPath } from "node:url";
import { build, type Rollup } from "vite";
import { beforeAll, describe, expect, it } from "vitest";

// Vite names modules with forward slashes on Windows too.
const root = fileURLToPath(new URL("..", import.meta.url)).replaceAll("\\", "/");

/** Each file of the built app, with the source modules in it. */
let chunks: Map<string, Rollup.OutputChunk>;
let indexHtml: string;

const modulesIn = (files: Iterable<string>) =>
  [...files].flatMap((file) =>
    (chunks.get(file)?.moduleIds ?? []).map((id) => id.replace(root, "")),
  );

/** The files `index.html` names: the app's own and whatever they import outright. */
function everyPageLoads(): Set<string> {
  const files = new Set<string>();
  const add = (file: string) => {
    if (files.has(file)) return;
    files.add(file);
    chunks.get(file)?.imports.forEach(add);
  };
  for (const [, file] of indexHtml.matchAll(/<script[^>]* src="\/([^"]+)"/g)) add(file ?? "");
  return files;
}

beforeAll(async () => {
  const built = (await build({
    root,
    logLevel: "silent",
    build: { write: false, minify: false },
  })) as Rollup.RollupOutput;
  chunks = new Map(
    built.output.flatMap((file) => (file.type === "chunk" ? [[file.fileName, file]] : [])),
  );
  const html = built.output.find((file) => file.fileName === "index.html");
  indexHtml = html?.type === "asset" ? String(html.source) : "";
}, 60_000);

describe("the files every page loads", () => {
  it.each([
    ["the layer model", /^src\/layers\/core\//],
    ["the layer editor", /^src\/layers\/editor\/(?!assetVersion\.ts|chrome\.css)/],
    ["a phone's layer values and boxes", /^src\/pages\/editor\/phone\/Layer(Values|Boxes)/],
    ["the image editor", /^src\/pages\/editor\/(ImageEditorDialog|image(Layers|Document))/],
    ["the canvas", /^node_modules\/(konva|react-konva|react-reconciler)\//],
    ["the search box", /^src\/jump\/(JumpBox|entries)\.tsx?$/],
    ["the batch review", /^src\/pages\/review\//],
    ["the pin week's cards and forms", /^src\/pages\/pinterest\/pieces\.tsx$/],
  ])("leave out %s", (_, moved) => {
    const inMoved = (id: string) => moved.test(id);
    // Somewhere in the app, so a renamed module can't pass unseen.
    expect(modulesIn(chunks.keys()).some(inMoved)).toBe(true);
    expect(modulesIn(everyPageLoads()).filter(inMoved)).toEqual([]);
  });

  it("draw every icon in the weights the app uses, and hold no others", () => {
    const lines = [...everyPageLoads()].flatMap((file) =>
      (chunks.get(file)?.code ?? "").split("\n").map((line) => line.trim()),
    );
    const held = (weight: string) =>
      lines.filter((line) => line.startsWith(`["${weight}",`)).length;
    const icons = new Set(
      modulesIn(everyPageLoads()).filter((id) => /phosphor.*\/defs\//.test(id)),
    );
    expect(icons.size).toBeGreaterThan(50);
    expect(["bold", "fill", "regular"].map(held)).toEqual(Array(3).fill(icons.size));
    expect(["duotone", "light", "thin"].map(held)).toEqual([0, 0, 0]);
  });

  // Left alone, a page with code of its own splits what it shares with the others from the rest,
  // and each file costs a request and the names it passes on.
  it("are few, however many pages have code of their own", () => {
    expect(everyPageLoads().size).toBeLessThanOrEqual(5);
  });

  it("hold the pages themselves, so reloading one takes no extra round trip", () => {
    expect(modulesIn(everyPageLoads())).toEqual(
      expect.arrayContaining([
        "src/pages/DashboardPage.tsx",
        "src/pages/ListingEditorPage.tsx",
        "src/pages/OrderPage.tsx",
      ]),
    );
  });
});

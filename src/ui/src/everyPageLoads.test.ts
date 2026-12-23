import { fileURLToPath } from "node:url";
import { build, type Rollup } from "vite";
import { beforeAll, describe, expect, it } from "vitest";

// Vite names modules with forward slashes on Windows too.
const root = fileURLToPath(new URL("..", import.meta.url)).replaceAll("\\", "/");

/** Each file of the built app, with the source modules in it. */
let chunks: Map<string, Rollup.OutputChunk>;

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
  for (const chunk of chunks.values())
    if (chunk.isEntry && chunk.name === "main") add(chunk.fileName);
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
}, 60_000);

describe("the files every page loads", () => {
  it.each([
    ["the layer model", /^src\/layers\/core\//],
    ["the layer editor", /^src\/layers\/editor\/(?!assetVersion\.ts|chrome\.css)/],
    ["a phone's layer values and boxes", /^src\/pages\/editor\/phone\/Layer(Values|Boxes)/],
    ["the image editor", /^src\/pages\/editor\/(ImageEditorDialog|image(Layers|Document))/],
    ["the canvas", /^node_modules\/(konva|react-konva|react-reconciler)\//],
    ["the search box", /^src\/jump\/(JumpBox|entries)\.tsx?$/],
    ["the pin week's cards and forms", /^src\/pages\/pinterest\/pieces\.tsx$/],
  ])("leave out %s", (_, moved) => {
    const inMoved = (id: string) => moved.test(id);
    // Somewhere in the app, so a renamed module can't pass unseen.
    expect(modulesIn(chunks.keys()).some(inMoved)).toBe(true);
    expect(modulesIn(everyPageLoads()).filter(inMoved)).toEqual([]);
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

import { beforeEach, expect, it } from "vitest";
import type { Component, Layer, Variable } from "../../layers/core/types";
import { LayerEditor } from "../../layers/editor/store";
import { queryClient } from "../../shell/query";
import { fakeApi, refusal } from "../../test/api";
import { layersKey } from "../editor/entryLayers";
import { ComponentDocument, detachAndDelete } from "./componentFiles";

const BADGE: Component = {
  id: "badge",
  name: "Badge",
  size: [800, 600],
  variables: [
    { name: "caption", label: "Caption", kind: "text", default: "Hello" },
    { name: "tilt", label: "Tilt", kind: "number", default: 5 },
  ],
  elements: [{ id: "text", type: "text", text: "Hi {var.caption}", x: 400, y: 300 }],
};
const copy = (values: Record<string, string | number>): Layer => ({
  id: "copy",
  type: "component",
  component: "badge",
  x: 100,
  y: 100,
  values,
});

/** A workspace with the badge and one image of listing `dog` showing it, versioned as the
 * server versions files. */
function workspace(layers: Layer[] = [copy({ caption: "World" })]) {
  const disk = { component: BADGE, layers, componentVersion: 1, layersVersion: 1 };
  const api = fakeApi()
    .on("GET", "/api/graphic-components/{component_id}", () => ({
      component: disk.component,
      version: `${disk.componentVersion}`,
    }))
    .on("PUT", "/api/graphic-components/{component_id}", ({ body }) => {
      const sent = body as { component: Component; version: string };
      if (sent.version !== `${disk.componentVersion}`) return refusal(412, "stale component");
      disk.component = sent.component;
      disk.componentVersion += 1;
      return { component: disk.component, version: `${disk.componentVersion}` };
    })
    .on("GET", "/api/graphic-components/{component_id}/usages", () =>
      disk.layers.some((l) => l.type === "component") ? [{ listing: "dog", entry: "one" }] : [],
    )
    .on("GET", "/api/listings/{name}/layers/{entry}", () => ({
      layers: disk.layers,
      version: `${disk.layersVersion}`,
    }))
    .on("PUT", "/api/listings/{name}/layers/{entry}", ({ body }) => {
      const sent = body as { layers: Layer[]; version: string };
      if (sent.version !== `${disk.layersVersion}`) return refusal(412, "stale layers");
      disk.layers = sent.layers;
      disk.layersVersion += 1;
      return { layers: disk.layers, version: `${disk.layersVersion}` };
    })
    .on("GET", "/api/listings/{name}/layers/{entry}/context", () => ({
      context: {},
      assets: {},
    }));
  const editor = new LayerEditor(new ComponentDocument({ component: BADGE, version: "1" }));
  const values = () => {
    const [layer] = disk.layers;
    return layer?.type === "component" ? layer.values : undefined;
  };
  return { api, disk, editor, values };
}
const imageSaves = (api: ReturnType<typeof fakeApi>) =>
  api.taken.filter((t) => t.method === "PUT" && t.path.includes("/layers/")).length;

beforeEach(() => queryClient.clear());

it("renames a variable in the component and on its copies, and undoes both", async () => {
  const { disk, editor, values } = workspace();
  editor.renameVariable("caption", "Bottom line");
  expect((await editor.flush()).written).toBe(true);
  expect(disk.component.elements[0]?.text).toBe("Hi {var.bottom_line}");
  expect(disk.component.id).toBe("badge");
  expect(values()).toEqual({ bottom_line: "World" });

  editor.undo();
  await editor.flush();
  expect(disk.component.variables[0]?.name).toBe("caption");
  expect(values()).toEqual({ caption: "World" });
});

it("removing or re-kinding a variable drops what copies held for it, until undone", async () => {
  const { disk, editor, values } = workspace([copy({ caption: "World", tilt: 9 })]);
  editor.removeVariable("caption");
  editor.reKindVariable("tilt", "colour");
  await editor.flush();
  expect(disk.component.elements[0]?.text).toBe("Hi Hello");
  expect(disk.component.variables).toMatchObject([{ name: "tilt", kind: "colour" }]);
  expect(values()).toEqual({});

  editor.undo();
  editor.undo();
  await editor.flush();
  expect(values()).toEqual({ caption: "World", tilt: 9 });
});

it("a variable edit keeps what the image changed meanwhile", async () => {
  const { api, disk, editor } = workspace();
  let raced = false;
  api.on("GET", "/api/listings/{name}/layers/{entry}", () => {
    const read = { layers: disk.layers, version: `${disk.layersVersion}` };
    if (!raced) {
      raced = true;
      disk.layers = [...disk.layers, { id: "new", type: "text", text: "Added on the image" }];
      disk.layersVersion += 1;
    }
    return read;
  });
  editor.renameVariable("caption", "Title");
  expect((await editor.flush()).written).toBe(true);
  expect(disk.layers).toMatchObject([
    { id: "copy", values: { title: "World" } },
    { id: "new", text: "Added on the image" },
  ]);
});

it("finishes the copies on a retry when an image save failed after the component's", async () => {
  const { api, disk, editor, values } = workspace();
  let down = true;
  api.on("PUT", "/api/listings/{name}/layers/{entry}", ({ body }) => {
    if (down) return refusal(500, "disk full");
    disk.layers = (body as { layers: Layer[] }).layers;
    return { layers: disk.layers, version: "2" };
  });
  editor.renameVariable("caption", "Title");
  expect((await editor.flush()).written).toBe(false);
  expect(editor.snapshot().status).toEqual({ kind: "error", message: "disk full" });
  down = false;
  expect((await editor.flush()).written).toBe(true);
  expect(values()).toEqual({ title: "World" });
});

it("holds a stale save as a conflict, and Keep mine or Use theirs settles it", async () => {
  const { disk, editor, values } = workspace();
  const elsewhere = () => {
    disk.component = { ...BADGE, name: "Theirs" };
    disk.componentVersion += 1;
  };
  elsewhere();
  editor.renameComponent("Mine");
  editor.renameVariable("caption", "Title");
  await editor.flush();
  expect(editor.snapshot().status.kind).toBe("conflict");
  expect(editor.snapshot().component?.name).toBe("Mine");
  expect(disk.component.name).toBe("Theirs");
  expect(values()).toEqual({ caption: "World" });

  await editor.keepMine();
  expect(disk.component.name).toBe("Mine");
  expect(values()).toEqual({ title: "World" });

  disk.layers = [copy({ caption: "World" })];
  elsewhere();
  editor.renameComponent("Mine again");
  await editor.flush();
  await editor.takeTheirs();
  expect(editor.snapshot().component?.name).toBe("Theirs");
  expect(editor.snapshot().canUndo).toBe(false);
  expect(values()).toEqual({ caption: "World" });
  expect(disk.component.name).toBe("Theirs");
});

/** The seller has unsaved edits when another window saves `variables`, and the images' copies
 * follow them. */
async function conflictOver(
  variables: Component["variables"],
  values: Record<string, string | number>,
  edit: (editor: LayerEditor) => void = (editor) => editor.renameComponent("Mine"),
) {
  const opened = workspace([copy({ caption: "World", tilt: 9 })]);
  const { disk, editor } = opened;
  disk.component = { ...BADGE, variables };
  disk.componentVersion += 1;
  disk.layers = [copy(values)];
  disk.layersVersion += 1;
  edit(editor);
  await editor.flush();
  expect(editor.snapshot().status.kind).toBe("conflict");
  return opened;
}
const [CAPTION, TILT] = BADGE.variables as [Variable, Variable];
const TITLE: Variable = { ...CAPTION, name: "title", label: "Title" };
const ANGLE: Variable = { ...TILT, name: "angle", label: "Angle" };

it("Keep mine carries the copies' values back from a name given elsewhere", async () => {
  const { disk, editor, values } = await conflictOver([TITLE, TILT], { title: "World", tilt: 9 });
  await editor.keepMine();
  expect(editor.snapshot().status).toEqual({ kind: "saved" });
  expect(disk.component.variables).toEqual(BADGE.variables);
  expect(values()).toEqual({ caption: "World", tilt: 9 });
});

it("Keep mine carries them on to the name the seller gave the variable meanwhile", async () => {
  const { editor, values } = await conflictOver(
    [TITLE, TILT],
    { title: "World", tilt: 9 },
    (mine) => mine.renameVariable("caption", "Headline"),
  );
  await editor.keepMine();
  expect(values()).toEqual({ headline: "World", tilt: 9 });
  editor.undo();
  await editor.flush();
  expect(values()).toEqual({ caption: "World", tilt: 9 });
});

it("Keep mine keeps a value the other window's rename never reached", async () => {
  const { editor, values } = await conflictOver([TITLE, TILT], { caption: "World", tilt: 9 });
  await editor.keepMine();
  expect(values()).toEqual({ caption: "World", tilt: 9 });
});

it.each<{ elsewhere: string; variables: Variable[]; values: Record<string, string | number> }>([
  { elsewhere: "two renamed", variables: [TITLE, ANGLE], values: { title: "World", angle: 9 } },
  {
    elsewhere: "one gone and one of another type new",
    variables: [{ ...ANGLE, name: "title" }, TILT],
    values: { title: 4, tilt: 9 },
  },
  { elsewhere: "one gone", variables: [TILT], values: { tilt: 9 } },
  {
    elsewhere: "one new",
    variables: [...BADGE.variables, TITLE],
    values: { caption: "World", tilt: 9, title: "New" },
  },
])("Keep mine leaves the copies' values alone with $elsewhere", async (theirs) => {
  const { api, disk, editor, values } = await conflictOver(theirs.variables, theirs.values);
  await editor.keepMine();
  expect(editor.snapshot().status).toEqual({ kind: "saved" });
  expect(disk.component.variables).toEqual(BADGE.variables);
  expect(values()).toEqual(theirs.values);
  expect(imageSaves(api)).toBe(0);
});

it("Keep mine leaves the values of names both windows gave their variables", async () => {
  const { editor, values } = await conflictOver(
    [TITLE, ANGLE],
    { title: "World", angle: 9 },
    (mine) => {
      mine.renameVariable("caption", "Title");
      mine.renameVariable("tilt", "Angle");
    },
  );
  await editor.keepMine();
  expect(values()).toEqual({ title: "World", angle: 9 });
});

it("Keep mine never drops the value of a variable removed here and renamed elsewhere", async () => {
  const { editor, values } = await conflictOver(
    [TITLE, TILT],
    { title: "World", tilt: 9 },
    (mine) => mine.removeVariable("caption"),
  );
  await editor.keepMine();
  expect(values()).toEqual({ title: "World", tilt: 9 });
  editor.undo();
  await editor.flush();
  expect(values()).toEqual({ caption: "World", tilt: 9 });
});

it("Keep mine isn't saved until every image has its value back", async () => {
  const { api, disk, editor, values } = await conflictOver([TITLE, TILT], {
    title: "World",
    tilt: 9,
  });
  let down = true;
  api.on("PUT", "/api/listings/{name}/layers/{entry}", ({ body }) => {
    if (down) return refusal(500, "disk full");
    disk.layers = (body as { layers: Layer[] }).layers;
    return { layers: disk.layers, version: "9" };
  });
  await editor.keepMine();
  expect(editor.snapshot().status).toEqual({ kind: "error", message: "disk full" });
  expect(values()).toEqual({ title: "World", tilt: 9 });
  down = false;
  expect((await editor.flush()).written).toBe(true);
  expect(editor.snapshot().status).toEqual({ kind: "saved" });
  expect(values()).toEqual({ caption: "World", tilt: 9 });
});

it("Keep mine goes on from the image it stopped at", async () => {
  const { api, editor } = await conflictOver([TITLE, TILT], {});
  const files: Record<string, Layer[]> = {
    one: [copy({ title: "World" })],
    two: [copy({ title: "Moon" })],
  };
  const taken: string[] = [];
  let down = true;
  api
    .on("GET", "/api/graphic-components/{component_id}/usages", () =>
      Object.keys(files).map((entry) => ({ listing: "dog", entry })),
    )
    .on("GET", "/api/listings/{name}/layers/{entry}", ({ params }) => ({
      layers: files[params.entry ?? ""],
      version: "1",
    }))
    .on("PUT", "/api/listings/{name}/layers/{entry}", ({ params, body }) => {
      const entry = params.entry ?? "";
      if (entry === "two" && down) return refusal(500, "disk full");
      taken.push(entry);
      const { layers } = body as { layers: Layer[] };
      files[entry] = layers;
      return { layers, version: "2" };
    });
  await editor.keepMine();
  expect(editor.snapshot().status.kind).toBe("error");
  down = false;
  await editor.flush();
  expect(editor.snapshot().status.kind).toBe("saved");
  expect(files).toEqual({
    one: [copy({ caption: "World" })],
    two: [copy({ caption: "Moon" })],
  });
  expect(taken).toEqual(["one", "two"]);
});

it("Keep mine follows a variable renamed again while it was saving", async () => {
  const { api, disk, editor, values } = await conflictOver([TITLE, TILT], {
    title: "World",
    tilt: 9,
  });
  let raced = false;
  api.on("PUT", "/api/graphic-components/{component_id}", ({ body }) => {
    if (!raced) {
      raced = true;
      const headline = { ...CAPTION, name: "headline", label: "Headline" };
      disk.component = { ...BADGE, variables: [headline, TILT] };
      disk.layers = [copy({ headline: "World", tilt: 9 })];
      return refusal(412, "stale component");
    }
    disk.component = (body as { component: Component }).component;
    return { component: disk.component, version: "9" };
  });
  await editor.keepMine();
  expect(editor.snapshot().status.kind).toBe("conflict");
  expect(values()).toEqual({ headline: "World", tilt: 9 });
  await editor.keepMine();
  expect(values()).toEqual({ caption: "World", tilt: 9 });
});

it("leaves images alone for edits that keep every variable, and steps back through them", async () => {
  const { api, disk, editor } = workspace();
  editor.resizeComponent(400, 5000);
  editor.setVariableDefault("caption", "Hey");
  editor.setVariableDefault("caption", "Hey there");
  editor.moveVariable("tilt", -1);
  editor.moveVariable("tilt", -1);
  await editor.flush();
  expect(disk.component).toMatchObject({
    size: [400, 2048],
    variables: [{ name: "tilt" }, { name: "caption", default: "Hey there" }],
    elements: [{ x: 200, y: 1024 }],
  });
  expect(imageSaves(api)).toBe(0);
  editor.undo();
  editor.undo();
  expect(editor.snapshot().component?.variables[0]).toMatchObject({ default: "Hello" });
  editor.undo();
  expect(editor.snapshot().component).toEqual(BADGE);
  expect(editor.snapshot().canUndo).toBe(false);
});

it("never puts a component inside a component", () => {
  const { editor } = workspace();
  editor.add([copy({})]);
  editor.setTool("component");
  expect(editor.snapshot().component).toEqual(BADGE);
  expect(editor.snapshot().tool).toBe("select");
});

it("deletes with every copy detached, and the image's next visit reads its new layers", async () => {
  const { api, disk } = workspace();
  queryClient.setQueryData(layersKey("dog", "one"), { layers: disk.layers, version: "1" });
  api.on(
    "POST",
    "/api/graphic-components/{component_id}/delete",
    () => new Response(null, { status: 204 }),
  );
  await detachAndDelete("badge");
  const sent = api.taken.find((t) => t.path.endsWith("/delete"))?.body;
  expect(sent).toMatchObject({
    files: [
      { listing: "dog", entry: "one", version: "1", layers: [{ type: "text", text: "Hi World" }] },
    ],
  });
  expect(queryClient.getQueryData(layersKey("dog", "one"))).toBeUndefined();
});

import { describe, expect, it } from "vitest";
import type { Field, Layer } from "../core/types";
import { type KeptHistory, LayerEditor } from "./store";
import { deferred } from "../../test/helpers";
import { turns } from "../../test/manualClock";

it("renames a field across free elements, copy values and fields as one undoable edit", async () => {
  const fields: Field[] = [
    { name: "tagline", label: "Tagline", kind: "text", value: "Hello" },
    { name: "echo", label: "Echo", kind: "text", value: "{listing.field.tagline}!" },
  ];
  let savedFields = fields;
  let files: Record<string, Layer[]> = {
    second: [
      {
        id: "copy",
        type: "component",
        component: "badge",
        x: 0,
        y: 0,
        values: { caption: "{listing.field.tagline}" },
      },
    ],
  };
  let layers: Layer[] = [{ id: "text", type: "text", text: "Hi {listing.field.tagline}" }];
  const editor = new LayerEditor(
    { layers, version: "1" },
    {
      load: async () => ({ layers, version: "1" }),
      save: async (next) => {
        layers = next;
        return { layers, version: "2" };
      },
    },
    {
      fields: {
        initial: fields,
        transport: {
          load: async () => ({ fields: savedFields, files }),
          save: async (next, rewritten) => {
            savedFields = next;
            files = rewritten;
          },
        },
      },
    },
  );
  savedFields = [
    ...fields.map((field) =>
      field.name === "tagline" ? { ...field, value: "Updated elsewhere" } : field,
    ),
    { name: "external", label: "External", kind: "text", value: "Keep me" },
  ];
  await editor.renameField("tagline", "Gift line");
  await editor.flush();
  expect(layers[0]).toMatchObject({ text: "Hi {listing.field.gift_line}" });
  expect(files.second?.[0]).toMatchObject({ values: { caption: "{listing.field.gift_line}" } });
  expect(savedFields[1]?.value).toBe("{listing.field.gift_line}!");
  expect(savedFields[0]?.value).toBe("Updated elsewhere");
  expect(savedFields[2]).toEqual({
    name: "external",
    label: "External",
    kind: "text",
    value: "Keep me",
  });
  editor.undo();
  await editor.flush();
  expect(layers[0]).toMatchObject({ text: "Hi {listing.field.tagline}" });
  expect(files.second?.[0]).toMatchObject({ values: { caption: "{listing.field.tagline}" } });
  expect(savedFields[0]?.label).toBe("Tagline");
  expect(savedFields[0]?.value).toBe("Updated elsewhere");
  expect(savedFields[2]?.value).toBe("Keep me");
});

it("waits for a rename still reading the other images before it may leave", async () => {
  const fields: Field[] = [{ name: "tagline", label: "Tagline", kind: "text", value: "Hi" }];
  const read = deferred<{ fields: Field[]; files: Record<string, Layer[]> }>();
  const saved: Field[][] = [];
  const editor = new LayerEditor(
    { layers: [], version: "1" },
    {
      load: async () => ({ layers: [], version: "1" }),
      save: async (layers) => ({ layers, version: "2" }),
    },
    {
      fields: {
        initial: fields,
        transport: { load: () => read.promise, save: async (next) => void saved.push(next) },
      },
    },
  );
  const renamed = editor.renameField("tagline", "Gift line");
  expect(editor.unsaved).toBe(true);
  const left = editor.leave();
  read.resolve({ fields, files: {} });
  await renamed;

  expect(await left).toBe(true);
  expect(saved.at(-1)?.[0]?.name).toBe("gift_line");
});

it("keeps what is typed, added and removed while a rename is under way", async () => {
  const named = (name: string, value = name): Field => ({ name, label: name, kind: "text", value });
  const fields = [named("tagline"), named("echo"), named("unused"), named("elsewhere")];
  const wrote = deferred<null>();
  const read = deferred<{ fields: Field[]; files: Record<string, Layer[]> }>();
  const saved: Field[][] = [];
  const editor = new LayerEditor(
    { layers: [], version: "1" },
    {
      load: async () => ({ layers: [], version: "1" }),
      save: async (layers) => ({ layers, version: "2" }),
    },
    {
      fields: {
        initial: fields,
        transport: {
          load: () => read.promise,
          save: async (next) => {
            saved.push(next);
            if (saved.length === 1) await wrote.promise;
          },
        },
      },
    },
  );
  editor.setFieldValue("tagline", "Before");
  const renamed = editor.renameField("tagline", "Gift line");
  editor.setFieldValue("tagline", "While saving");
  wrote.resolve(null);
  await turns();
  editor.setFieldValue("echo", "While reading");
  editor.removeField("unused");
  editor.addField("number");
  read.resolve({
    fields: [named("tagline", "Before"), ...fields.slice(1, 3), named("elsewhere", "Changed")],
    files: {},
  });
  await renamed;
  await editor.flush();

  expect(saved.at(-1)?.map(({ name, value }) => [name, value])).toEqual([
    ["gift_line", "While saving"],
    ["echo", "While reading"],
    ["elsewhere", "Changed"],
    ["field_1", 0],
  ]);
});

describe("an editor opened again on an image left earlier", () => {
  const named = (name: string, value: string): Field => ({
    name,
    label: name,
    kind: "text",
    value,
  });
  const layer = (x: number): Layer => ({ id: "text", type: "text", text: "Hi", x, y: 0 });

  /** An editor on a disk of one image and the listing's fields, kept like the dialog keeps them. */
  function opened(
    disk: { layers: Layer[]; version: string; fields: Field[] },
    history?: KeptHistory,
    other: Record<string, Layer[]> = {},
  ) {
    const written: Record<string, Layer[]>[] = [];
    const editor = new LayerEditor(
      { layers: disk.layers, version: disk.version },
      {
        load: async () => disk,
        save: async (layers) => {
          disk.layers = layers;
          disk.version += "+";
          return { layers, version: disk.version };
        },
      },
      {
        ...(history ? { history } : {}),
        fields: {
          initial: disk.fields,
          transport: {
            load: async () => ({ fields: disk.fields, files: other }),
            save: async (fields, files) => {
              disk.fields = fields;
              written.push(files);
            },
          },
        },
      },
    );
    return { editor, written };
  }

  it("undoes that image's edits, and leaves fields changed since alone", async () => {
    const disk = {
      layers: [layer(0)],
      version: "1",
      fields: [named("mine", "before"), named("theirs", "before")],
    };
    const first = opened(disk).editor;
    first.setFieldValue("mine", "edited here");
    first.change({ text: { x: 50 } });
    await first.flush();
    disk.fields = [named("mine", "edited here"), named("theirs", "edited on another image")];

    const { editor } = opened(disk, first.history ?? undefined);
    editor.undo();
    expect(editor.snapshot().layers).toEqual([layer(0)]);
    expect(editor.snapshot().fields).toEqual(disk.fields);
    editor.undo();
    expect(editor.snapshot().fields).toEqual([
      named("mine", "before"),
      named("theirs", "edited on another image"),
    ]);
    expect(editor.snapshot().canUndo).toBe(false);
    editor.redo();
    editor.redo();
    expect(editor.snapshot().layers).toEqual([layer(50)]);
    expect(editor.snapshot().fields[0]?.value).toBe("edited here");
    await editor.flush();
    expect(disk.fields[1]?.value).toBe("edited on another image");
  });

  it("never undoes a rename, which would put other images' old layers back", async () => {
    const disk = { layers: [layer(0)], version: "1", fields: [named("tagline", "Hi")] };
    const first = opened(disk, undefined, { other: [layer(7)] }).editor;
    first.change({ text: { x: 10 } });
    await first.renameField("tagline", "Gift line");
    first.change({ text: { x: 20 } });
    await first.flush();

    const { editor, written } = opened(disk, first.history ?? undefined);
    editor.undo();
    expect(editor.snapshot().layers).toEqual([layer(10)]);
    expect(editor.snapshot().canUndo).toBe(false);
    await editor.flush();
    expect(written).toEqual([{}]);
  });

  it("starts anew when the image's layers changed meanwhile, or its last edits weren't saved", () => {
    const disk = { layers: [layer(0)], version: "1", fields: [] };
    const first = opened(disk).editor;
    first.change({ text: { x: 10 } });
    expect(first.history).toBeNull();

    const kept = { version: "0", document: first.snapshot(), past: [first.snapshot()], future: [] };
    expect(opened(disk, kept).editor.snapshot().canUndo).toBe(false);
  });
});

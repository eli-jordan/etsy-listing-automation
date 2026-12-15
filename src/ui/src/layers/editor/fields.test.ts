import { expect, it } from "vitest";
import type { Field, Layer } from "../core/types";
import { LayerEditor } from "./store";
import { ApiError } from "../../api/client";
import { deferred } from "../../test/helpers";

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

it("keeps a field rename after a stale file refusal and can retry it over fresh versions", async () => {
  const fields: Field[] = [{ name: "tagline", label: "Tagline", kind: "text", value: "Hello" }];
  let stale = true;
  let savedFields = fields;
  let layers: Layer[] = [{ id: "text", type: "text", text: "{listing.field.tagline}" }];
  const editor = new LayerEditor(
    { layers, version: "1" },
    {
      load: async () => ({ layers, version: "2" }),
      save: async (next) => {
        layers = next;
        return { layers, version: "2" };
      },
    },
    {
      fields: {
        initial: fields,
        transport: {
          load: async () => ({ fields: savedFields, files: {} }),
          save: async (next) => {
            if (stale) throw new ApiError(412, "Another image changed");
            savedFields = next;
          },
        },
      },
    },
  );
  await editor.renameField("tagline", "Gift line");
  expect((await editor.flush()).written).toBe(false);
  expect(editor.snapshot().status.kind).toBe("conflict");
  expect(editor.snapshot().fields[0]?.name).toBe("gift_line");
  expect(savedFields[0]?.name).toBe("tagline");
  stale = false;
  await editor.keepMine();
  expect(savedFields[0]?.name).toBe("gift_line");
  expect(layers[0]).toMatchObject({ text: "{listing.field.gift_line}" });
  expect(editor.snapshot().status.kind).toBe("saved");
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

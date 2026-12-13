import { expect, test } from "vitest";
import { newComponent, newShape, newText } from "./model";
import {
  renameVariable,
  removeVariable,
  reKindVariable,
  renameField,
  removeField,
  reKindField,
  deleteComponent,
  detach,
  group,
  paste,
  reorder,
  resizeComponent,
  ungroup,
  withGroups,
} from "./ops";
import type { Component } from "./types";

const component: Component = {
  id: "card",
  name: "Card",
  size: [100, 100],
  variables: [{ name: "caption", label: "Caption", kind: "text", default: "{listing.name}" }],
  elements: [newText({ id: "caption", text: "{var.caption}" }, { x: 50, y: 50 })],
};

const layers = ["a", "b", "c", "d"].map((id) => ({ ...newShape("rect", { x: 10, y: 20 }), id }));

test("grouping makes members contiguous without nesting; paste creates fresh groups", () => {
  const grouped = group(layers, ["a", "c"], () => "g");
  expect(grouped.map((n) => n.id)).toEqual(["b", "a", "c", "d"]);
  expect(withGroups(["a"], grouped)).toEqual(["a", "c"]);
  expect(ungroup(grouped, ["a"]).every((n) => !n.groupId)).toBe(true);
  let next = 0;
  const pasted = paste(grouped, (prefix) => `${prefix}_${++next}`);
  expect(pasted.map((n) => n.id)).toEqual(["shape_1", "shape_2", "shape_4", "shape_5"]);
  expect(pasted.filter((n) => n.groupId).map((n) => n.groupId)).toEqual(["group_3", "group_3"]);
  expect(pasted[0]).toMatchObject({ x: 58, y: 68 });
  expect(layers.map((n) => n.id)).toEqual(["a", "b", "c", "d"]);
});

test("renaming variables rewrites element references and carries linked copy overrides", () => {
  const copy = { ...newComponent(component, { x: 0, y: 0 }), values: { caption: "Fluffy" } };
  const renamed = renameVariable(component, "caption", "Pet caption", { image: [copy] });
  expect(renamed.component).toMatchObject({
    variables: [{ name: "pet_caption", label: "Pet caption" }],
    elements: [{ text: "{var.pet_caption}" }],
  });
  expect(renamed.files.image?.[0]).toMatchObject({ values: { pet_caption: "Fluffy" } });
  expect(reKindVariable(component, "caption", "number").variables[0]).toMatchObject({
    kind: "number",
    default: 0,
  });
});

test("removing variables restores literals including display factors and inline text", () => {
  const doc: Component = {
    ...component,
    variables: [
      { name: "caption", label: "Caption", kind: "text", default: "Rocky" },
      { name: "opacity", label: "Opacity", kind: "number", default: 80 },
    ],
    elements: [newText({ text: "Hi {var.caption}!", opacity: "{var.opacity}" }, { x: 0, y: 0 })],
  };
  expect(removeVariable(doc, "caption")).toMatchObject({ elements: [{ text: "Hi Rocky!" }] });
  expect(removeVariable(doc, "opacity")).toMatchObject({ elements: [{ opacity: 0.8 }] });
});

test("field renames follow every image, component value and nested field; removals keep broken references visible", () => {
  const fields = [
    { name: "caption", label: "Caption", kind: "text" as const, value: "Rocky" },
    { name: "other", label: "Other", kind: "text" as const, value: "{listing.field.caption}" },
  ];
  const files = {
    image: [
      newText({ text: "{listing.field.caption}" }, { x: 0, y: 0 }),
      {
        ...newComponent(component, { x: 0, y: 0 }),
        values: { caption: "{listing.field.caption}" },
      },
    ],
  };
  const renamed = renameField(fields, files, "caption", "Pet name");
  expect(renamed.fields).toMatchObject([
    { name: "pet_name" },
    { value: "{listing.field.pet_name}" },
  ]);
  expect(renamed.files.image).toMatchObject([
    { text: "{listing.field.pet_name}" },
    { values: { caption: "{listing.field.pet_name}" } },
  ]);
  expect(reKindField(fields, "caption", "colour")[0]).toMatchObject({
    kind: "colour",
    value: "#1f1d1a",
  });
  expect(removeField(fields, "caption")).toMatchObject([
    { name: "other", value: "{listing.field.caption}" },
  ]);
});

test("detaching and deleting a component preserve each image's displayed values and grouping", () => {
  const copy = { ...newComponent(component, { x: 200, y: 200 }), id: "copy" };
  const files = { first: [copy], second: [copy] };
  const contexts = {
    first: { listing: { name: "Rocky" } },
    second: { listing: { name: "Fluffy" } },
  };
  const detached = detach(files.first, "copy", component, contexts.first, () => "fresh");
  expect(detached).toMatchObject([
    { type: "text", text: "Rocky", x: 200, y: 200, groupId: "fresh" },
  ]);
  const rewritten = deleteComponent(files, component, contexts);
  expect(rewritten.first?.[0]).toMatchObject({ type: "text", text: "Rocky" });
  expect(rewritten.second?.[0]).toMatchObject({ type: "text", text: "Fluffy" });
  expect(files.first).toEqual([copy]);
});

test("resizing a component shifts its parts around the centre and clamps the canvas", () => {
  expect(resizeComponent(component, 200, 300)).toMatchObject({
    size: [200, 300],
    elements: [{ x: 100, y: 150 }],
  });
  expect(resizeComponent(component, 0, 9000).size).toEqual([50, 2048]);
  expect(component.size).toEqual([100, 100]);
});

test("reordering preserves selection order and stops at the stacking boundaries", () => {
  expect(reorder(layers, ["b", "c"], "front").map((n) => n.id)).toEqual(["a", "d", "b", "c"]);
  expect(reorder(layers, ["b", "c"], "back").map((n) => n.id)).toEqual(["b", "c", "a", "d"]);
  expect(reorder(layers, ["b", "c"], "forward").map((n) => n.id)).toEqual(["a", "d", "b", "c"]);
  expect(reorder(layers, ["b", "c"], "backward").map((n) => n.id)).toEqual(["b", "c", "a", "d"]);
  expect(reorder(layers, ["d"], "forward").map((n) => n.id)).toEqual(["a", "b", "c", "d"]);
});

test("pasting keeps bound coordinates as references and offsets literal coordinates", () => {
  const text = newText({ x: "{listing.raw.x}" }, { x: 0, y: 10 });
  expect(paste([text], () => "new")).toMatchObject([{ x: "{listing.raw.x}", y: 58 }]);
});

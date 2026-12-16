import { expect, test } from "vitest";
import { newComponent, newText } from "./model";
import {
  detachInstance,
  tokenEdit,
  issuesFor,
  needs,
  resolveNodes,
  variableValue,
} from "./resolve";
import type { Component, Context, Layer } from "./types";

const component: Component = {
  id: "badge",
  name: "Badge",
  size: [100, 100],
  variables: [
    { name: "caption", label: "Caption", kind: "text", default: "{listing.name}" },
    { name: "opacity", label: "Opacity", kind: "number", default: 80 },
  ],
  elements: [
    newText({ id: "title", text: "Hi {var.caption}!", opacity: "{var.opacity}" }, { x: 50, y: 50 }),
  ],
};
const ctx: Context = { listing: { name: "Rocky" } };

test("component copies use defaults, overrides, display factors and stable child ids", () => {
  const copy = newComponent(component, { x: 200, y: 300 });
  copy.id = "copy";
  expect(resolveNodes([copy], [component], ctx)).toMatchObject([
    {
      type: "group",
      width: 100,
      height: 100,
      children: [{ id: "copy/title", text: "Hi Rocky!", opacity: 0.8 }],
    },
  ]);
  expect(variableValue(component, { caption: "Fluffy" }, "caption", ctx)).toEqual({
    value: "Fluffy",
    issues: [],
    own: true,
  });
  expect(
    resolveNodes([{ ...copy, values: { caption: "Fluffy" } }], [component], ctx),
  ).toMatchObject([{ children: [{ text: "Hi Fluffy!" }] }]);
});

test("detaching bakes copy transforms and escapes the displayed text", () => {
  const copy = {
    ...newComponent(component, { x: 200, y: 300 }, 2),
    rotation: 90,
    values: { caption: "{{literal}" },
  };
  const part = detachInstance(copy, component, ctx, () => "fresh")[0];
  expect(part).toMatchObject({
    id: "fresh",
    x: 200,
    y: 300,
    rotation: 90,
    scaleX: 2,
    scaleY: 2,
    text: "Hi {{literal}!",
  });
  expect(tokenEdit("Hi {var.caption}!", "Hi Rocky!")).toEqual({ name: "caption", value: "Rocky" });
  expect(tokenEdit("Hi {var.caption}!", "Changed entirely")).toBeNull();
});

test("detaching keeps a part its copy hides, filled in like the rest", () => {
  const optional: Component = {
    ...component,
    variables: [
      ...component.variables,
      { name: "show", label: "Show", kind: "visible", default: true },
    ],
    elements: [
      newText({ text: "Hi {var.caption}!", visible: "{var.show}" }, { x: 50, y: 50 }),
      newText({ text: "{var.caption}", visible: false }, { x: 50, y: 50 }),
    ],
  };
  const copy = { ...newComponent(optional, { x: 0, y: 0 }), values: { show: false } };
  expect(detachInstance(copy, optional, ctx)).toMatchObject([
    { text: "Hi Rocky!", visible: false },
    { text: "Rocky", visible: false },
  ]);
});

test("hidden copies and bound hidden elements produce neither output nor asset needs", () => {
  const hidden = newComponent(component, { x: 0, y: 0 });
  hidden.visible = false;
  const elements = [
    newText({ text: "{listing.missing}", visible: false }, { x: 0, y: 0 }),
    newText({ visible: "{listing.raw.show}" }, { x: 0, y: 0 }),
  ];
  const context = { ...ctx, listing: { name: "Rocky", raw: { show: false } } };
  expect(resolveNodes([hidden, ...elements], [component], context)).toEqual([]);
  expect(issuesFor([hidden], [component], context)).toEqual([]);
  expect(needs(resolveNodes([hidden], [component], context))).toEqual({ srcs: [], fonts: [] });
});

test("missing components and references report deduplicated errors before warnings", () => {
  const copy = newComponent({ id: "missing" }, { x: 0, y: 0 });
  const text = newText(
    { text: "{listing.sample.answer.name} {listing.sample.answer.name}" },
    { x: 0, y: 0 },
  );
  expect(issuesFor([text, copy], [], ctx)).toMatchObject([
    { level: "error", code: "component", node: copy.id },
    { level: "warning", code: "missing", node: text.id, attr: "text" },
  ]);
});

test("missing paint and pictures resolve to nothing; other missing attributes use defaults", () => {
  const element = newText(
    { fill: "{listing.field.ink}", fontSize: "{listing.field.size}" },
    { x: 0, y: 0 },
  );
  expect(resolveNodes([element], [], ctx)).toMatchObject([
    { fill: "rgba(0,0,0,0)", fontSize: 100 },
  ]);
});

test("a lock draws nothing, and detaching a locked copy keeps its parts locked", () => {
  const text = newText({}, { x: 0, y: 0 });
  const copy = newComponent(component, { x: 0, y: 0 });
  const held = [text, copy].map((layer) => ({ ...layer, locked: true }));
  expect(resolveNodes(held, [component], ctx)).toEqual(
    resolveNodes([text, copy], [component], ctx),
  );
  expect(detachInstance({ ...copy, locked: true }, component, ctx)).toSatisfy((parts: Layer[]) =>
    parts.every((part) => part.locked),
  );
});

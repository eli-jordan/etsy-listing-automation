import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, expect, it, vi } from "vitest";
import type { Component, Field, Layer } from "../../core/types";
import type { SavedDocument } from "../savedDocument";
import { LayerEditor } from "../store";
import { Panel } from "./Panel";
import { fakeApi } from "../../../test/api";
import { deferred } from "../../../test/helpers";
import { savedDocument } from "../../../test/savedDocument";

// jsdom has no canvas and no fonts.
vi.mock("./ComponentPreview", () => ({ ComponentPreview: () => null }));
vi.mock("../assets", () => ({ useFonts: () => 0 }));

const component: Component = {
  id: "badge",
  name: "Round badge",
  size: [100, 100],
  variables: [{ name: "caption", label: "Caption", kind: "text", default: "Made for" }],
  elements: [{ id: "text", type: "text", text: "{var.caption}", x: 50, y: 50 }],
};
function open(
  layers: Layer[],
  selection: string[] = [],
  definitions = [component],
  saved: SavedDocument = savedDocument({ layers }),
) {
  const editor = new LayerEditor(saved);
  editor.select(selection);
  const view = render(
    <Panel
      editor={editor}
      components={definitions}
      context={{}}
      background="/mockup.png"
      title="Dog shirt"
      size={{ width: 2048, height: 2048 }}
      visible={{ current: { x: 0, y: 0, width: 2048, height: 2048 } }}
      load={async () => ({ width: 100, height: 100 })}
    />,
  );
  return { editor, ...view };
}
beforeEach(() => localStorage.clear());

it("shows listing fields above the layers when nothing is selected", () => {
  const { editor } = open([]);
  expect(screen.getByRole("button", { name: "Listing fields" })).toBeVisible();
  expect(screen.getByText("No listing fields yet.")).toBeVisible();
  expect(screen.getByRole("list", { name: "Layers" })).toBeVisible();
  expect(editor.snapshot().canUndo).toBe(false);
  expect(screen.getByRole("button", { name: "+ Add" })).toBeVisible();
});

it("adds a typed field, changes its kind and undoes its value edit", async () => {
  const user = userEvent.setup();
  const { editor } = open([]);
  await user.click(screen.getByRole("button", { name: "+ Add" }));
  await user.click(screen.getByRole("menuitem", { name: "Colour" }));
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  await user.selectOptions(screen.getByRole("combobox", { name: "Kind of Colour 1" }), "visible");
  await user.click(screen.getByRole("switch", { name: "Colour 1 value" }));
  expect(editor.snapshot().fields).toEqual([
    { name: "field_1", label: "Colour 1", kind: "visible", value: false },
  ]);
  act(() => editor.undo());
  expect(screen.getByRole("switch", { name: "Colour 1 value" })).toBeChecked();
  act(() => editor.undo());
  expect(screen.getByRole("combobox", { name: "Kind of Colour 1" })).toHaveValue("colour");
  await act(() => editor.flush());
});

it("adds a field from the keyboard in a menu of kinds that Escape closes alone", async () => {
  const user = userEvent.setup();
  const { editor } = open([]);
  const add = screen.getByRole("button", { name: "+ Add" });
  add.focus();
  await user.keyboard("{Enter}");
  const menu = within(screen.getByRole("menu", { name: "New field" }));
  const items = menu.getAllByRole("menuitem");
  expect(items.map((item) => item.textContent)).toEqual([
    "Text",
    "Number",
    "Colour",
    "Image",
    "Font",
    "Show / hide",
  ]);
  expect(items.map((item) => item.querySelector("svg")?.dataset.kind)).toEqual([
    "text",
    "number",
    "colour",
    "image",
    "font",
    "visible",
  ]);
  expect(items[0]).toHaveFocus();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  expect(add).toHaveFocus();
  expect(editor.snapshot().fields).toEqual([]);

  await user.keyboard("{Enter}{ArrowUp}{Enter}");
  expect(editor.snapshot().fields).toEqual([expect.objectContaining({ kind: "visible" })]);
  await act(() => editor.flush());
});

it("selects a new field's name, ready to type over", async () => {
  const user = userEvent.setup();
  const { editor } = open([]);
  for (const kind of ["Text", "Colour"]) {
    await user.click(screen.getByRole("button", { name: "+ Add" }));
    await user.click(screen.getByRole("menuitem", { name: kind }));
  }
  const name = screen.getByRole<HTMLInputElement>("textbox", { name: /^Name of Colour/ });
  expect(name).toHaveFocus();
  expect([name.selectionStart, name.selectionEnd]).toEqual([0, name.value.length]);
  await act(() => editor.flush());
});

it("adds a linked component from the tool library and can undo the copy", async () => {
  const user = userEvent.setup();
  const { editor } = open([]);
  act(() => editor.setTool("component"));
  expect(screen.getByRole("heading", { name: "Add component" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Add Round badge" }));
  expect(editor.snapshot().layers).toEqual([
    expect.objectContaining({
      type: "component",
      component: "badge",
      x: 1474.56,
      y: 1474.56,
      scale: 1,
    }),
  ]);
  expect(screen.getByRole("textbox", { name: "Caption" })).toHaveTextContent("Made for");
  act(() => editor.undo());
  expect(editor.snapshot().layers).toEqual([]);
  await act(() => editor.flush());
});

it("edits a component value and resets it to its default without changing the component", async () => {
  const user = userEvent.setup();
  const { editor } = open(
    [{ id: "copy", type: "component", component: "badge", x: 20, y: 30 }],
    ["copy"],
  );
  expect(screen.getByRole("heading", { name: "Round badge" })).toBeVisible();
  expect(screen.getByText("Default")).toBeVisible();
  await user.clear(screen.getByRole("textbox", { name: "Caption" }));
  await user.type(screen.getByRole("textbox", { name: "Caption" }), "Royal pet");
  expect(editor.snapshot().layers[0]).toMatchObject({ values: { caption: "Royal pet" } });
  expect(component.variables[0]?.default).toBe("Made for");
  await user.click(screen.getByRole("button", { name: "Reset Caption to default" }));
  expect(screen.getByRole("textbox", { name: "Caption" })).toHaveTextContent("Made for");
  expect(editor.snapshot().layers[0]).toMatchObject({ values: {} });
  await act(() => editor.flush());
});

it("places, sizes and turns a component copy from number boxes, keeping its shape", async () => {
  const user = userEvent.setup();
  const copy: Layer = { id: "copy", type: "component", component: "badge", x: 10, y: 20, scale: 2 };
  const wide = { ...component, size: [400, 200] as [number, number] };
  const { editor } = open([copy], ["copy"], [wide]);
  const type = async (name: string, text: string) => {
    const box = screen.getByRole("textbox", { name });
    await user.clear(box);
    await user.type(box, `${text}{Enter}`);
  };
  expect(screen.getByRole("textbox", { name: "Height" })).toHaveValue("400");

  await type("X", "300");
  await type("Y", "-40.5");
  await type("Rotation value", "-12");
  expect(editor.snapshot().layers[0]).toMatchObject({ x: 300, y: -40.5, rotation: -12, scale: 2 });
  await type("Width", "600");
  expect(editor.snapshot().layers[0]).toMatchObject({ scale: 1.5 });
  expect(screen.getByRole("textbox", { name: "Height" })).toHaveValue("300");
  await type("Height", "0");
  expect(editor.snapshot().layers[0]).toMatchObject({ scale: 0.02 });
  await type("Scale", "50");
  expect(editor.snapshot().layers[0]).toMatchObject({ scale: 0.5 });
  act(() => editor.undo());
  expect(editor.snapshot().layers[0]).toMatchObject({ x: 300, rotation: -12, scale: 2 });
  await act(() => editor.flush());
});

it("confirms detach and selects the independent grouped parts", async () => {
  const user = userEvent.setup();
  const { editor } = open(
    [{ id: "copy", type: "component", component: "badge", x: 20, y: 30 }],
    ["copy"],
  );
  await user.click(screen.getByRole("button", { name: "Detach…" }));
  expect(editor.snapshot().layers[0]?.type).toBe("component");
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  await user.click(screen.getByRole("button", { name: "Detach…" }));
  await user.click(screen.getByRole("button", { name: "Detach" }));
  expect(editor.snapshot().layers[0]).toMatchObject({ type: "text", text: "Made for" });
  expect(editor.snapshot().layers[0]?.groupId).toBeTruthy();
  expect(editor.snapshot().selection).toEqual([editor.snapshot().layers[0]?.id]);
  expect(screen.getByRole("heading", { name: "Group" })).toBeVisible();
  await act(() => editor.flush());
});

it("edits schema settings and keeps collapsed sections when the panel remounts", async () => {
  const user = userEvent.setup();
  const layers: Layer[] = [{ id: "text", type: "text", text: "Hello", fontSize: 100, opacity: 1 }];
  const { editor, unmount } = open(layers, ["text"]);
  expect(screen.getByRole("heading", { name: "Text" })).toBeVisible();
  await user.clear(screen.getByRole("textbox", { name: "Size" }));
  await user.type(screen.getByRole("textbox", { name: "Size" }), "64");
  await user.clear(screen.getByRole("textbox", { name: "Opacity value" }));
  await user.type(screen.getByRole("textbox", { name: "Opacity value" }), "50");
  expect(editor.snapshot().layers[0]).toMatchObject({ fontSize: 64, opacity: 0.5 });
  await user.click(screen.getByRole("button", { name: "Style" }));
  expect(screen.queryByRole("slider", { name: "Curve" })).not.toBeInTheDocument();
  await act(() => editor.flush());
  unmount();
  open(layers, ["text"]);
  expect(screen.getByRole("button", { name: "Style" })).toHaveAttribute("aria-expanded", "false");
});

it("groups a multiple selection, aligns its centres, reorders and deletes it", async () => {
  const user = userEvent.setup();
  const { editor } = open(
    [
      { id: "a", type: "text", text: "A", x: 10, y: 20 },
      { id: "b", type: "text", text: "B", x: 50, y: 60 },
    ],
    ["a", "b"],
  );
  expect(screen.getByRole("heading", { name: "2 selected" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Align horizontal centres" }));
  expect(editor.snapshot().layers.map((layer) => layer.x)).toEqual([30, 30]);
  await user.click(screen.getByRole("button", { name: "Group selection" }));
  expect(screen.getByRole("heading", { name: "Group" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Ungroup selection" }));
  expect(editor.snapshot().layers.every((layer) => layer.groupId === undefined)).toBe(true);
  act(() => editor.select(["a"]));
  await user.click(screen.getByRole("button", { name: "Bring forward" }));
  expect(editor.snapshot().layers.map((layer) => layer.id)).toEqual(["b", "a"]);
  await user.click(screen.getByRole("button", { name: "Delete selection" }));
  expect(editor.snapshot().layers.map((layer) => layer.id)).toEqual(["b"]);
  await act(() => editor.flush());
});

it("hides conditional image controls and removes an existing reference", async () => {
  const user = userEvent.setup();
  const { editor } = open(
    [{ id: "image", type: "image", src: "{listing.design}", fit: "cover" }],
    ["image"],
  );
  expect(screen.getByRole("slider", { name: "Focus ↔" })).toBeVisible();
  await user.click(screen.getByRole("radio", { name: "Whole" }));
  expect(screen.queryByRole("slider", { name: "Focus ↔" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Stop using Design" }));
  expect(screen.getByRole("button", { name: /^Picture:/ })).toBeVisible();
  expect(editor.snapshot().layers[0]).toMatchObject({
    fit: "contain",
    src: null,
  });
  await act(() => editor.flush());
});

it.each([
  ["text", "Add Handwritten", { type: "text", text: "Made with love", fontFamily: "Caveat" }],
  ["image", "card.png", { type: "image", src: "common-media/card.png", width: 700, height: 700 }],
  ["sticker", "Crown", { type: "art", src: "sticker:fluent/crown", width: 360, height: 360 }],
] as const)("adds from the %s library at the image centre", async (tool, label, expected) => {
  fakeApi()
    .on("GET", "/api/common-media", () => [
      { name: "card.png", ref: "common-media/card.png", kind: "image" },
    ])
    .on("GET", "/api/stickers", () => [
      { src: "sticker:fluent/crown", label: "crown", uploaded: false },
    ]);
  const user = userEvent.setup();
  const { editor } = open([]);
  act(() => editor.setTool(tool));
  await user.click(await screen.findByRole("button", { name: label }));
  expect(editor.snapshot().layers).toEqual([
    expect.objectContaining({ ...expected, x: 1024, y: 1024 }),
  ]);
  expect(editor.snapshot().tool).toBe("select");
  await act(() => editor.flush());
});

it("edits typed component values and undoes each toggle separately", async () => {
  const user = userEvent.setup();
  const definition: Component = {
    ...component,
    variables: [
      { name: "size", label: "Size", kind: "number", default: 10 },
      { name: "colour", label: "Colour", kind: "colour", default: "#ffffff" },
      { name: "show", label: "Show icon", kind: "visible", default: true },
    ],
  };
  const { editor } = open(
    [{ id: "copy", type: "component", component: "badge", x: 0, y: 0 }],
    ["copy"],
    [definition],
  );
  const kinds = ["Size", "Colour", "Show icon"].map((name) =>
    screen.getByText(name).parentElement?.querySelector("[data-kind]")?.getAttribute("data-kind"),
  );
  expect(kinds).toEqual(["number", "colour", "visible"]);
  expect(
    screen.getByText("To share a value across images, point it at a listing field."),
  ).toBeVisible();
  await user.clear(screen.getByRole("textbox", { name: "Size" }));
  await user.type(screen.getByRole("textbox", { name: "Size" }), "20");
  await user.click(screen.getByRole("radio", { name: "#7a4fd6" }));
  await user.click(screen.getByRole("switch", { name: "Show icon" }));
  await user.click(screen.getByRole("switch", { name: "Show icon" }));
  act(() => editor.undo());
  expect(editor.snapshot().layers[0]).toMatchObject({
    values: { size: 20, colour: "#7a4fd6", show: false },
  });
  await act(() => editor.flush());
});

it("keeps the typing in a field's value going while its new name is being saved", async () => {
  const user = userEvent.setup();
  const read = deferred<{ fields: Field[]; files: Record<string, Layer[]> }>();
  const fields: Field[] = [{ name: "tagline", label: "Tagline", kind: "number", value: 1 }];
  const saved = savedDocument({ fields }, { readListing: () => read.promise });
  const { editor } = open([], [], [], saved);
  const name = screen.getByRole("textbox", { name: "Name of Tagline" });
  await user.clear(name);
  await user.type(name, "Gift line");
  await user.click(screen.getByRole("textbox", { name: "Tagline value" }));
  await user.keyboard("4");
  await act(async () => read.resolve({ fields, files: {} }));
  expect(await screen.findByRole("group", { name: "Gift line" })).toBeVisible();
  await user.keyboard("2");

  expect(editor.snapshot().fields).toEqual([
    { name: "gift_line", label: "Gift line", kind: "number", value: 42 },
  ]);
  await act(() => editor.flush());
});

it("keeps the box the seller moved to when a variable takes its new name", async () => {
  const user = userEvent.setup();
  const { editor } = open([], [], [], savedDocument({ layers: component.elements, component }));
  const name = screen.getByRole("textbox", { name: "Name of Caption" });
  await user.clear(name);
  await user.type(name, "Top line");
  await user.click(screen.getByRole("textbox", { name: "Caption default" }));

  expect(screen.getByRole("textbox", { name: "Top line default" })).toHaveFocus();
  await act(() => editor.flush());
});

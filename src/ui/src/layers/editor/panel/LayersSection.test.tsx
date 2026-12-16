import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it } from "vitest";
import { savedDocument } from "../../../test/savedDocument";
import type { Layer } from "../../core/types";
import { LayerEditor } from "../store";
import { LayersSection } from "./LayersSection";

it("selects, hides and deletes a named layer, then undo restores it", async () => {
  const user = userEvent.setup();
  const layers: Layer[] = [
    { id: "bottom", type: "text", text: "Bottom" },
    { id: "top", type: "text", text: "Hello {listing.field.tagline}" },
  ];
  const editor = new LayerEditor(savedDocument({ layers }));
  render(
    <LayersSection
      editor={editor}
      components={[]}
      context={{
        fields: [{ name: "tagline", label: "Tagline", kind: "text", value: "Dog people" }],
      }}
      background="/mockup.png"
    />,
  );

  expect(screen.getAllByRole("listitem").map((row) => row.textContent)).toEqual([
    "Hello Tagline",
    "Bottom",
    "Mockup",
  ]);
  await user.click(screen.getByRole("button", { name: "Hello Tagline" }));
  expect(editor.snapshot().selection).toEqual(["top"]);
  await user.click(screen.getByRole("button", { name: "Hide Hello Tagline" }));
  expect(editor.snapshot().layers[1]?.visible).toBe(false);
  await user.click(screen.getByRole("button", { name: "More for Hello Tagline" }));
  expect(within(screen.getByRole("menu")).getByText("Hello Tagline")).toBeVisible();
  await user.click(screen.getByRole("menuitem", { name: "Delete" }));
  expect(editor.snapshot().layers.map((layer) => layer.id)).toEqual(["bottom"]);
  editor.undo();
  expect(editor.snapshot().layers[1]).toMatchObject({ id: "top", visible: false });
  await editor.flush();
});

it("indents group members and protects visibility references from the group toggle", async () => {
  const user = userEvent.setup();
  const layers: Layer[] = [
    { id: "a", type: "text", text: "Bound", visible: "{listing.field.show}", groupId: "g" },
    { id: "b", type: "text", text: "Other", groupId: "g" },
  ];
  const editor = new LayerEditor(savedDocument({ layers }));
  render(<LayersSection editor={editor} components={[]} context={{}} background="/mockup.png" />);
  const members = screen.getByRole("list", { name: "Group members" });
  expect(
    within(members)
      .getAllByRole("listitem")
      .map((row) => row.textContent),
  ).toEqual(["Other", "Bound"]);
  expect(screen.queryByRole("button", { name: "Hide Bound" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Hide Group" })).not.toBeInTheDocument();
  expect(screen.getAllByTitle("Shown when {listing.field.show} is on")).toHaveLength(2);
  await user.click(screen.getByRole("button", { name: "Group" }));
  expect(editor.snapshot().selection).toEqual(["b", "a"]);
  await user.pointer({
    target: screen.getByRole("button", { name: "Bound" }),
    keys: "[MouseRight]",
  });
  expect(within(screen.getByRole("menu")).getByText("Bound")).toBeVisible();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  expect(editor.snapshot().layers).toEqual(layers);
});

it("locks and unlocks from the row or its menu, and keeps a locked layer from being deleted", async () => {
  const user = userEvent.setup();
  const layers: Layer[] = [{ id: "a", type: "text", text: "Hello" }];
  const editor = new LayerEditor(savedDocument({ layers }));
  render(<LayersSection editor={editor} components={[]} context={{}} background="/mockup.png" />);

  await user.click(screen.getByRole("button", { name: "Lock Hello" }));
  expect(editor.snapshot().layers[0]?.locked).toBe(true);
  await user.click(screen.getByRole("button", { name: "Hello" }));
  expect(editor.snapshot().selection).toEqual(["a"]);

  await user.click(screen.getByRole("button", { name: "More for Hello" }));
  expect(screen.getByRole("menuitem", { name: "Delete" })).toBeDisabled();
  await user.click(screen.getByRole("menuitem", { name: "Unlock" }));
  expect(editor.snapshot().layers).toEqual(layers);
});

import { expect, it } from "vitest";
import type { Component, Layer } from "../core/types";
import { LayerEditor } from "./store";

it("renames a variable and its copy overrides, and undoes definition and files together", async () => {
  const component: Component = {
    id: "badge",
    name: "Badge",
    size: [800, 600],
    variables: [{ name: "caption", label: "Caption", kind: "text", default: "Hello" }],
    elements: [{ id: "text", type: "text", text: "Hi {var.caption}" }],
  };
  let files: Record<string, Layer[]> = {
    image: [
      {
        id: "copy",
        type: "component",
        component: "badge",
        x: 0,
        y: 0,
        values: { caption: "World" },
      },
    ],
  };
  let saved = component;
  const editor = new LayerEditor(
    { layers: component.elements, version: "1" },
    {
      load: async () => ({ layers: saved.elements, version: "1", component: saved }),
      save: async (layers, _version, document) => {
        if (!document?.component) throw new Error("Missing component document");
        saved = document.component;
        files = document.files;
        return { layers, version: "2" };
      },
    },
    undefined,
    undefined,
    undefined,
    { initial: component, loadFiles: async () => files },
  );
  await editor.renameVariable("caption", "Bottom line");
  await editor.flush();
  expect(saved.elements[0]?.text).toBe("Hi {var.bottom_line}");
  expect(files.image?.[0]).toMatchObject({ values: { bottom_line: "World" } });
  editor.undo();
  await editor.flush();
  expect(saved.variables[0]?.name).toBe("caption");
  expect(files.image?.[0]).toMatchObject({ values: { caption: "World" } });
});

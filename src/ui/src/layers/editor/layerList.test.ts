import { describe, expect, it } from "vitest";
import type { Component, Context, Layer } from "../core/types";
import { layerName, layerRows } from "./layerList";

const BADGE: Component = {
  id: "round-badge",
  name: "Round badge",
  size: [160, 160],
  variables: [{ name: "bottom", label: "Bottom line", kind: "text", default: "" }],
  elements: [],
};
const CTX: Context = {
  listing: {
    name: "dog",
    questions: [{ id: "q1", fills: "name", label: "Pet name", type: "text" }],
  },
  fields: [{ name: "tagline", label: "Tagline", kind: "text", value: "Hi" }],
};
const at = { x: 0, y: 0 };
const text = (id: string, value: string, extra: Partial<Layer> = {}): Layer =>
  ({ id, type: "text", text: value, ...at, ...extra }) as Layer;

describe("a layer's name in the list", () => {
  const name = (layer: Layer) => layerName(layer, [BADGE], CTX);

  it("shows references by their label, never in braces", () => {
    expect(name(text("a", "Hi {listing.sample.answer.name}!"))).toBe("Hi Pet name!");
    expect(name(text("b", "{listing.field.tagline}"))).toBe("Tagline");
    expect(name(text("c", "Price {{5}"))).toBe("Price {5}");
    expect(name(text("d", "{listing.field.gone}"))).toBe("gone");
    expect(name(text("e", "  "))).toBe("Empty text");
  });

  it("names a component copy by its component, a variable inside one by its label", () => {
    const copy: Layer = { id: "i", type: "component", component: "round-badge", ...at };
    expect(name(copy)).toBe("Round badge");
    expect(name({ ...copy, component: "gone" })).toBe("Missing component");
    expect(layerName(text("v", "{var.bottom}"), [], CTX, BADGE.variables)).toBe("Bottom line");
  });

  it("names stickers, pictures and shapes", () => {
    const art = { id: "s", type: "art", src: "sticker:fluent/red_heart", ...at } as Layer;
    const picture = { id: "p", type: "image", src: "common-media/size-guide.png", ...at } as Layer;
    const bound = { id: "q", type: "image", src: "{listing.field.tagline}", ...at } as Layer;
    const star = { id: "r", type: "shape", shape: "star", ...at } as Layer;
    const plain = { id: "t", type: "shape", ...at } as Layer;
    const unknown = { id: "u", type: "shape", shape: "{var.shape}", ...at } as Layer;
    expect([art, picture, bound, star, plain, unknown].map(name)).toEqual([
      "Red Heart",
      "size-guide",
      "Tagline",
      "Star",
      "Rectangle",
      "Shape",
    ]);
  });
});

describe("the layers list's rows", () => {
  it("puts the top layer first and a group once, at its top member, with its members", () => {
    const layers = [
      text("bottom", "1"),
      text("g1", "2", { groupId: "g" }),
      text("g2", "3", { groupId: "g" }),
      text("top", "4"),
    ];

    expect(layerRows(layers)).toEqual([
      { layer: layers[3] },
      { group: "g", members: [layers[2], layers[1]] },
      { layer: layers[0] },
    ]);
  });
});

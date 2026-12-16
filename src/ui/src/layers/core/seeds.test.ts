import { expect, test } from "vitest";
import { newComponent } from "./model";
import { issuesFor, needs, resolveNodes } from "./resolve";
import { SEED_COMPONENTS } from "./seeds";

test("a new Ribbon banner reads as a label, not the listing's folder name", () => {
  const ribbon = SEED_COMPONENTS.find((c) => c.id === "ribbon");
  expect(ribbon?.variables.find((v) => v.name === "label")?.default).toBe("Made for you");
});

test("the six seed components resolve using only portable defaults and sticker ids", () => {
  expect(SEED_COMPONENTS.map((c) => c.id)).toEqual([
    "polaroid",
    "polaroid-design",
    "round-badge",
    "name-tag",
    "ribbon",
    "speech",
  ]);
  const context = {
    listing: {
      name: "Rocky",
      designs: { default: "design.png" },
      questions: [{ id: "photo", fills: "subject", label: "Photo", type: "photo" }],
      samples: [{ id: "s1", label: "Rocky", answers: { photo: "photo.png" }, proofs: {} }],
    },
    image: { sample: { id: "s1", proof: "v1" } },
  };
  for (const component of SEED_COMPONENTS) {
    const copy = newComponent(component, { x: 0, y: 0 });
    expect(issuesFor([copy], SEED_COMPONENTS, context)).toEqual([]);
  }
  expect(
    needs(
      resolveNodes(
        SEED_COMPONENTS.map((c) => newComponent(c, { x: 0, y: 0 })),
        SEED_COMPONENTS,
        context,
      ),
    ).srcs,
  ).toEqual(["photo.png", "design.png", "sticker:fluent/paw_prints"]);
});

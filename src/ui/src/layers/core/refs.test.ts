import { expect, test } from "vitest";
import {
  allowed,
  coerce,
  fits,
  catalogue,
  describeRef,
  envFor,
  evaluate,
  fieldsUsed,
  parse,
  refsIn,
  renameRefs,
  serialize,
  singleRef,
} from "./refs";
import type { Context, Field, Layer } from "./types";

const ctx: Context = {
  listing: {
    name: "rock-shirt",
    title: "Rock shirt",
    designs: { default: "design.png", black: "black.png" },
    questions: [
      { id: "q1", fills: "name", label: "Pet name", type: "text" },
      { id: "q2", fills: "subject", label: "Pet photo", type: "photo" },
    ],
    samples: [
      {
        id: "s1",
        label: "Rocky",
        answers: { q1: "Rocky", q2: "photo.png" },
        proofs: { v1: "first.png", v2: "proof.png" },
        proof: "proof.png",
      },
    ],
    raw: { count: 12, nested: { ink: "#abcdef" } },
  },
  image: {
    colour: "black",
    colourName: "Black",
    colourHex: "#000000",
    sample: { id: "s1", proof: "v1" },
  },
  fields: [
    {
      name: "greeting",
      label: "Greeting",
      kind: "text",
      value: "Long live {listing.sample.answer.name}",
    },
  ],
};

test("templates escape braces and rewrite references without changing literal text", () => {
  const text = "{{listing.name} says {listing.sample.answer.name}! {unfinished";
  expect(parse(text)).toEqual([
    { lit: "{listing.name} says " },
    { ref: "listing.sample.answer.name" },
    { lit: "! {unfinished" },
  ]);
  expect(serialize(parse(text))).toBe(
    "{{listing.name} says {listing.sample.answer.name}! {{unfinished",
  );
  expect(refsIn(text)).toEqual(["listing.sample.answer.name"]);
  expect(singleRef("{ var.tilt }")).toBe("var.tilt");
  expect(singleRef("Hi {var.tilt}")).toBeNull();
  expect(renameRefs("{{var.x} {var.x} {var.xyz}", "var.x", "var.y")).toBe(
    "{{var.x} {var.y} {var.xyz}",
  );
});

test("listing references read answers, designs, named samples and nested fields", () => {
  expect(evaluate("Hi {listing.field.greeting}!", "text", envFor(ctx))).toEqual({
    value: "Hi Long live Rocky!",
    issues: [],
  });
  for (const path of [
    "listing.sample.first_image",
    "listing.sample.answer.subject",
    "listing.samples.s1.first_image",
  ]) {
    expect(evaluate(`{${path}}`, "image", envFor(ctx)).value).toBe("photo.png");
  }
  expect(evaluate("{listing.design}", "image", envFor(ctx)).value).toBe("black.png");
  for (const sample of ["sample", "samples.s1"])
    expect(evaluate(`{listing.${sample}.proof}`, "image", envFor(ctx)).value).toBe("proof.png");
  expect(evaluate("{listing.raw.count}", "number", envFor(ctx)).value).toBe(12);
  expect(describeRef("listing.sample.answer.name", ctx)?.label).toBe("Pet name");
  expect(catalogue({ ctx, where: "free", slot: "image" }).map((r) => r.path)).toContain(
    "listing.sample.first_image",
  );
});

test.each([
  ["{listing.name}", "component", "Listing name can't be used inside a graphic component"],
  ["{listing.field.a}", "default", "{listing.field.a} can't be used in a variable's default"],
  ["{var.caption}", "free", "{var.caption} works only inside a graphic component"],
  ["{var.caption}", "field", "{var.caption} works only inside a graphic component"],
  ["{shop.name}", "free", "Unknown reference {shop.name}"],
] as const)("%s in a %s value says where it can be used", (value, where, message) => {
  expect(evaluate(value, "text", envFor(ctx, { where })).issues).toMatchObject([
    { level: "error", message },
  ]);
});

test("scopes, missing values and cycles produce actionable issues", () => {
  const env = envFor(ctx);
  expect(evaluate("{var.missing}", "text", env).issues[0]?.code).toBe("scope");
  expect(evaluate("{listing.unknown}", "text", env).issues[0]).toMatchObject({
    level: "error",
    code: "unknown",
  });
  expect(evaluate("{listing.sample.answer.unknown}", "text", env)).toMatchObject({
    value: "",
    issues: [{ level: "warning", code: "missing" }],
  });
  const cycle = {
    ...ctx,
    fields: [
      { name: "a", label: "A", kind: "text" as const, value: "{listing.field.b}" },
      { name: "b", label: "B", kind: "text" as const, value: "{listing.field.a}" },
    ],
  };
  expect(evaluate("{listing.field.a}", "text", envFor(cycle)).issues[0]?.code).toBe("cycle");
  expect(allowed("listing.sample.first_image", "default")).toBe(true);
  expect(allowed("listing.sample.answer.name", "default")).toBe(false);
  expect(allowed("listing.name", "component")).toBe(false);
  expect(allowed("var.name", "component")).toBe(true);
  expect(catalogue({ ctx, where: "default" }).map((r) => r.path)).not.toContain(
    "listing.field.greeting",
  );
});

test("kinds coerce display values and filter references by the receiving slot", () => {
  expect(coerce(" 12 ", "number")).toBe(12);
  expect(coerce("no", "visible")).toBe(false);
  expect(coerce(" ON ", "visible")).toBe(true);
  expect(coerce("#abcdef", "colour")).toBe("#abcdef");
  expect(coerce("garbage", "colour")).toBeUndefined();
  expect(coerce("garbage", "number")).toBeUndefined();
  expect(coerce(true, "number")).toBeUndefined();
  expect(coerce(false, "text")).toBeUndefined();
  expect(fits("text", "font")).toBe(true);
  expect(fits("image", "text")).toBe(false);
  expect(fits("text", "number", { raw: true, value: "12" })).toBe(true);
  expect(evaluate("{listing.name}", "number", envFor(ctx)).issues[0]?.code).toBe("type");
});

test("the context can supply the design already selected by the artwork resolver", () => {
  const context = { ...ctx, listing: { ...ctx.listing, name: "Rocky", design: "resolved.png" } };
  expect(evaluate("{listing.design}", "image", envFor(context)).value).toBe("resolved.png");
});

test("finds the fields an image uses, through copies and other fields, once each", () => {
  const field = (name: string, value: string): Field => ({
    name,
    label: name,
    kind: "text",
    value,
  });
  const fields = [
    field("a", "{listing.field.b}"),
    field("b", "{listing.field.a}"),
    field("c", "x"),
    field("d", "x"),
  ];
  const layers: Layer[] = [
    { id: "1", type: "component", component: "k", x: 0, y: 0, values: { v: "{listing.field.a}" } },
    { id: "2", type: "text", text: "Hi {listing.field.d} {listing.field.gone}" },
  ];

  expect(fieldsUsed(layers, fields).map((f) => f.name)).toEqual(["a", "b", "d"]);
});

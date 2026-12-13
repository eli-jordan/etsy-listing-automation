import Konva from "konva";
import { expect, test, vi } from "vitest";
import { newText } from "../src/layers/core/model";
import { handle, type Backend } from "./protocol";

const backend = (overrides: Partial<Backend> = {}): Backend => ({
  api: Konva,
  loadImage: vi.fn(async () => ({ width: 10, height: 10 })),
  registerFont: vi.fn(async () => undefined),
  pixels: () => new Uint8Array(4),
  write: vi.fn(async () => undefined),
  versions: () => ({ renderer: "abc", konva: "10.14.0", canvas: "1.2.1" }),
  ...overrides,
});
const ask = (request: unknown, b = backend()) => handle(JSON.stringify(request), b);

test("version answers the backend's versions", async () => {
  expect(await ask({ op: "version" })).toEqual({
    ok: true,
    renderer: "abc",
    konva: "10.14.0",
    canvas: "1.2.1",
  });
});

test("issues evaluates references without drawing", async () => {
  const text = { ...newText({ text: "{listing.field.tagline}" }, { x: 0, y: 0 }), id: "t" };
  const answer = await ask({ op: "issues", layers: [text], components: [], context: {} });
  expect(answer.ok).toBe(true);
  expect(answer.issues).toEqual([
    expect.objectContaining({ level: "warning", node: "t", path: "listing.field.tagline" }),
  ]);
});

test("issues also answers the pictures and fonts the scene needs and its resolved values", async () => {
  const text = {
    ...newText({ text: "Hi {listing.name}", fontFamily: "Pacifico" }, { x: 0, y: 0 }),
    id: "t",
  };
  const image = { id: "p", type: "image", src: "{listing.design}", x: 1, y: 1 };
  const context = { listing: { name: "demo", design: "designs/a.png", title: "unused" } };
  const answer = await ask({ op: "issues", layers: [text, image], components: [], context });
  expect(answer.needs).toEqual({
    srcs: ["designs/a.png"],
    fonts: [{ family: "Pacifico", weight: 400 }],
  });
  expect(answer.resolved).toEqual([
    expect.objectContaining({ id: "t", text: "Hi demo" }),
    expect.objectContaining({ id: "p", src: "designs/a.png" }),
  ]);
  expect(JSON.stringify(answer.resolved)).not.toContain("unused");
});

test("a malformed line, an unknown op and a failed draw are answers, not crashes", async () => {
  expect(await handle("{not json", backend())).toEqual({
    ok: false,
    error: expect.stringContaining("JSON"),
  });
  expect(await ask({ op: "paint" })).toEqual({ ok: false, error: 'Unknown request "paint"' });
  const image = {
    id: "p",
    type: "image",
    src: "common-media/missing.png",
    x: 1,
    y: 1,
    width: 4,
    height: 4,
  };
  const failed = await ask({
    op: "render",
    size: { width: 8, height: 8 },
    layers: [image],
    components: [],
    context: {},
    assets: {},
    fonts: [],
    out: "x.rgba",
  });
  expect(failed).toEqual({
    ok: false,
    error: "No file was given for the picture common-media/missing.png",
  });
});

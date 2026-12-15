import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, client } from "./client";
import { fontFileUrl, nameTakenOf, stickerUrl, uploadCommonMedia } from "./layerAssets";
import { ok } from "../test/api";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("fonts", () => {
  it("names a font file by family and weight, encoded", () => {
    expect(fontFileUrl("Bebas Neue", 700)).toBe("/api/fonts/file?family=Bebas+Neue&weight=700");
  });
});

describe("stickers", () => {
  it("turns a sticker ref into the URL its SVG loads from", () => {
    expect(stickerUrl("sticker:fluent/red_heart")).toBe("/api/stickers/fluent/red_heart.svg");
    expect(stickerUrl("common-media/paw.png")).toBeNull();
    expect(stickerUrl("sticker:fluent")).toBeNull();
  });
});

describe("common-media uploads", () => {
  const file = new File(["png"], "paw.png", { type: "image/png" });
  const summary = {
    name: "paw.png",
    file: "common-media/paw.png",
    ref: "common-media/paw.png",
    kind: "image",
  };

  it("sends the file, and overwrite only when asked", async () => {
    // jsdom can't send a FormData through fetch, so the request is read off the client call.
    const post = vi.spyOn(client, "POST").mockResolvedValue(ok(summary));

    await expect(uploadCommonMedia(file)).resolves.toEqual(summary);
    await uploadCommonMedia(file, { overwrite: true });

    type Sent = [string, { body: FormData; params: unknown }];
    const [path, first] = post.mock.calls[0] as unknown as Sent;
    const [, second] = post.mock.calls[1] as unknown as Sent;
    expect(path).toBe("/api/common-media");
    expect(first.body.get("file")).toBe(file);
    expect(first.params).toEqual({ query: { overwrite: false } });
    expect(second.params).toEqual({ query: { overwrite: true } });
  });

  it("says what a taken name clashes with", async () => {
    const taken = {
      detail: "common-media/paw.png already holds another file",
      name: "paw.png",
      suggestion: "paw-2.png",
      used_by: ["pet-tee"],
      components: ["polaroid"],
    };
    const error = await ApiError.of(Response.json(taken, { status: 409 }));
    vi.spyOn(client, "POST").mockRejectedValue(error);

    const refused = await uploadCommonMedia(file).catch((exc: unknown) => exc);

    expect(nameTakenOf(refused)).toEqual({
      name: "paw.png",
      suggestion: "paw-2.png",
      usedBy: ["pet-tee"],
      components: ["polaroid"],
    });
    expect(nameTakenOf(new ApiError(409, "other"))).toBeNull();
    expect(nameTakenOf(new Error("x"))).toBeNull();
  });
});

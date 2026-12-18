import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, client } from "./client";
import { fontFileUrl, layerPictureUrl, nameTakenOf, uploadCommonMedia } from "./layerAssets";
import { ok } from "../test/api";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("fonts", () => {
  it("names a font file by family and weight, encoded", () => {
    expect(fontFileUrl("Bebas Neue", 700)).toBe("/api/fonts/file?family=Bebas+Neue&weight=700");
  });
});

describe("pictures", () => {
  it.each([
    [layerPictureUrl("sticker:fluent/paw"), "src=sticker%3Afluent%2Fpaw"],
    [layerPictureUrl("./a&b +1.png", "shirt"), "src=.%2Fa%26b+%2B1.png&listing=shirt"],
    [
      layerPictureUrl("common-media/a.png", "shirt", 2),
      "src=common-media%2Fa.png&listing=shirt&v=2",
    ],
    [
      layerPictureUrl("common-media/a.png", undefined, 2, { thumbnail: true }),
      "src=common-media%2Fa.png&thumbnail=true&v=2",
    ],
    [
      layerPictureUrl("designs/a.png", "shirt", 0, { editor: true }),
      "src=designs%2Fa.png&listing=shirt&editor=true",
    ],
  ])("asks the server for the value itself: %s", (url, query) => {
    expect(url).toBe(`/api/layer-picture?${query}`);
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

import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, client } from "./client";
import { sampleFileUrl, saveSample, type SamplesPage } from "./samples";
import { fakeApi, ok, refusal } from "../test/api";

afterEach(() => {
  vi.restoreAllMocks();
});

const PAGE: SamplesPage = { samples: [], run: null, thread: null, max_spend: "0.60" };
describe("saveSample", () => {
  it("adds a sample with its answers as JSON and its photo as a file", async () => {
    const post = vi.spyOn(client, "POST").mockResolvedValue(ok(PAGE));
    const photo = new File(["x"], "biscuit.jpg", { type: "image/jpeg" });

    await saveSample("pet tee", { id: null, label: "Golden", answers: { name: "BISCUIT" }, photo });

    const [path, init] = post.mock.calls[0] as unknown as [string, { body: FormData }];
    expect(path).toBe("/api/listings/{name}/samples");
    expect(init.body.get("label")).toBe("Golden");
    expect(init.body.get("answers")).toBe('{"name":"BISCUIT"}');
    expect(init.body.get("photo")).toBe(photo);
  });

  it("edits a sample in place, keeping its photo when none is sent", async () => {
    const put = vi.spyOn(client, "PUT").mockResolvedValue(ok(PAGE));

    await saveSample("pet", { id: "s2", label: "Golden", answers: {}, photo: null });

    const [path, init] = put.mock.calls[0] as unknown as [
      string,
      { params: { path: { sample: string } }; body: FormData },
    ];
    expect(path).toBe("/api/listings/{name}/samples/{sample}");
    expect(init.params.path.sample).toBe("s2");
    expect(init.body.has("photo")).toBe(false);
  });

  it("says why the server refused the sample", async () => {
    fakeApi().on("POST", "/api/listings/{name}/samples", () =>
      refusal(422, "answer the required question first: Photo"),
    );

    await expect(
      saveSample("pet", { id: null, label: "", answers: {}, photo: null }),
    ).rejects.toEqual(new ApiError(422, "answer the required question first: Photo"));
  });
});

describe("sampleFileUrl", () => {
  it("serves a sample's file as the listing's own, changing with its version", () => {
    expect(sampleFileUrl("pet tee", "s1", "proofs/v1.png", "2026-12-03T09:00:00Z")).toBe(
      "/api/files/listings/pet%20tee/samples%2Fs1%2Fproofs%2Fv1.png?v=2026-12-03T09%3A00%3A00Z",
    );
    expect(sampleFileUrl("pet", "s1", "photo.jpg", "x", "thumbnail")).toBe(
      "/api/files/listings/pet/samples%2Fs1%2Fphoto.jpg?thumbnail=1&v=x",
    );
    expect(sampleFileUrl("pet", "s1", "proofs/v1.png", "x", "editor")).toBe(
      "/api/files/listings/pet/samples%2Fs1%2Fproofs%2Fv1.png?editor=1&v=x",
    );
  });
});

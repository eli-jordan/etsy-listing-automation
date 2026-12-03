import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./client";
import {
  SamplesApiError,
  generateSamples,
  sampleFileUrl,
  saveSample,
  type SamplesPage,
} from "./samples";

afterEach(() => {
  vi.restoreAllMocks();
});

const PAGE: SamplesPage = { samples: [], run: null, session: null, max_spend: "0.60" };
const ok = (data: unknown) =>
  ({ data, error: undefined, response: new Response(null, { status: 200 }) }) as never;

describe("saveSample", () => {
  it("adds a sample with its answers as JSON and its photo as a file", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(PAGE));
    const photo = new File(["x"], "biscuit.jpg", { type: "image/jpeg" });

    await saveSample("pet tee", { id: null, label: "Golden", answers: { name: "BISCUIT" }, photo });

    const [path, init] = post.mock.calls[0] as unknown as [string, { body: FormData }];
    expect(path).toBe("/api/listings/{name}/samples");
    expect(init.body.get("label")).toBe("Golden");
    expect(init.body.get("answers")).toBe('{"name":"BISCUIT"}');
    expect(init.body.get("photo")).toBe(photo);
  });

  it("edits a sample in place, keeping its photo when none is sent", async () => {
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok(PAGE));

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
    vi.spyOn(api, "POST").mockResolvedValue({
      data: undefined,
      error: { detail: "answer the required question first: Photo" },
      response: new Response(null, { status: 422 }),
    } as never);

    await expect(
      saveSample("pet", { id: null, label: "", answers: {}, photo: null }),
    ).rejects.toEqual(new SamplesApiError("answer the required question first: Photo"));
  });
});

describe("generateSamples", () => {
  it("sends the spending cap", async () => {
    const post = vi.spyOn(api, "POST").mockResolvedValue(ok(PAGE));

    await generateSamples("pet", "0.45");

    const [path, init] = post.mock.calls[0] as unknown as [string, { body: unknown }];
    expect(path).toBe("/api/listings/{name}/samples/runs");
    expect(init.body).toEqual({ max_spend: "0.45" });
  });
});

describe("sampleFileUrl", () => {
  it("serves a sample's file as the listing's own, changing with its version", () => {
    expect(sampleFileUrl("pet tee", "s1", "proofs/v1.png", "2026-12-03T09:00:00Z")).toBe(
      "/api/listings/pet%20tee/media-files/samples/s1/proofs/v1.png/file?v=2026-12-03T09%3A00%3A00Z",
    );
    expect(sampleFileUrl("pet", "s1", "photo.jpg", "x", "thumbnail")).toBe(
      "/api/listings/pet/media-files/samples/s1/photo.jpg/thumbnail?v=x",
    );
  });
});

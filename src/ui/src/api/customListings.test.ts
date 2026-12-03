import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./client";
import {
  CustomListingsApiError,
  listProofModels,
  modelInfo,
  styleReferenceUrl,
  uploadStyleReference,
} from "./customListings";

afterEach(() => {
  vi.restoreAllMocks();
});

const ok = (data: unknown) =>
  ({ data, error: undefined, response: new Response(null, { status: 200 }) }) as never;

describe("listProofModels", () => {
  it("answers each model with its label, why and price in dollars", async () => {
    vi.spyOn(api, "GET").mockResolvedValue(
      ok([
        { id: "nano-banana-2.1", cost: "0.03" },
        { id: "new-model", cost: null },
      ]),
    );

    await expect(listProofModels()).resolves.toEqual([
      {
        id: "nano-banana-2.1",
        label: "Nano Banana 2.1",
        why: "Follows the style reference closely",
        cost: 0.03,
      },
      { id: "new-model", label: "new-model", why: "", cost: null },
    ]);
  });
});

describe("uploadStyleReference", () => {
  it("sends the file and answers the ref to save", async () => {
    const put = vi.spyOn(api, "PUT").mockResolvedValue(ok({ ref: "./style-reference.png" }));
    const file = new File(["x"], "badge.png", { type: "image/png" });

    await expect(uploadStyleReference("pet tee", file)).resolves.toBe("./style-reference.png");
    const [path, init] = put.mock.calls[0] as unknown as [string, { body: FormData }];
    expect(path).toBe("/api/listings/{name}/style-reference");
    expect(init.body.get("file")).toBe(file);
  });

  it("says why the server refused the file", async () => {
    vi.spyOn(api, "PUT").mockResolvedValue({
      data: undefined,
      error: { detail: "a style reference must be a PNG or JPEG" },
      response: new Response(null, { status: 422 }),
    } as never);

    await expect(uploadStyleReference("pet", new File(["x"], "a.gif"))).rejects.toEqual(
      new CustomListingsApiError("a style reference must be a PNG or JPEG"),
    );
  });
});

describe("styleReferenceUrl", () => {
  it("names the listing and changes with the ref, so a replaced file reloads", () => {
    expect(styleReferenceUrl("pet tee", "./style-reference.png")).toBe(
      "/api/listings/pet%20tee/style-reference?ref=.%2Fstyle-reference.png",
    );
  });
});

describe("modelInfo", () => {
  it("labels a known model and falls back to the id", () => {
    expect(modelInfo("gpt-image-2").label).toBe("GPT Image 2");
    expect(modelInfo("other").label).toBe("other");
  });
});

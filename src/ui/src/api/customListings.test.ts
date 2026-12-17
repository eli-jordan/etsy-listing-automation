import { describe, expect, it } from "vitest";
import { ApiError } from "./client";
import {
  listProofModels,
  modelInfo,
  styleReferenceUrl,
  uploadStyleReference,
} from "./customListings";
import { fakeApi, refusal } from "../test/api";

describe("listProofModels", () => {
  it("answers each model with its label, why and price in dollars", async () => {
    fakeApi().on("GET", "/api/proof-models", () => [
      { id: "nano-banana-2.1", cost: "0.03" },
      { id: "new-model", cost: null },
    ]);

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
  const route = "/api/listings/{name}/style-reference";

  it("puts the file on the listing and answers the ref to save", async () => {
    const server = fakeApi().on("PUT", route, () => ({ ref: "./style-reference.png" }));
    const file = new File(["x"], "badge.png", { type: "image/png" });

    await expect(uploadStyleReference("pet tee", file)).resolves.toBe("./style-reference.png");
    expect(server.sent("PUT", "/api/listings/pet%20tee/style-reference")).toHaveLength(1);
  });

  it("says why the server refused the file", async () => {
    fakeApi().on("PUT", route, () => refusal(422, "a style reference must be a PNG or JPEG"));

    await expect(uploadStyleReference("pet", new File(["x"], "a.gif"))).rejects.toThrow(
      new ApiError(422, "a style reference must be a PNG or JPEG"),
    );
  });
});

describe("styleReferenceUrl", () => {
  it("names the listing and changes with the ref, so a replaced file reloads", () => {
    expect(styleReferenceUrl("pet tee", "./style-reference.png")).toBe(
      "/api/files/style-references/pet%20tee/.%2Fstyle-reference.png",
    );
    expect(styleReferenceUrl("pet tee", "./style-reference.png", 2, "thumbnail")).toBe(
      "/api/files/style-references/pet%20tee/.%2Fstyle-reference.png?thumbnail=1&v=2",
    );
    expect(styleReferenceUrl("pet tee", "", 0, "editor")).toBe(
      "/api/files/style-references/pet%20tee/?editor=1",
    );
  });
});

describe("modelInfo", () => {
  it("labels a known model and falls back to the id", () => {
    expect(modelInfo("gpt-image-2").label).toBe("GPT Image 2");
    expect(modelInfo("other").label).toBe("other");
  });
});

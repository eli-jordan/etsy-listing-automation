import { describe, expect, it } from "vitest";
import { fakeApi, refusal } from "../test/api";
import { ApiError } from "./client";
import { getListingProposal, resolveListingProposal } from "./seo";
import { listingProposal } from "../test/aiRuns";

describe("getListingProposal", () => {
  it("returns the cached proposal", async () => {
    const cached = listingProposal();
    const server = fakeApi().on("GET", "/api/listings/{name}/proposal", () => cached);

    await expect(getListingProposal("take-a-hike")).resolves.toEqual(cached);
    expect(server.taken.map((t) => t.path)).toEqual(["/api/listings/take-a-hike/proposal"]);
  });

  it("answers null when there is none", async () => {
    fakeApi().on("GET", "/api/listings/{name}/proposal", () => refusal(404, "no proposal"));

    await expect(getListingProposal("take-a-hike")).resolves.toBeNull();
  });

  it("throws the server's sentence on any other failure", async () => {
    fakeApi().on("GET", "/api/listings/{name}/proposal", () => refusal(500, "boom"));

    await expect(getListingProposal("take-a-hike")).rejects.toThrow(new ApiError(500, "boom"));
  });
});

describe("resolveListingProposal", () => {
  const patch = { generated_at: "2026-09-23T00:00:00Z", title: "accepted" as const };
  const route = "/api/listings/{name}/proposal/resolution";

  it("sends the sections and returns the updated proposal", async () => {
    const updated = listingProposal({
      resolution: { title: "accepted", tags: "pending", lead: "pending" },
    });
    const server = fakeApi().on("PATCH", route, () => updated);

    await expect(resolveListingProposal("take-a-hike", patch)).resolves.toEqual(updated);
    expect(server.taken.map((t) => [t.path, t.body])).toEqual([
      ["/api/listings/take-a-hike/proposal/resolution", patch],
    ]);
  });

  it.each([404, 412])("answers null when the proposal is gone or replaced (%i)", async (status) => {
    fakeApi().on("PATCH", route, () => refusal(status, "no"));

    await expect(resolveListingProposal("take-a-hike", patch)).resolves.toBeNull();
  });

  it("throws the server's sentence on any other failure", async () => {
    fakeApi().on("PATCH", route, () => refusal(500, "boom"));

    await expect(resolveListingProposal("take-a-hike", patch)).rejects.toThrow(
      new ApiError(500, "boom"),
    );
  });
});

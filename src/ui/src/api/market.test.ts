import { expect, it } from "vitest";
import { fakeApi, refusal } from "../test/api";
import { ApiError } from "./client";
import { getMarketSnapshot } from "./market";
import { marketSnapshot } from "../test/market";

/** `GET /api/listings/{name}/market`: a missing snapshot is null, not an error. */

it("returns the listing's latest snapshot", async () => {
  const snapshot = marketSnapshot();
  const server = fakeApi().on("GET", "/api/listings/{name}/market", () => snapshot);

  await expect(getMarketSnapshot("take a hike")).resolves.toEqual(snapshot);
  expect(server.taken.map((t) => t.path)).toEqual(["/api/listings/take%20a%20hike/market"]);
});

it("returns null before the first search", async () => {
  fakeApi().on("GET", "/api/listings/{name}/market", () => refusal(404, "no snapshot"));

  await expect(getMarketSnapshot("take-a-hike")).resolves.toBeNull();
});

it("throws the server's sentence on any other failure", async () => {
  fakeApi().on("GET", "/api/listings/{name}/market", () => refusal(500, "boom"));

  await expect(getMarketSnapshot("take-a-hike")).rejects.toThrow(new ApiError(500, "boom"));
});

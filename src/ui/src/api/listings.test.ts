import { describe, expect, it } from "vitest";
import { listCommonCopy, listEtsySections } from "./listings";
import { fakeApi, refusal } from "../test/api";

describe("listEtsySections", () => {
  it("preserves an available shop's empty section list", async () => {
    const result = { available: true, sections: [] };
    fakeApi().on("GET", "/api/etsy/sections", () => result);

    await expect(listEtsySections()).resolves.toEqual(result);
  });

  it("is unavailable, not an error, when the read fails", async () => {
    fakeApi().on("GET", "/api/etsy/sections", () => refusal(502, "Etsy is down"));

    await expect(listEtsySections()).resolves.toEqual({ available: false, sections: [] });
  });
});

describe("listCommonCopy", () => {
  it("is empty, not an error, when the read fails", async () => {
    fakeApi().on("GET", "/api/common-copy", () => refusal(500, "boom"));

    await expect(listCommonCopy()).resolves.toEqual([]);
  });

  it("is empty, not an error, when the server cannot be reached", async () => {
    fakeApi().on("GET", "/api/common-copy", () => Promise.reject(new TypeError("Failed to fetch")));

    await expect(listCommonCopy()).resolves.toEqual([]);
  });
});

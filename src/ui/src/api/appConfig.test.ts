import { afterEach, describe, expect, it, vi } from "vitest";
import { ETSY_URL, currentEtsyUrl, loadAppConfig } from "./appConfig";
import { api } from "./client";
import { ok } from "../test/api";

describe("loadAppConfig", () => {
  afterEach(() => vi.restoreAllMocks());

  it("points Etsy links at a simulator's pages", async () => {
    vi.spyOn(api, "GET").mockResolvedValueOnce(
      ok({ etsy_url: "http://localhost:8100/", simulator: true }),
    );
    await loadAppConfig();
    expect(currentEtsyUrl()).toBe("http://localhost:8100");
  });

  it("goes back to Etsy when the server can't say", async () => {
    vi.spyOn(api, "GET").mockRejectedValueOnce(new TypeError("offline"));
    await loadAppConfig();
    expect(currentEtsyUrl()).toBe(ETSY_URL);
  });
});

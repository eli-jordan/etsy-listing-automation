import { afterEach, describe, expect, it, vi } from "vitest";
import { ETSY_URL, currentEtsyUrl, loadAppConfig } from "./appConfig";
import { api } from "./client";

function answer(data: unknown) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) } as never;
}

describe("loadAppConfig", () => {
  afterEach(() => vi.restoreAllMocks());

  it("points Etsy links at a simulator's pages", async () => {
    vi.spyOn(api, "GET").mockResolvedValueOnce(
      answer({ etsy_url: "http://localhost:8100/", simulator: true }),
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

import { describe, expect, it } from "vitest";
import { ETSY_URL, currentEtsyUrl, loadAppConfig, recordsTimings } from "./appConfig";
import { fakeApi, refusal } from "../test/api";

describe("loadAppConfig", () => {
  it("points Etsy links at a simulator's pages", async () => {
    fakeApi().on("GET", "/api/app-config", () => ({
      etsy_url: "http://localhost:8100/",
      simulator: true,
      telemetry: true,
    }));
    await loadAppConfig();
    expect(recordsTimings()).toBe(true);
    expect(currentEtsyUrl()).toBe("http://localhost:8100");
  });

  it("goes back to Etsy when the server can't say", async () => {
    fakeApi().on("GET", "/api/app-config", () => refusal(500, "offline"));
    await loadAppConfig();
    expect(currentEtsyUrl()).toBe(ETSY_URL);
    expect(recordsTimings()).toBe(false);
  });
});
